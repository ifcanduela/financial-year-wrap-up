// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { db, TRANSFER_CATEGORY } from "../app/utils/db"
import { importFiles } from "../app/utils/importer"
import { addRule } from "../app/utils/rules"
import { yearStats } from "../app/utils/stats"

const dir = join(__dirname, "..", "import-data", "CAMT.053")
const files = () =>
	readdirSync(dir)
		.filter((f) => f.endsWith(".xml"))
		.map((f) => new File([readFileSync(join(dir, f), "utf8")], f, { type: "application/xml" }))

describe.runIf(existsSync(dir))("import → rules → stats", () => {
	beforeAll(async () => {
		await db.delete()
		await db.open()
	})

	it("imports once and skips duplicates the second time", async () => {
		const first = await importFiles(files())
		expect(first.failed).toEqual([])
		expect(first.added).toBeGreaterThan(600)
		const again = await importFiles(files())
		expect(again.added).toBe(0)
		expect(again.updated).toBe(0)
		expect(again.skipped).toBe(first.added)
		expect(await db.categories.count()).toBeGreaterThan(10)
	})

	it("applies rules, keeps manual choices and computes totals", async () => {
		await addRule({
			field: "counterparty",
			pattern: "ah 8641",
			direction: "out",
			category: "groceries",
			tags: [],
		})
		await addRule({
			field: "counterparty",
			pattern: "takeaway.com",
			direction: "any",
			category: "takeaway",
			tags: ["delivery"],
		})
		const ah = await db.transactions.where("category").equals("groceries").toArray()
		expect(ah.length).toBeGreaterThanOrEqual(69)
		expect(
			ah.every((t) => t.counterparty.toLowerCase().includes("ah 8641") && t.amount < 0),
		).toBe(true)

		const one = (await db.transactions.where("category").equals("takeaway").first())!
		expect(one.ruleTags).toEqual(["delivery"])
		await db.transactions.update(one.id, { category: "eating-out", categorySource: "manual" })
		await addRule({
			field: "any",
			pattern: "thuisbezorgd",
			direction: "any",
			category: "other",
			tags: [],
		})
		expect((await db.transactions.get(one.id))!.category).toBe("eating-out")

		const all = await db.transactions.toArray()
		const cats = new Map((await db.categories.toArray()).map((c) => [c.id, c]))
		const s = yearStats(all, cats, "2026")
		const sum = all
			.filter((t) => t.date.startsWith("2026") && t.category !== TRANSFER_CATEGORY)
			.reduce((a, t) => a + t.amount, 0)
		expect(s.net).toBe(sum)
		expect(s.months.reduce((a, m) => a + m.net, 0)).toBe(s.net)
		expect(s.byCategory.find((c) => c.category === "groceries")!.amount).toBe(
			-ah.reduce((a, t) => a + t.amount, 0),
		)
	})
	it("re-importing fixes dates from older imports but keeps categories and tags", async () => {
		// Simulate a row stored by the old parser: dated on the Monday it was booked.
		const row = (await db.transactions
			.filter((t) => t.time === "18:35" && t.date === "2026-09-19")
			.first())!
		await db.transactions.update(row.id, {
			date: row.bookingDate,
			time: undefined,
			category: "eating-out",
			categorySource: "manual",
			tags: ["weekend"],
		})
		const result = await importFiles(files())
		expect(result.added).toBe(0)
		expect(result.updated).toBe(1)
		expect(await db.transactions.get(row.id)).toMatchObject({
			date: "2026-09-19",
			time: "18:35",
			category: "eating-out",
			categorySource: "manual",
			tags: ["weekend"],
		})
	})
})
