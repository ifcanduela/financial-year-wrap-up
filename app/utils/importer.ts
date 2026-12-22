import { parseCamt053, type ParsedTx } from "./camt"
import { db, type Transaction } from "./db"
import {
	isPaypalDebit,
	matchPaypal,
	parsePaypalCsv,
	toPaypalInfo,
	type PaypalPayment,
} from "./paypal"
import { recategorizeAll } from "./rules"

export interface ImportResult {
	files: number
	failed: Array<{ name: string; error: string }>
	added: number
	skipped: number
	/** Already imported, but with corrected details (e.g. dates from a newer parser). */
	updated: number
	accounts: string[]
}

const toTransaction = (p: ParsedTx): Transaction => ({
	...p,
	category: null,
	categorySource: null,
	ruleId: null,
	tags: [],
	ruleTags: [],
})

/** Imports statement files. Transactions already stored (same id) are left untouched. */
export async function importFiles(files: File[]): Promise<ImportResult> {
	const result: ImportResult = {
		files: 0,
		failed: [],
		added: 0,
		skipped: 0,
		updated: 0,
		accounts: [],
	}
	const parsed: ParsedTx[] = []
	const accounts = new Set<string>()
	const balances = []

	for (const file of files) {
		try {
			const st = parseCamt053(await file.text())
			parsed.push(...st.transactions)
			balances.push(...st.balances)
			st.accounts.forEach((a) => accounts.add(a))
			result.files++
		} catch (e) {
			result.failed.push({
				name: file.name,
				error: e instanceof Error ? e.message : String(e),
			})
		}
	}

	// The same entry can show up in overlapping exports: keep the first.
	const unique = [...new Map(parsed.map((t) => [t.id, t])).values()]

	await db.transaction("rw", db.transactions, db.accounts, db.balances, async () => {
		const existing = await db.transactions.bulkGet(unique.map((t) => t.id))
		const fresh = unique.filter((_, i) => !existing[i]).map(toTransaction)
		await db.transactions.bulkAdd(fresh)
		// Re-importing refreshes what the bank file says (so parser fixes reach old rows)
		// but keeps everything set in the app: category, tags and notes.
		const refreshed = unique.flatMap((p, i) => {
			const old = existing[i]
			if (!old) return []
			const changed = (Object.keys(p) as (keyof ParsedTx)[]).some((k) => old[k] !== p[k])
			return changed ? [{ ...old, ...p }] : []
		})
		await db.transactions.bulkPut(refreshed)
		result.updated = refreshed.length
		await db.accounts.bulkPut([...accounts].map((iban) => ({ iban })))
		await db.balances.bulkPut(balances)
		result.added = fresh.length
		result.skipped = parsed.length - fresh.length
	})

	result.accounts = [...accounts]
	await relinkPaypal()
	await recategorizeAll()
	return result
}

export interface PaypalImportResult {
	files: number
	failed: Array<{ name: string; error: string }>
	/** Payments in the files (new or already stored). */
	payments: number
	/** Payments PayPal collected from a bank account. */
	bankFunded: number
	/** Bank-funded payments now linked to a bank transaction (across everything stored). */
	matched: number
	/** Bank-funded payments with no bank transaction found, most recent first. */
	unmatched: PaypalPayment[]
	/** PayPal debits on the bank statements that no PayPal payment explains. */
	unexplained: Transaction[]
}

/** Imports PayPal activity CSVs and links their payments to the bank's PayPal debits. */
export async function importPaypalFiles(files: File[]): Promise<PaypalImportResult> {
	const failed: PaypalImportResult["failed"] = []
	const payments: PaypalPayment[] = []
	let read = 0
	for (const file of files) {
		try {
			payments.push(...parsePaypalCsv(await file.text()))
			read++
		} catch (e) {
			failed.push({ name: file.name, error: e instanceof Error ? e.message : String(e) })
		}
	}
	const unique = [...new Map(payments.map((p) => [p.id, p])).values()]
	await db.paypal.bulkPut(unique)
	const link = await relinkPaypal()
	await recategorizeAll()
	return { files: read, failed, payments: unique.length, ...link }
}

/**
 * Recomputes every PayPal link from scratch, so it does not matter whether the bank
 * statements or the PayPal export were imported first.
 */
export async function relinkPaypal(): Promise<
	Omit<PaypalImportResult, "files" | "failed" | "payments">
> {
	return db.transaction("rw", db.transactions, db.paypal, async () => {
		const [payments, txs] = await Promise.all([db.paypal.toArray(), db.transactions.toArray()])
		const links = matchPaypal(payments, txs)
		const changed = txs.flatMap((t) => {
			const p = links.get(t.id)
			const next = p ? toPaypalInfo(p) : undefined
			if (JSON.stringify(next) === JSON.stringify(t.paypal)) return []
			const copy = { ...t }
			if (next) copy.paypal = next
			else delete copy.paypal
			return [copy]
		})
		await db.transactions.bulkPut(changed)
		const linked = new Set([...links.values()].map((p) => p.id))
		const funded = payments.filter((p) => p.bankAmount)
		return {
			bankFunded: funded.length,
			matched: linked.size,
			unmatched: funded
				.filter((p) => !linked.has(p.id))
				.sort((a, b) => b.date.localeCompare(a.date)),
			unexplained: txs
				.filter((t) => !links.has(t.id) && isPaypalDebit(t))
				.sort((a, b) => b.date.localeCompare(a.date)),
		}
	})
}
