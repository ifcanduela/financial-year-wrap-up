import type { ParsedTx } from "./camt"
import { db, TRANSFER_CATEGORY, type Rule, type Transaction } from "./db"
import { money } from "./stats"

/**
 * Rules see through PayPal: a matched debit also answers to the merchant's name
 * (counterparty) and the item bought (description), so "GitHub" catches GitHub via PayPal.
 */
export function ruleMatches(rule: Rule, tx: ParsedTx & Pick<Transaction, "paypal">): boolean {
	if (rule.direction === "in" && tx.amount < 0) return false
	if (rule.direction === "out" && tx.amount > 0) return false
	if (rule.amount != null && Math.abs(tx.amount) !== rule.amount) return false
	const p = rule.pattern.trim().toLowerCase()
	if (!p) return rule.amount != null
	const pp = tx.paypal
	const fields = {
		counterparty: [tx.counterparty, pp?.name ?? ""],
		description: [tx.description, pp?.itemTitle ?? ""],
		iban: [tx.counterpartyIban],
		any: [
			tx.counterparty,
			tx.description,
			tx.counterpartyIban,
			tx.raw,
			pp?.name ?? "",
			pp?.itemTitle ?? "",
		],
	}[rule.field]
	return fields.some((f) => f.toLowerCase().includes(p))
}

/**
 * Works out category and rule tags. Manual categories always win; then money moving
 * between your own accounts; then the first matching rule (in order) with a category.
 * Tags from every matching rule are combined.
 */
export function categorize(
	tx: Transaction,
	rules: Rule[],
	ownAccounts: Set<string>,
): Transaction {
	const matching = rules.filter((r) => ruleMatches(r, tx))
	const ruleTags = [...new Set(matching.flatMap((r) => r.tags))]
	const next: Transaction = { ...tx, ruleTags }

	if (tx.categorySource === "manual") return next

	if (tx.counterpartyIban && ownAccounts.has(tx.counterpartyIban)) {
		return {
			...next,
			category: TRANSFER_CATEGORY,
			categorySource: "own-account",
			ruleId: null,
		}
	}

	const rule = matching.find((r) => r.category)
	if (rule)
		return {
			...next,
			category: rule.category,
			categorySource: "rule",
			ruleId: rule.id ?? null,
		}
	return { ...next, category: null, categorySource: null, ruleId: null }
}

export async function loadRules(): Promise<Rule[]> {
	return db.rules.orderBy("order").toArray()
}

/** Re-runs every rule over every transaction (a few thousand rows is instant). */
export async function recategorizeAll(): Promise<void> {
	await db.transaction("rw", db.transactions, db.rules, db.accounts, async () => {
		const [rules, accounts, txs] = await Promise.all([
			loadRules(),
			db.accounts.toArray(),
			db.transactions.toArray(),
		])
		const own = new Set(accounts.map((a) => a.iban))
		await db.transactions.bulkPut(txs.map((t) => categorize(t, rules, own)))
	})
}

/**
 * Adds a rule at the bottom of the list. Rules with an exact amount go to the top instead:
 * they are more specific, so they must beat broader rules such as "PayPal → Shopping".
 */
export async function addRule(rule: Omit<Rule, "id" | "order">): Promise<void> {
	if (rule.amount != null) {
		const first = await db.rules.orderBy("order").first()
		await db.rules.add({ ...rule, order: (first?.order ?? 0) - 1 })
	} else {
		const last = await db.rules.orderBy("order").last()
		await db.rules.add({ ...rule, order: (last?.order ?? 0) + 1 })
	}
	await recategorizeAll()
}

const FIELD_LABELS: Record<Rule["field"], string> = {
	counterparty: "counterparty",
	description: "description",
	iban: "IBAN",
	any: "anything",
}

/** One-line summary, e.g. `counterparty contains "PayPal" · amount € 12,99 · money out`. */
export function describeRule(rule: Rule): string {
	const parts: string[] = []
	if (rule.pattern.trim())
		parts.push(`${FIELD_LABELS[rule.field]} contains “${rule.pattern.trim()}”`)
	if (rule.amount != null) parts.push(`amount ${money(rule.amount)}`)
	if (rule.direction !== "any") parts.push(`money ${rule.direction}`)
	return parts.join(" · ") || "matches nothing"
}
