// @vitest-environment happy-dom
import { readdirSync, readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { parseCamt053, parseStructured, paymentStamp, toCents } from "../app/utils/camt"

describe("helpers", () => {
	it("converts amounts to cents", () => {
		expect(toCents("000000000000023.23")).toBe(2323)
		expect(toCents("5.5")).toBe(550)
		expect(toCents("12")).toBe(1200)
	})

	it("parses structured descriptions, keeping slashes inside values", () => {
		const f = parseStructured(
			"/TRTP/SEPA Incasso/NAME/PayPal Europe/REMI/1049/PAYPAL/IBAN/LU89/BIC/PPLX/EREF/1049",
		)
		expect(f).toMatchObject({
			TRTP: "SEPA Incasso",
			NAME: "PayPal Europe",
			REMI: "1049/PAYPAL",
			IBAN: "LU89",
		})
	})
})

const wrap = (
	entries: string,
) => `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt>
<Acct><Id><IBAN>NL00TEST0000000001</IBAN></Id></Acct>
<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-06-02</Dt></Dt></Bal>
${entries}</Stmt></BkToCstmrStmt></Document>`

const entry = (amt: string, dir: string, info: string, ref = "", details = "") =>
	`<Ntry><Amt Ccy="EUR">${amt}</Amt><CdtDbtInd>${dir}</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-06-02</Dt></BookgDt>${ref ? `<AcctSvcrRef>${ref}</AcctSvcrRef>` : ""}${details}<AddtlNtryInf>${info}</AddtlNtryInf></Ntry>`

describe("parseCamt053", () => {
	it("parses card payments, fees and structured entries", () => {
		const xml = wrap(
			[
				entry(
					"12.50",
					"DBIT",
					"BEA, Betaalpas                  Arval Houten,PAS144             NR:3FXZ4S, 01.06.26/12:01       HOUTEN",
					"R1",
				),
				entry(
					"3.99",
					"CRDT",
					"BEA, Betaalpas                  IKEA Utrecht,PAS144             NR:AB12, 31.05.26/09:15         UTRECHT",
				),
				entry(
					"4.30",
					"DBIT",
					"ABN AMRO Bank N.V.              BasisPakket Betalen         4,30",
				),
				entry(
					"4.30",
					"DBIT",
					"ABN AMRO Bank N.V.              BasisPakket Betalen         4,30",
				),
				entry(
					"23.23",
					"DBIT",
					"/TRTP/iDEAL/Wero/IBAN/NL31ABNA0494688556/BIC/ABNANL2A/NAME/Kwalitaria De Gaard via Takeaway.com/REMI/order 1/EREF/x",
					"R2",
					"<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Kwalitaria De Gaard via</Nm></Cdtr><CdtrAcct><Id><IBAN>NL31ABNA0494688556</IBAN></Id></CdtrAcct></RltdPties><RmtInf><Ustrd>order 1</Ustrd></RmtInf></TxDtls></NtryDtls>",
				),
			].join(""),
		)

		const {
			transactions: [card, refund, fee1, fee2, ideal],
			balances,
		} = parseCamt053(xml)

		expect(balances).toEqual([
			{ account: "NL00TEST0000000001", date: "2026-06-02", amount: 10000 },
		])
		expect(card).toMatchObject({
			kind: "card",
			amount: -1250,
			counterparty: "Arval Houten",
			description: "HOUTEN",
			date: "2026-06-01",
			time: "12:01",
			bookingDate: "2026-06-02",
		})
		expect(refund).toMatchObject({
			kind: "card",
			amount: 399,
			counterparty: "IKEA Utrecht",
			date: "2026-05-31",
		})
		expect(fee1).toMatchObject({
			kind: "fee",
			counterparty: "ABN AMRO Bank N.V.",
			description: "BasisPakket Betalen 4,30",
		})
		expect(fee1!.id).not.toBe(fee2!.id)
		expect(ideal).toMatchObject({
			kind: "ideal",
			counterparty: "Kwalitaria De Gaard via Takeaway.com",
			counterpartyIban: "NL31ABNA0494688556",
			description: "order 1",
		})
	})

	it("dates payments when they happened, not when the bank booked them", () => {
		// Booked on Monday 21 Sep; paid on Saturday 19 Sep.
		const booked = (info: string, valDt: string, details = "") =>
			entry("10.00", "DBIT", info, "", details).replace(
				"<BookgDt><Dt>2026-06-02</Dt></BookgDt>",
				`<BookgDt><Dt>2026-09-21</Dt></BookgDt><ValDt><Dt>${valDt}</Dt></ValDt>`,
			)
		const [ideal, transfer, card] = parseCamt053(
			wrap(
				[
					booked(
						"/TRTP/iDEAL/IBAN/NL31/NAME/De Pieper via Takeaway.com/REMI/order/EREF/19-09-2026 18:35 7030335313091144",
						"2026-09-19",
						"<NtryDtls><TxDtls><Refs><EndToEndId>19-09-2026 18:35 7030335313091144</EndToEndId></Refs></TxDtls></NtryDtls>",
					),
					booked("/TRTP/SEPA Overboeking/IBAN/NL13/NAME/VvE/REMI/bijdrage", "2026-09-20"),
					booked(
						"BEA, Betaalpas                  IKEA Utrecht,PAS144             NR:AB12, 18.09.26/09:15         UTRECHT",
						"2026-09-21",
					),
				].join(""),
			),
		).transactions
		expect(ideal).toMatchObject({
			date: "2026-09-19",
			time: "18:35",
			bookingDate: "2026-09-21",
		})
		expect(transfer).toMatchObject({ date: "2026-09-20", bookingDate: "2026-09-21" })
		expect(transfer!.time).toBeUndefined()
		expect(card).toMatchObject({ date: "2026-09-18", time: "09:15" })
	})

	it("only trusts reference timestamps that fit the booking date", () => {
		expect(paymentStamp("19-09-2026 18:35 7030", "2026-09-21")).toEqual({
			date: "2026-09-19",
			time: "18:35",
		})
		expect(paymentStamp("19-09-2026 18:35 7030", "2026-09-19")).not.toBeNull()
		expect(paymentStamp("22-09-2026 18:35 7030", "2026-09-21")).toBeNull() // after booking
		expect(paymentStamp("01-01-2026 10:00 7030", "2026-09-21")).toBeNull() // months earlier
		expect(paymentStamp("1049278724809", "2026-09-21")).toBeNull()
	})

	it("gives the same ids when the same file is parsed twice", () => {
		const xml = wrap(entry("4.30", "DBIT", "ABN AMRO Bank N.V.              Fee"))
		expect(parseCamt053(xml).transactions[0]!.id).toBe(parseCamt053(xml).transactions[0]!.id)
	})

	it("rejects other XML", () => {
		expect(() => parseCamt053("<foo/>")).toThrow()
	})
})

// Sanity check against the real exports, when they are present locally.
const dir = join(__dirname, "..", "import-data", "CAMT.053")
describe.runIf(existsSync(dir))("real statements", () => {
	it("parses every file with unique ids and sensible fields", () => {
		const all = readdirSync(dir)
			.filter((f) => f.endsWith(".xml"))
			.flatMap((f) => parseCamt053(readFileSync(join(dir, f), "utf8")).transactions)
		expect(all.length).toBeGreaterThan(500)
		const ids = new Set(all.map((t) => t.id))
		expect(ids.size).toBe(all.length)
		expect(
			all.every(
				(t) =>
					/^\d{4}-\d\d-\d\d$/.test(t.date) && Number.isInteger(t.amount) && t.amount !== 0,
			),
		).toBe(true)
		// Never dated after the bank booked it.
		expect(all.filter((t) => t.date > t.bookingDate)).toEqual([])
		// The weekend Takeaway orders booked on Monday 21 September.
		const takeaway = all
			.filter((t) => t.bookingDate === "2026-09-21" && t.counterparty.includes("Takeaway"))
			.map((t) => `${t.date} ${t.time}`)
			.sort()
		expect(takeaway).toEqual(["2026-09-19 18:35", "2026-09-20 18:37", "2026-09-21 18:22"])
		const nameless = all.filter((t) => !t.counterparty)
		expect(nameless).toEqual([])
		const kinds = all.reduce<Record<string, number>>(
			(m, t) => ({ ...m, [t.kind]: (m[t.kind] ?? 0) + 1 }),
			{},
		)
		expect(Object.keys(kinds).sort()).toEqual([
			"atm",
			"card",
			"direct-debit",
			"fee",
			"ideal",
			"interest",
			"transfer",
		])
	})
})
