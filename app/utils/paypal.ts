// Parser for PayPal "Activity download" CSV exports, and matching of PayPal payments to
// the "PayPal Europe" direct debits on the bank statements.
//
// A single purchase shows up as several CSV rows:
//   - the payment itself (merchant name, item title, original currency),
//   - "Bank Deposit to PP Account": the EUR amount PayPal pulled from the bank,
//   - for foreign currencies, a pair of "General Currency Conversion" rows.
// Only the bank deposit amount can be matched against the bank statement.
//
// Exports come in English or Spanish (the account's language), with all columns or with
// the shorter default set. The full set links rows through "Reference Txn ID"; the short
// set has no such column, so a deposit is paired with the payment made at the same moment.

export interface PaypalPayment {
	/** PayPal transaction id of the payment row. */
	id: string
	/** YYYY-MM-DD, in the export's time zone. */
	date: string
	time?: string
	/** Merchant or person paid ("Name" column). */
	name: string
	itemTitle: string
	type: string
	/** Original currency and signed amount in cents (negative is money out). */
	currency: string
	amount: number
	/** EUR cents PayPal pulled from the bank for this payment, if it was bank-funded. */
	bankAmount: number | null
}

/** Minimal RFC 4180 CSV parser: quoted fields, escaped quotes, newlines inside quotes. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = []
	let row: string[] = []
	let field = ""
	let quoted = false
	text = text.replace(/^\uFEFF/, "")
	for (let i = 0; i < text.length; i++) {
		const c = text[i]
		if (quoted) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"'
					i++
				} else quoted = false
			} else field += c
		} else if (c === '"') quoted = true
		else if (c === ",") {
			row.push(field)
			field = ""
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && text[i + 1] === "\n") i++
			row.push(field)
			rows.push(row)
			row = []
			field = ""
		} else field += c
	}
	if (field || row.length) {
		row.push(field)
		rows.push(row)
	}
	return rows.filter((r) => r.some((f) => f.trim()))
}

/** "-1,234.56" or "-1.234,56" → -123456 */
export function parsePaypalAmount(value: string): number {
	let v = value.trim().replace(/\s/g, "")
	const lastDot = v.lastIndexOf(".")
	const lastComma = v.lastIndexOf(",")
	// Whichever separator comes last is the decimal one.
	if (lastComma > lastDot) v = v.replace(/\./g, "").replace(",", ".")
	else v = v.replace(/,/g, "")
	const n = Number(v)
	if (!Number.isFinite(n)) throw new Error(`Not an amount: "${value}"`)
	return Math.round(n * 100)
}

/** "24/01/2026" (day first, as in EU exports) → "2026-01-24" */
function parsePaypalDate(value: string): string {
	const m = value.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
	if (!m) throw new Error(`Not a date: "${value}"`)
	return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`
}

const FUNDING = /^(bank deposit to pp account|dep[oó]sito bancario en cuenta paypal)/i
const CONVERSION = /(currency conversion|conversi[oó]n de divisa)/i
const DROPPED = /^(denied|reversed|canceled|cancelled|denegad[oa]|revertid[oa]|cancelad[oa])$/i

/** Header names per field, English first. Matched ignoring case and surrounding spaces. */
const COLUMNS = {
	date: ["Date", "Fecha"],
	time: ["Time", "Hora"],
	name: ["Name", "Nombre"],
	type: ["Type", "Tipo"],
	status: ["Status", "Estado"],
	currency: ["Currency", "Divisa"],
	gross: ["Gross", "Bruto", "Importe"],
	id: ["Transaction ID", "Id. de transacción"],
	ref: [
		"Reference Txn ID",
		"Id. de referencia de la transacción",
		"Id. de referencia de transacción",
	],
	item: [
		"Item Title",
		"Título del artículo",
		"Título del objeto",
		"Description",
		"Descripción",
	],
} as const
type Field = keyof typeof COLUMNS
const REQUIRED: Field[] = ["date", "name", "type", "currency", "gross", "id"]

const seconds = (time: string) => {
	const [h = 0, m = 0, s = 0] = time.split(":").map(Number)
	return h * 3600 + m * 60 + s
}

export function parsePaypalCsv(text: string): PaypalPayment[] {
	const [header, ...rows] = parseCsv(text)
	if (!header) throw new Error("The file is empty")
	const norm = (h: string) => h.trim().toLowerCase()
	const heads = header.map(norm)
	// Use the first alias present, so "Item Title" wins over "Description" in full exports.
	const idx = Object.fromEntries(
		(Object.keys(COLUMNS) as Field[]).map((k) => {
			const i = COLUMNS[k].map((name) => heads.indexOf(norm(name))).find((i) => i >= 0)
			return [k, i ?? -1]
		}),
	) as Record<Field, number>
	const missing = REQUIRED.filter((k) => idx[k] < 0)
	if (missing.length)
		throw new Error(
			`Not a PayPal activity export (missing columns: ${missing.map((k) => COLUMNS[k][0]).join(", ")}).`,
		)

	const get = (r: string[], k: Field) => (idx[k] < 0 ? "" : (r[idx[k]] ?? "").trim())

	const payments: PaypalPayment[] = []
	const deposits: Array<{ ref: string; date: string; time: string; amount: number }> = []
	for (const r of rows) {
		const type = get(r, "type")
		const date = parsePaypalDate(get(r, "date"))
		const time = get(r, "time")
		// Bank pulls; "Pending" is their normal status.
		if (FUNDING.test(type)) {
			if (get(r, "currency") === "EUR")
				deposits.push({
					ref: get(r, "ref"),
					date,
					time,
					amount: parsePaypalAmount(get(r, "gross")),
				})
			continue
		}
		if (CONVERSION.test(type) || DROPPED.test(get(r, "status"))) continue
		payments.push({
			id: get(r, "id"),
			date,
			time: time.slice(0, 5) || undefined,
			name: get(r, "name"),
			itemTitle: get(r, "item"),
			type,
			currency: get(r, "currency"),
			amount: parsePaypalAmount(get(r, "gross")),
			bankAmount: null,
		})
	}

	const byId = new Map(payments.map((p) => [p.id, p]))
	const times = new Map(rows.map((r) => [get(r, "id"), seconds(get(r, "time"))] as const))
	for (const d of deposits) {
		let target = d.ref ? byId.get(d.ref) : undefined
		if (!target && !d.ref) {
			// No reference: the payment on the same day within two minutes, preferring one
			// for exactly this euro amount, then the closest in time.
			const at = seconds(d.time)
			const score = (p: PaypalPayment) =>
				(p.currency === "EUR" && -p.amount === d.amount ? 0 : 1000) +
				Math.abs((times.get(p.id) ?? 0) - at)
			target = payments
				.filter(
					(p) =>
						p.bankAmount === null &&
						p.amount < 0 &&
						p.date === d.date &&
						Math.abs((times.get(p.id) ?? 0) - at) <= 120,
				)
				.sort((a, b) => score(a) - score(b))[0]
		}
		if (target) target.bankAmount = (target.bankAmount ?? 0) + d.amount
	}
	return payments
}

/** What a matched bank transaction remembers about its PayPal payment. */
export interface PaypalInfo {
	id: string
	name: string
	itemTitle: string
	currency: string
	/** Signed cents in the original currency. */
	amount: number
}

interface BankTx {
	id: string
	date: string
	amount: number
	counterparty: string
	raw: string
}

/** PayPal usually collects 1–4 days after the purchase; allow a little slack for holidays. */
const MAX_DAYS = 8
const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000

export const isPaypalDebit = (t: BankTx) =>
	t.amount < 0 && /paypal/i.test(`${t.counterparty} ${t.raw}`)

/**
 * Pairs each bank-funded PayPal payment with the PayPal direct debit for the same EUR
 * amount, booked on the payment date or up to MAX_DAYS later. Earlier payments pick first,
 * each taking the closest unused debit. Returns bank transaction id → payment.
 */
export function matchPaypal(
	payments: PaypalPayment[],
	txs: BankTx[],
): Map<string, PaypalPayment> {
	const debits = txs.filter(isPaypalDebit)
	const used = new Map<string, PaypalPayment>()
	const sorted = payments
		.filter((p) => p.bankAmount)
		.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""))
	for (const p of sorted) {
		const start = day(p.date)
		let best: BankTx | undefined
		let bestGap = Infinity
		for (const t of debits) {
			if (used.has(t.id) || -t.amount !== p.bankAmount) continue
			const gap = day(t.date) - start
			if (gap < 0 || gap > MAX_DAYS || gap >= bestGap) continue
			best = t
			bestGap = gap
		}
		if (best) used.set(best.id, p)
	}
	return used
}

export const toPaypalInfo = (p: PaypalPayment): PaypalInfo => ({
	id: p.id,
	name: p.name,
	itemTitle: p.itemTitle,
	currency: p.currency,
	amount: p.amount,
})

/** Who the money really went to: the PayPal merchant when known, else the bank's counterparty. */
export const payee = (t: { counterparty: string; paypal?: PaypalInfo }) =>
	t.paypal?.name || t.counterparty
