import Dexie, { type EntityTable } from "dexie"
import type { ParsedBalance, ParsedTx } from "./camt"
import type { PaypalInfo, PaypalPayment } from "./paypal"

/** income and expense count towards totals; transfer is ignored (own-account moves, savings). */
export type CategoryKind = "income" | "expense" | "transfer"

export interface Category {
	id: string
	name: string
	kind: CategoryKind
	/** Fixed costs (rent, insurance, subscriptions) vs. variable spending. */
	fixed: boolean
}

export type CategorySource = "manual" | "rule" | "own-account"

export interface Transaction extends ParsedTx {
	category: string | null
	categorySource: CategorySource | null
	ruleId: number | null
	/** Tags set by hand. */
	tags: string[]
	/** Tags added by matching rules; recomputed whenever rules change. */
	ruleTags: string[]
	note?: string
	/** Set when this bank debit was matched to a payment in a PayPal export. */
	paypal?: PaypalInfo
}

export type RuleField = "counterparty" | "description" | "iban" | "any"

export interface Rule {
	id?: number
	field: RuleField
	/** Case-insensitive "contains" match. May be empty when an amount is set. */
	pattern: string
	/** Restrict to money in, money out, or both. */
	direction: "in" | "out" | "any"
	/** Exact amount in cents, ignoring sign (use direction for in/out). Null matches any amount. */
	amount?: number | null
	category: string | null
	tags: string[]
	order: number
}

export interface Account {
	iban: string
	name?: string
}

export type Balance = ParsedBalance

export const db = new Dexie("year-wrap-up") as Dexie & {
	transactions: EntityTable<Transaction, "id">
	rules: EntityTable<Rule, "id">
	categories: EntityTable<Category, "id">
	accounts: EntityTable<Account, "iban">
	balances: EntityTable<Balance, "account">
	paypal: EntityTable<PaypalPayment, "id">
}

db.version(1).stores({
	transactions: "id, date, account, category, counterparty, kind",
	rules: "++id, order",
	categories: "id",
	accounts: "iban",
	balances: "[account+date], account, date",
})

db.version(2).stores({
	paypal: "id, date",
})

export const TRANSFER_CATEGORY = "internal-transfer"

const DEFAULT_CATEGORIES: Array<[string, CategoryKind, boolean?]> = [
	["Salary", "income"],
	["Interest", "income"],
	["Other income", "income"],
	["Housing", "expense", true],
	["Utilities", "expense", true],
	["Insurance", "expense", true],
	["Phone & internet", "expense", true],
	["Subscriptions", "expense", true],
	["Taxes", "expense", true],
	["Bank fees", "expense", true],
	["Groceries", "expense"],
	["Eating out", "expense"],
	["Takeaway", "expense"],
	["Transport", "expense"],
	["Shopping", "expense"],
	["Health", "expense"],
	["Personal care", "expense"],
	["Pets", "expense"],
	["Entertainment", "expense"],
	["Travel", "expense"],
	["Gifts", "expense"],
	["Cash", "expense"],
	["Other", "expense"],
	["Investments", "transfer"],
]

export function slugify(name: string): string {
	return name
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
}

db.on("populate", async (tx) => {
	await tx.table("categories").bulkAdd([
		...DEFAULT_CATEGORIES.map(([name, kind, fixed]) => ({
			id: slugify(name),
			name,
			kind,
			fixed: !!fixed,
		})),
		{ id: TRANSFER_CATEGORY, name: "Own accounts", kind: "transfer", fixed: false },
	])
})
