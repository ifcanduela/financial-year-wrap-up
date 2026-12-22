import type { Category, Transaction } from "./db"
import { flow, UNCATEGORIZED } from "./stats"

export interface SpendingFilter {
	/** Matches counterparty or description (PayPal merchant and item too), case-insensitive. */
	name?: string
	/** Category id, or UNCATEGORIZED for rows without one. */
	category?: string
	/** Matches manual tags and rule tags. */
	tag?: string
	/** Leave out transactions in categories marked as fixed costs. */
	variableOnly?: boolean
}

export interface DaySpending {
	date: string
	/** Spent that day in cents; refunds lower it and can make it negative. */
	total: number
	txs: Transaction[]
}

export function matchesFilter(t: Transaction, f: SpendingFilter): boolean {
	const name = f.name?.trim().toLowerCase()
	const haystack = [t.counterparty, t.description, t.paypal?.name, t.paypal?.itemTitle].join(
		"\n",
	)
	if (name && !haystack.toLowerCase().includes(name)) return false
	if (f.category) {
		if (f.category === UNCATEGORIZED ? t.category : t.category !== f.category) return false
	}
	if (f.tag && !t.tags.includes(f.tag) && !t.ruleTags.includes(f.tag)) return false
	return true
}

/** Spending per day for a year, keyed by YYYY-MM-DD. Income and transfers are left out. */
export function dailySpending(
	txs: Transaction[],
	categories: Map<string, Category>,
	year: string,
	filter: SpendingFilter = {},
): Map<string, DaySpending> {
	const days = new Map<string, DaySpending>()
	for (const t of txs) {
		if (!t.date.startsWith(year)) continue
		if (flow(t, categories) !== "expense") continue
		if (!matchesFilter(t, filter)) continue
		if (filter.variableOnly && t.category && categories.get(t.category)?.fixed) continue
		const day = days.get(t.date) ?? { date: t.date, total: 0, txs: [] }
		day.total -= t.amount
		day.txs.push(t)
		days.set(t.date, day)
	}
	for (const d of days.values()) d.txs.sort((a, b) => a.amount - b.amount)
	return days
}

/**
 * Upper bounds for the color steps, from quantiles of the days with spending. Quantiles
 * keep one huge day (rent, a holiday) from washing every other day out to the palest step.
 */
export function heatThresholds(totals: number[], steps = 5): number[] {
	const sorted = totals.filter((v) => v > 0).sort((a, b) => a - b)
	if (!sorted.length) return []
	const bounds: number[] = []
	for (let i = 1; i < steps; i++) {
		bounds.push(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * i) / steps))]!)
	}
	bounds.push(sorted.at(-1)!)
	// Duplicate bounds (many equal amounts) would leave empty steps: drop them.
	return [...new Set(bounds)]
}

/** 0 = nothing spent, 1..n = color step. */
export function heatLevel(total: number, thresholds: number[]): number {
	if (total <= 0 || !thresholds.length) return 0
	const i = thresholds.findIndex((b) => total <= b)
	return (i === -1 ? thresholds.length - 1 : i) + 1
}

export interface CalendarMonth {
	month: string // YYYY-MM
	/** Blank cells before day 1, so weeks start on Monday. */
	offset: number
	days: string[]
}

export function calendarMonths(year: string): CalendarMonth[] {
	const y = Number(year)
	return Array.from({ length: 12 }, (_, m) => {
		const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
		const offset = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7
		const mm = String(m + 1).padStart(2, "0")
		return {
			month: `${year}-${mm}`,
			offset,
			days: Array.from(
				{ length: count },
				(_, d) => `${year}-${mm}-${String(d + 1).padStart(2, "0")}`,
			),
		}
	})
}
