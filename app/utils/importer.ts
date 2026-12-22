import { parseCamt053, type ParsedTx } from "./camt"
import { db, type Transaction } from "./db"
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
	await recategorizeAll()
	return result
}
