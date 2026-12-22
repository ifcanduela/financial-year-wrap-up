import type { Category, Transaction } from "./db"

/** Uncategorized transactions sharing a counterparty, for the review page. */
export interface ReviewGroup {
	key: string
	name: string
	txs: Transaction[]
	total: number
}

export const UNCATEGORIZED = "__none__"

/**
 * Whether a transaction counts as income or spending. Categorized rows follow their
 * category's kind (so a refund in "Shopping" lowers spending); uncategorized rows go
 * by sign so totals make sense before everything is tagged. Transfers count as neither.
 */
export function flow(
	tx: Transaction,
	categories: Map<string, Category>,
): "income" | "expense" | null {
	const cat = tx.category ? categories.get(tx.category) : undefined
	if (cat) return cat.kind === "transfer" ? null : cat.kind
	return tx.amount > 0 ? "income" : "expense"
}

export interface MonthStat {
	month: string // YYYY-MM
	income: number
	spending: number
	net: number
}

export interface YearStats {
	income: number
	spending: number
	net: number
	savingsRate: number | null
	months: MonthStat[]
	/** Spending per category, largest first. Key UNCATEGORIZED for untagged rows. */
	byCategory: Array<{ category: string; amount: number }>
	fixed: number
	variable: number
}

export function yearStats(
	txs: Transaction[],
	categories: Map<string, Category>,
	year: string,
): YearStats {
	const months: MonthStat[] = Array.from({ length: 12 }, (_, i) => ({
		month: `${year}-${String(i + 1).padStart(2, "0")}`,
		income: 0,
		spending: 0,
		net: 0,
	}))
	const byCat = new Map<string, number>()
	let fixed = 0
	let variable = 0

	for (const tx of txs) {
		if (!tx.date.startsWith(year)) continue
		const f = flow(tx, categories)
		if (!f) continue
		const m = months[parseInt(tx.date.slice(5, 7), 10) - 1]!
		if (f === "income") {
			m.income += tx.amount
		} else {
			m.spending -= tx.amount
			const key = tx.category ?? UNCATEGORIZED
			byCat.set(key, (byCat.get(key) ?? 0) - tx.amount)
			if (tx.category && categories.get(tx.category)?.fixed) fixed -= tx.amount
			else variable -= tx.amount
		}
	}

	for (const m of months) m.net = m.income - m.spending
	const income = months.reduce((s, m) => s + m.income, 0)
	const spending = months.reduce((s, m) => s + m.spending, 0)

	return {
		income,
		spending,
		net: income - spending,
		savingsRate: income > 0 ? (income - spending) / income : null,
		months,
		byCategory: [...byCat]
			.map(([category, amount]) => ({ category, amount }))
			.sort((a, b) => b.amount - a.amount),
		fixed,
		variable,
	}
}

const eur = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" })
const eurRound = new Intl.NumberFormat("nl-NL", {
	style: "currency",
	currency: "EUR",
	maximumFractionDigits: 0,
})

export const money = (cents: number) => eur.format(cents / 100)
export const moneyRound = (cents: number) => eurRound.format(cents / 100)
export const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`)

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
]
export const monthLabel = (ym: string) => MONTHS[parseInt(ym.slice(5, 7), 10) - 1] ?? ym

/**
 * Reads an amount typed by hand into absolute cents: "12.99", "12,99", "€ 12,99", "-1.234,50".
 * With both separators the last one is the decimal mark; a lone separator counts as
 * decimal when one or two digits follow it. Returns null when it isn't an amount.
 */
export function parseAmount(input: string): number | null {
	const s = input.replace(/[€\s]/g, "").replace(/^[-+]/, "")
	if (!/^\d[\d.,]*$/.test(s)) return null
	const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","))
	const both = s.includes(".") && s.includes(",")
	const decimals = last === -1 ? "" : s.slice(last + 1)
	const isDecimal = last !== -1 && (both || (decimals.length >= 1 && decimals.length <= 2))
	const whole = (isDecimal ? s.slice(0, last) : s).replace(/[.,]/g, "")
	const frac = isDecimal ? (decimals + "00").slice(0, 2) : "00"
	if (isDecimal && !/^\d+$/.test(decimals)) return null
	return parseInt(whole || "0", 10) * 100 + parseInt(frac, 10)
}
