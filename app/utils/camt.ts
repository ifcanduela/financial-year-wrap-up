// Parser for ABN AMRO CAMT.053 (camt.053.001.02) bank statements.
// Runs in the browser (DOMParser); tests run it under happy-dom.

export type TxKind =
	"card" | "atm" | "ideal" | "direct-debit" | "transfer" | "fee" | "interest" | "other"

export interface ParsedTx {
	/** Stable id used to deduplicate re-imports. */
	id: string
	/** IBAN of the account this statement belongs to. */
	account: string
	/**
	 * When the payment happened (YYYY-MM-DD): the date printed on card payments, the
	 * timestamp in iDEAL references, otherwise the value date. The bank books weekend
	 * payments on the next working day, so the booking date can be days later.
	 */
	date: string
	bookingDate: string
	/** Time of day (HH:MM) for card and iDEAL payments, when present. */
	time?: string
	/** Signed amount in cents: negative is money out. */
	amount: number
	kind: TxKind
	counterparty: string
	counterpartyIban: string
	description: string
	/** Original AddtlNtryInf text, kept for searching and debugging. */
	raw: string
}

export interface ParsedBalance {
	account: string
	date: string
	/** Closing booked balance, in cents. */
	amount: number
}

export interface ParsedStatement {
	transactions: ParsedTx[]
	balances: ParsedBalance[]
	accounts: string[]
}

const NS = "urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"

/** "000000000000023.23" → 2323 */
export function toCents(value: string): number {
	const [whole = "0", frac = ""] = value.trim().split(".")
	return parseInt(whole, 10) * 100 + parseInt((frac + "00").slice(0, 2), 10)
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim()

// Keys ABN AMRO uses in the structured "/TRTP/.../NAME/.../REMI/..." text.
const KEYS = [
	"TRTP",
	"CSID",
	"NAME",
	"MARF",
	"REMI",
	"IBAN",
	"BIC",
	"EREF",
	"ORDP",
	"BENM",
	"ID",
	"ADDR",
	"SVCL",
	"CNTP",
	"RTRN",
	"ISDT",
	"PREF",
	"IREF",
	"ULTC",
	"ULTD",
	"PURP",
]
const KEY_RE = new RegExp(`/(${KEYS.join("|")})/`, "g")

/** Splits "/TRTP/iDEAL/IBAN/NL.../NAME/Foo/REMI/bar/baz" into key/value pairs. */
export function parseStructured(text: string): Record<string, string> {
	const out: Record<string, string> = {}
	const matches = [...text.matchAll(KEY_RE)]
	matches.forEach((m, i) => {
		const start = m.index! + m[0].length
		const end = i + 1 < matches.length ? matches[i + 1]!.index! : text.length
		// The first occurrence wins (REMI text could, in theory, contain a key).
		out[m[1]!] ??= squash(text.slice(start, end))
	})
	return out
}

// "BEA, Betaalpas   IKEA Utrecht,PAS144   NR:3FXZ4S, 01.06.26/12:01   HOUTEN"
const CARD_RE =
	/^(BEA|GEA), Betaalpas\s+(.+?),PAS\d+\s+NR:([^,\s]+),?\s+(\d\d)\.(\d\d)\.(\d\d)\/(\d\d)[:.](\d\d)\s*(.*)$/s

/**
 * iDEAL references start with the moment of payment: "19-09-2026 18:35 7030335313091144".
 * Ignored when it doesn't look like a plausible payment time (after booking, or over a
 * week before it), in case some other reference happens to start with a date.
 */
export function paymentStamp(
	ref: string,
	bookingDate: string,
): { date: string; time: string } | null {
	const m = ref.match(/^(\d\d)-(\d\d)-(\d{4}) (\d\d):(\d\d)\b/)
	if (!m) return null
	const date = `${m[3]}-${m[2]}-${m[1]}`
	const days = (Date.parse(bookingDate) - Date.parse(date)) / 86_400_000
	if (!(days >= 0 && days <= 7)) return null
	return { date, time: `${m[4]}:${m[5]}` }
}

function kindFromTrtp(trtp: string): TxKind {
	const t = trtp.toLowerCase()
	if (t.startsWith("ideal")) return "ideal"
	if (t.includes("incasso")) return "direct-debit"
	if (t.includes("overboeking") || t.startsWith("wero") || t.includes("transfer"))
		return "transfer"
	return "other"
}

function text(el: Element | null | undefined, path: string): string {
	let cur: Element | null | undefined = el
	for (const name of path.split("/")) {
		if (!cur) return ""
		cur = [...cur.children].find((c) => c.localName === name) ?? null
	}
	return cur?.textContent?.trim() ?? ""
}

function child(el: Element | null | undefined, path: string): Element | null {
	let cur: Element | null | undefined = el
	for (const name of path.split("/")) {
		if (!cur) return null
		cur = [...cur.children].find((c) => c.localName === name) ?? null
	}
	return cur ?? null
}

/** Small, stable string hash (FNV-1a) for fallback ids. */
function hash(s: string): string {
	let h = 0x811c9dc5
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i)
		h = Math.imul(h, 0x01000193)
	}
	return (h >>> 0).toString(36)
}

export function parseCamt053(xml: string): ParsedStatement {
	const doc = new DOMParser().parseFromString(xml, "application/xml")
	if (
		!doc.documentElement ||
		doc.documentElement.localName === "parsererror" ||
		doc.getElementsByTagName("parsererror").length
	) {
		throw new Error("Not a valid XML file")
	}
	const root = doc.documentElement
	if (root.localName !== "Document" || !(root.namespaceURI ?? "").includes("camt.053")) {
		throw new Error("Not a CAMT.053 statement")
	}
	if (root.namespaceURI !== NS) {
		console.warn(`Unexpected CAMT version ${root.namespaceURI}; parsing anyway`)
	}

	const transactions: ParsedTx[] = []
	const balances: ParsedBalance[] = []
	const accounts = new Set<string>()
	const seen = new Map<string, number>()

	const stmts = [...root.children]
		.filter((c) => c.localName === "BkToCstmrStmt")
		.flatMap((c) => [...c.children].filter((s) => s.localName === "Stmt"))

	for (const stmt of stmts) {
		const account = text(stmt, "Acct/Id/IBAN")
		accounts.add(account)

		for (const bal of [...stmt.children].filter((c) => c.localName === "Bal")) {
			if (text(bal, "Tp/CdOrPrtry/Cd") !== "CLBD") continue
			const sign = text(bal, "CdtDbtInd") === "DBIT" ? -1 : 1
			balances.push({
				account,
				date: text(bal, "Dt/Dt"),
				amount: sign * toCents(text(bal, "Amt")),
			})
		}

		for (const ntry of [...stmt.children].filter((c) => c.localName === "Ntry")) {
			if (text(ntry, "Sts") && text(ntry, "Sts") !== "BOOK") continue

			const isDebit = text(ntry, "CdtDbtInd") === "DBIT"
			const amount = (isDebit ? -1 : 1) * toCents(text(ntry, "Amt"))
			const bookingDate = text(ntry, "BookgDt/Dt")
			const valueDate = text(ntry, "ValDt/Dt")
			const raw = text(ntry, "AddtlNtryInf")
			const tx = child(ntry, "NtryDtls/TxDtls")

			let date = valueDate || bookingDate
			let time: string | undefined
			let kind: TxKind = "other"
			let counterparty = ""
			let counterpartyIban = ""
			let description = ""

			const card = raw.match(CARD_RE)
			if (raw.startsWith("/")) {
				const f = parseStructured(raw)
				kind = kindFromTrtp(f.TRTP ?? "")
				const party = isDebit ? "Cdtr" : "Dbtr"
				const nm = text(tx, `RltdPties/${party}/Nm`)
				// ABN AMRO truncates <Nm>; the NAME field usually has the full name.
				counterparty = f.NAME && f.NAME.length >= nm.length ? f.NAME : nm || f.NAME || ""
				counterpartyIban = text(tx, `RltdPties/${party}Acct/Id/IBAN`) || f.IBAN || ""
				description = squash(text(tx, "RmtInf/Ustrd") || f.REMI || "")
				if (kind === "ideal") {
					const stamp = paymentStamp(text(tx, "Refs/EndToEndId") || f.EREF || "", bookingDate)
					if (stamp) ({ date, time } = stamp)
				}
			} else if (card) {
				const [, type, merchant, , dd, mm, yy, hh, mi, place] = card
				kind = type === "GEA" ? "atm" : "card"
				counterparty = squash(merchant!)
				description = squash(place ?? "")
				date = `20${yy}-${mm}-${dd}`
				time = `${hh}:${mi}`
			} else {
				// Fixed-width text: first 32 characters name the party.
				counterparty = squash(raw.slice(0, 32))
				description = squash(raw.slice(32))
				if (/^ABN AMRO/i.test(counterparty)) kind = "fee"
				if (/interest|rente/i.test(counterparty)) {
					kind = "interest"
					description = squash(raw)
					counterparty = "ABN AMRO Bank N.V."
				}
			}

			// Fallback id for entries without a bank reference (fees, interest, card refunds).
			const ref = text(ntry, "AcctSvcrRef")
			let id: string
			if (ref && ref !== "NOTPROVIDED") {
				id = `${account}:${ref}`
			} else {
				const key = `${account}:${bookingDate}:${amount}:${hash(squash(raw))}`
				const n = (seen.get(key) ?? 0) + 1
				seen.set(key, n)
				id = `${key}:${n}`
			}

			transactions.push({
				id,
				account,
				date,
				bookingDate,
				time,
				amount,
				kind,
				counterparty,
				counterpartyIban,
				description,
				raw,
			})
		}
	}

	return { transactions, balances, accounts: [...accounts] }
}
