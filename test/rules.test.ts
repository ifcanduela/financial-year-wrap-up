// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { beforeAll, describe, expect, it } from "vitest"
import { db, type Rule, type Transaction } from "../app/utils/db"
import { addRule, categorize, describeRule, ruleMatches } from "../app/utils/rules"
import { parseAmount } from "../app/utils/stats"

const tx = (
	amount: number,
	counterparty = "PayPal Europe S.a.r.l. et Cie S.C.A",
): Transaction => ({
	id: `${counterparty}:${amount}`,
	account: "A",
	date: "2026-03-01",
	bookingDate: "2026-03-01",
	amount,
	kind: "direct-debit",
	counterparty,
	counterpartyIban: "",
	description: "1049278724809/PAYPAL",
	raw: "",
	category: null,
	categorySource: null,
	ruleId: null,
	tags: [],
	ruleTags: [],
})

const rule = (r: Partial<Rule>): Rule => ({
	field: "counterparty",
	pattern: "",
	direction: "any",
	category: null,
	tags: [],
	order: 0,
	...r,
})

describe("parseAmount", () => {
	it.each([
		["12.99", 1299],
		["12,99", 1299],
		["€ 12,99", 1299],
		["-12.99", 1299],
		["12", 1200],
		["12,5", 1250],
		["1.234,56", 123456],
		["1,234.56", 123456],
		["1.234", 123400],
	])("%s → %i cents", (input, cents) => expect(parseAmount(input)).toBe(cents))

	it.each(["", "abc", "12.x", "€"])("rejects %j", (input) =>
		expect(parseAmount(input)).toBeNull(),
	)
})

describe("amount rules", () => {
	const spotify = rule({
		pattern: "paypal",
		amount: 1299,
		direction: "out",
		category: "subscriptions",
	})

	it("matches the exact amount, either sign unless a direction is set", () => {
		expect(ruleMatches(spotify, tx(-1299))).toBe(true)
		expect(ruleMatches(spotify, tx(-1399))).toBe(false)
		expect(ruleMatches(spotify, tx(1299))).toBe(false)
		expect(ruleMatches({ ...spotify, direction: "any" }, tx(1299))).toBe(true)
		expect(ruleMatches(spotify, tx(-1299, "Albert Heijn"))).toBe(false)
	})

	it("can match on amount alone", () => {
		const r = rule({ amount: 1299 })
		expect(ruleMatches(r, tx(-1299, "Anyone"))).toBe(true)
		expect(ruleMatches(rule({}), tx(-1299))).toBe(false)
	})

	it("wins over a broader rule placed below it", () => {
		const broad = rule({ pattern: "paypal", category: "shopping" })
		expect(categorize(tx(-1299), [spotify, broad], new Set()).category).toBe("subscriptions")
		expect(categorize(tx(-4500), [spotify, broad], new Set()).category).toBe("shopping")
	})

	it("describes itself", () => {
		expect(describeRule(spotify).replace(/\s/g, " ")).toBe(
			"counterparty contains “paypal” · amount € 12,99 · money out",
		)
		expect(describeRule(rule({ amount: 500 })).replace(/\s/g, " ")).toBe("amount € 5,00")
	})
})

describe("addRule", () => {
	beforeAll(async () => {
		await db.delete()
		await db.open()
	})

	it("puts amount rules at the top and other rules at the bottom", async () => {
		await addRule({
			field: "counterparty",
			pattern: "paypal",
			direction: "any",
			category: "shopping",
			tags: [],
		})
		await addRule({
			field: "counterparty",
			pattern: "paypal",
			direction: "out",
			amount: 1299,
			category: "subscriptions",
			tags: [],
		})
		await addRule({
			field: "counterparty",
			pattern: "bol.com",
			direction: "any",
			category: "shopping",
			tags: [],
		})
		const ordered = await db.rules.orderBy("order").toArray()
		expect(ordered.map((r) => [r.pattern, r.amount ?? null])).toEqual([
			["paypal", 1299],
			["paypal", null],
			["bol.com", null],
		])
	})
})
