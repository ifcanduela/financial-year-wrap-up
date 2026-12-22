import { describe, expect, it } from "vitest"
import type { Category, Transaction } from "../app/utils/db"
import { calendarMonths, dailySpending, heatLevel, heatThresholds } from "../app/utils/heatmap"
import { UNCATEGORIZED } from "../app/utils/stats"

const cats = new Map<string, Category>([
	["groceries", { id: "groceries", name: "Groceries", kind: "expense", fixed: false }],
	["housing", { id: "housing", name: "Housing", kind: "expense", fixed: true }],
	["salary", { id: "salary", name: "Salary", kind: "income", fixed: false }],
	["savings", { id: "savings", name: "Savings", kind: "transfer", fixed: false }],
])

let n = 0
const tx = (date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
	id: String(n++),
	account: "A",
	date,
	bookingDate: date,
	amount,
	kind: "card",
	counterparty: "Shop",
	counterpartyIban: "",
	description: "",
	raw: "",
	category: null,
	categorySource: null,
	ruleId: null,
	tags: [],
	ruleTags: [],
	...extra,
})

describe("dailySpending", () => {
	const txs = [
		tx("2026-03-01", -1000, { counterparty: "AH 8641", category: "groceries" }),
		tx("2026-03-01", 300, { counterparty: "AH 8641", category: "groceries" }), // refund
		tx("2026-03-01", -500, { counterparty: "Bakery", tags: ["treat"] }),
		tx("2026-03-02", 250000, { category: "salary" }),
		tx("2026-03-02", -10000, { category: "savings" }),
		tx("2026-03-03", -200, { ruleTags: ["treat"], category: "groceries" }),
		tx("2026-03-03", -150000, { category: "housing" }),
		tx("2025-03-03", -999),
	]

	it("sums spending per day, netting refunds and skipping income and transfers", () => {
		const days = dailySpending(txs, cats, "2026")
		expect([...days.keys()].sort()).toEqual(["2026-03-01", "2026-03-03"])
		expect(days.get("2026-03-01")!.total).toBe(1200)
		expect(days.get("2026-03-03")!.total).toBe(150200)
		expect(days.get("2026-03-01")!.txs[0]!.amount).toBe(-1000)
	})

	it("can leave out fixed costs", () => {
		const days = dailySpending(txs, cats, "2026", { variableOnly: true })
		expect(days.get("2026-03-03")!.total).toBe(200)
	})

	it("filters by name, category and tag (manual or from rules)", () => {
		expect(dailySpending(txs, cats, "2026", { name: "ah 86" }).get("2026-03-01")!.total).toBe(
			700,
		)
		expect(
			dailySpending(txs, cats, "2026", { category: UNCATEGORIZED }).get("2026-03-01")!.total,
		).toBe(500)
		const treats = dailySpending(txs, cats, "2026", { tag: "treat" })
		expect([...treats.values()].map((d) => d.total)).toEqual([500, 200])
	})
})

describe("heat scale", () => {
	it("uses quantiles so one big day does not flatten the rest", () => {
		const t = heatThresholds([100, 200, 300, 400, 500, 600, 700, 800, 900, 100000])
		expect(t).toHaveLength(5)
		expect(heatLevel(0, t)).toBe(0)
		expect(heatLevel(-50, t)).toBe(0)
		expect(heatLevel(100, t)).toBe(1)
		expect(heatLevel(900, t)).toBe(4)
		expect(heatLevel(100000, t)).toBe(5)
		expect(heatLevel(500, t)).toBeLessThan(heatLevel(800, t))
	})

	it("copes with no or identical values", () => {
		expect(heatThresholds([])).toEqual([])
		expect(heatLevel(10, [])).toBe(0)
		expect(heatThresholds([5, 5, 5])).toEqual([5])
		expect(heatLevel(5, [5])).toBe(1)
	})
})

describe("calendarMonths", () => {
	it("lays out months starting on Monday", () => {
		const months = calendarMonths("2026")
		expect(months).toHaveLength(12)
		expect(months[0]!.offset).toBe(3) // 1 Jan 2026 is a Thursday
		expect(months[1]!.days).toHaveLength(28)
		expect(months[5]!.offset).toBe(0) // 1 Jun 2026 is a Monday
		expect(months[11]!.days.at(-1)).toBe("2026-12-31")
	})
})
