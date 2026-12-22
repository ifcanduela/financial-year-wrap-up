// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { db } from "../app/utils/db"
import { importFiles, importPaypalFiles } from "../app/utils/importer"
import { matchPaypal, parseCsv, parsePaypalAmount, parsePaypalCsv } from "../app/utils/paypal"
import { addRule, ruleMatches } from "../app/utils/rules"

const HEADER =
	'"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID","Item Title","Reference Txn ID","Balance Impact"'
const row = (...f: string[]) => f.map((v) => `"${v}"`).join(",")

// A USD purchase funded by the bank (with conversion rows), a EUR one, and one paid from
// the PayPal balance.
const CSV = [
	HEADER,
	row(
		"08/01/2026",
		"19:19:41",
		"CET",
		"GitHub, Inc.",
		"PreApproved Payment Bill User Payment",
		"Completed",
		"USD",
		"-10.00",
		"0.00",
		"-10.00",
		"PAY1",
		"",
		"B-1",
		"Debit",
	),
	row(
		"08/01/2026",
		"19:19:41",
		"CET",
		"",
		"Bank Deposit to PP Account ",
		"Pending",
		"EUR",
		"8.93",
		"0.00",
		"8.93",
		"DEP1",
		"",
		"PAY1",
		"Credit",
	),
	row(
		"08/01/2026",
		"19:19:41",
		"CET",
		"",
		"General Currency Conversion",
		"Completed",
		"EUR",
		"-8.93",
		"0.00",
		"-8.93",
		"CONV1",
		"",
		"PAY1",
		"Debit",
	),
	row(
		"08/01/2026",
		"19:19:41",
		"CET",
		"",
		"General Currency Conversion",
		"Completed",
		"USD",
		"10.00",
		"0.00",
		"10.00",
		"CONV2",
		"",
		"PAY1",
		"Credit",
	),
	row(
		"24/01/2026",
		"10:00:00",
		"CET",
		"Google",
		"PreApproved Payment Bill User Payment",
		"Completed",
		"EUR",
		"-13.99",
		"0.00",
		"-13.99",
		"PAY2",
		"YouTube Premium",
		"B-2",
		"Debit",
	),
	row(
		"24/01/2026",
		"10:00:00",
		"CET",
		"",
		"Bank Deposit to PP Account ",
		"Pending",
		"EUR",
		"13.99",
		"0.00",
		"13.99",
		"DEP2",
		"YouTube Premium",
		"PAY2",
		"Credit",
	),
	row(
		"25/01/2026",
		"11:00:00",
		"CET",
		"Someone",
		"Express Checkout Payment",
		"Completed",
		"EUR",
		"-5.00",
		"0.00",
		"-5.00",
		"PAY3",
		"",
		"",
		"Debit",
	),
].join("\r\n")

const bank = (
	id: string,
	date: string,
	amount: number,
	counterparty = "PayPal Europe S.a.r.l. et Cie S.C.A",
) => ({
	id,
	date,
	amount,
	counterparty,
	raw: "",
})

describe("PayPal CSV", () => {
	it("parses quoted fields, escaped quotes and newlines", () => {
		expect(parseCsv('\uFEFF"a","b ""c""","d\ne"\r\n1,2,3\n')).toEqual([
			["a", 'b "c"', "d\ne"],
			["1", "2", "3"],
		])
	})

	it("reads amounts in either decimal style", () => {
		expect(parsePaypalAmount("-1,234.56")).toBe(-123456)
		expect(parsePaypalAmount("-1.234,56")).toBe(-123456)
		expect(parsePaypalAmount("8.93")).toBe(893)
		expect(parsePaypalAmount("0,10")).toBe(10)
	})

	it("collapses each purchase into one payment with its bank amount", () => {
		expect(parsePaypalCsv(CSV)).toEqual([
			{
				id: "PAY1",
				date: "2026-01-08",
				time: "19:19",
				name: "GitHub, Inc.",
				itemTitle: "",
				type: "PreApproved Payment Bill User Payment",
				currency: "USD",
				amount: -1000,
				bankAmount: 893,
			},
			{
				id: "PAY2",
				date: "2026-01-24",
				time: "10:00",
				name: "Google",
				itemTitle: "YouTube Premium",
				type: "PreApproved Payment Bill User Payment",
				currency: "EUR",
				amount: -1399,
				bankAmount: 1399,
			},
			{
				id: "PAY3",
				date: "2026-01-25",
				time: "11:00",
				name: "Someone",
				itemTitle: "",
				type: "Express Checkout Payment",
				currency: "EUR",
				amount: -500,
				bankAmount: null,
			},
		])
	})

	it("reads the Spanish short export, pairing deposits with payments by time", () => {
		const es = [
			'"Fecha","Hora","Zona horaria","Nombre","Tipo","Estado","Divisa","Importe","Tarifas","Total","Tipo de cambio","Id. del recibo","Saldo","Id. de transacción","Descripción"',
			row(
				"06/01/2026",
				"10:50:48",
				"CET",
				"Sony",
				"Pago con Pago de usuario de BillPay preaprobado",
				"Completado",
				"EUR",
				"-11,99",
				"0,00",
				"-11,99",
				"",
				"",
				"-11,99",
				"ES1",
				"",
			),
			row(
				"06/01/2026",
				"10:50:48",
				"CET",
				"",
				"Depósito bancario en cuenta PayPal ",
				"Pendiente",
				"EUR",
				"11,99",
				"0,00",
				"11,99",
				"",
				"",
				"0,00",
				"ESD1",
				"",
			),
			// Two payments in the same second: amounts decide which deposit is which.
			row(
				"15/03/2026",
				"09:46:41",
				"CET",
				"Shop A",
				"Pago exprés",
				"Completado",
				"EUR",
				"-1,99",
				"0,00",
				"-1,99",
				"",
				"",
				"-1,99",
				"ES2",
				"",
			),
			row(
				"15/03/2026",
				"09:46:41",
				"CET",
				"Shop B",
				"Pago exprés",
				"Completado",
				"EUR",
				"-1.234,50",
				"0,00",
				"-1.234,50",
				"",
				"",
				"-1.234,50",
				"ES3",
				"Consola",
			),
			row(
				"15/03/2026",
				"09:46:41",
				"CET",
				"",
				"Depósito bancario en cuenta PayPal ",
				"Pendiente",
				"EUR",
				"1.234,50",
				"0,00",
				"1.234,50",
				"",
				"",
				"0,00",
				"ESD3",
				"",
			),
			row(
				"15/03/2026",
				"09:46:42",
				"CET",
				"",
				"Depósito bancario en cuenta PayPal ",
				"Pendiente",
				"EUR",
				"1,99",
				"0,00",
				"1,99",
				"",
				"",
				"0,00",
				"ESD2",
				"",
			),
			row(
				"16/03/2026",
				"08:00:00",
				"CET",
				"Refused",
				"Pago exprés",
				"Denegado",
				"EUR",
				"-9,00",
				"0,00",
				"-9,00",
				"",
				"",
				"0,00",
				"ES4",
				"",
			),
		].join("\n")
		expect(
			parsePaypalCsv(es).map((p) => [
				p.id,
				p.date,
				p.name,
				p.itemTitle,
				p.amount,
				p.bankAmount,
			]),
		).toEqual([
			["ES1", "2026-01-06", "Sony", "", -1199, 1199],
			["ES2", "2026-03-15", "Shop A", "", -199, 199],
			["ES3", "2026-03-15", "Shop B", "Consola", -123450, 123450],
		])
	})

	it("rejects other CSVs", () => {
		expect(() => parsePaypalCsv("a,b\n1,2")).toThrow(/PayPal/)
	})
})

describe("matching", () => {
	const payments = parsePaypalCsv(CSV)

	it("links by euro amount within a week after the payment", () => {
		const links = matchPaypal(payments, [
			bank("b1", "2026-01-12", -893),
			bank("b2", "2026-01-23", -1399), // before the payment
			bank("b3", "2026-01-27", -1399),
			bank("b4", "2026-01-26", -500), // PAY3 was paid from the balance
			bank("b5", "2026-01-12", -893, "Albert Heijn"), // not PayPal
		])
		expect([...links].map(([t, p]) => [t, p.id])).toEqual([
			["b1", "PAY1"],
			["b3", "PAY2"],
		])
	})

	it("gives each debit to one payment, closest date first", () => {
		const twice = [
			{ ...payments[1]!, id: "A", date: "2026-03-01" },
			{ ...payments[1]!, id: "B", date: "2026-03-02" },
		]
		const links = matchPaypal(twice, [
			bank("late", "2026-03-04", -1399),
			bank("early", "2026-03-02", -1399),
			bank("tooLate", "2026-03-20", -1399),
		])
		expect(Object.fromEntries([...links].map(([t, p]) => [p.id, t]))).toEqual({
			A: "early",
			B: "late",
		})
	})

	it("lets counterparty rules match the merchant", () => {
		const tx = {
			...bank("x", "2026-01-12", -893),
			counterpartyIban: "",
			description: "",
			kind: "direct-debit" as const,
			account: "",
			bookingDate: "",
			paypal: {
				id: "PAY1",
				name: "GitHub, Inc.",
				itemTitle: "",
				currency: "USD",
				amount: -1000,
			},
		}
		const rule = {
			field: "counterparty" as const,
			pattern: "github",
			direction: "out" as const,
			category: "subscriptions",
			tags: [],
			order: 0,
		}
		expect(ruleMatches(rule, tx)).toBe(true)
		expect(ruleMatches(rule, { ...tx, paypal: undefined })).toBe(false)
	})
})

// End to end against the real exports, when they are present locally.
const data = join(__dirname, "..", "import-data")
const camt = join(data, "CAMT.053")
const pp = join(data, "PayPal")
describe.runIf(existsSync(camt) && existsSync(pp))("real PayPal export", () => {
	const read = (dir: string, ext: string) =>
		readdirSync(dir)
			.filter((f) => f.toLowerCase().endsWith(ext))
			.map((f) => new File([readFileSync(join(dir, f), "utf8")], f))

	beforeAll(async () => {
		await db.delete()
		await db.open()
	})

	it("links every bank-funded payment, in either import order", async () => {
		const first = await importPaypalFiles(read(pp, ".csv"))
		expect(first.failed).toEqual([])
		expect(first.bankFunded).toBeGreaterThan(0)
		expect(first.matched).toBe(0) // no statements yet

		await importFiles(read(camt, ".xml"))
		const again = await importPaypalFiles(read(pp, ".csv"))
		const linked = await db.transactions.filter((t) => !!t.paypal).toArray()
		expect(linked.length).toBe(again.matched)
		expect(linked.every((t) => /paypal/i.test(t.counterparty) && t.amount < 0)).toBe(true)
		// Every PayPal debit on the statements is explained by one of the exports...
		expect(again.unexplained).toEqual([])
		// ...and the only payments left are too recent for PayPal to have collected them.
		const last = (await db.transactions.toArray())
			.map((t) => t.bookingDate)
			.sort()
			.at(-1)!
		const lastDay = Date.parse(last) / 86_400_000
		expect(
			again.unmatched.filter((p) => lastDay - Date.parse(p.date) / 86_400_000 > 4),
		).toEqual([])
	})

	it("keeps links through a bank re-import and feeds rules", async () => {
		await importFiles(read(camt, ".xml"))
		await addRule({
			field: "counterparty",
			pattern: "github",
			direction: "out",
			category: "subscriptions",
			tags: [],
		})
		const gh = await db.transactions.where("category").equals("subscriptions").toArray()
		expect(gh.length).toBeGreaterThan(0)
		expect(gh.every((t) => t.paypal?.name.startsWith("GitHub"))).toBe(true)
	})
})
