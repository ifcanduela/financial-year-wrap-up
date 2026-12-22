<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Rules</h1>
				<p class="muted">
					Checked top to bottom: the first matching rule with a category wins, and tags from
					every matching rule are added. Categories set by hand are never overwritten.
				</p>
			</div>
			<div class="row">
				<button @click="exportBackup">Export backup</button>
				<label class="button">
					Import backup
					<input type="file" accept=".json,application/json" hidden @change="importBackup" />
				</label>
			</div>
		</div>

		<div class="card">
			<h2>New rule</h2>
			<div class="row">
				<select v-model="draft.field">
					<option value="counterparty">Counterparty</option>
					<option value="description">Description</option>
					<option value="iban">IBAN</option>
					<option value="any">Anything</option>
				</select>
				<span>contains</span>
				<input v-model="draft.pattern" placeholder="e.g. Albert Heijn" class="grow" />
				<input
					v-model="draftAmount"
					class="amount"
					inputmode="decimal"
					placeholder="Any amount"
					title="Exact amount, e.g. 12,99 (optional)"
					:class="{ invalid: draftAmount.trim() && draftCents === null }"
				/>
				<select v-model="draft.direction">
					<option value="any">In or out</option>
					<option value="out">Money out</option>
					<option value="in">Money in</option>
				</select>
				<CategorySelect v-model="draft.category" placeholder="No category (tags only)" />
				<input v-model="draftTags" placeholder="Tags" />
				<button
					class="primary"
					:disabled="
						(!draft.pattern.trim() && draftCents === null) ||
						(!draft.category && !draftTags.trim())
					"
					@click="create"
				>
					Add
				</button>
			</div>
			<p class="muted small">
				Matches {{ draftMatches }} transactions. The amount is optional; rules with an amount
				are added at the top so they win over broader rules.
			</p>
		</div>

		<div class="card">
			<h2>{{ rules.length }} rules</h2>
			<table class="stack">
				<thead>
					<tr>
						<th>Match</th>
						<th>Category</th>
						<th>Tags</th>
						<th class="num">Hits</th>
						<th />
					</tr>
				</thead>
				<tbody>
					<tr v-for="(r, i) in rules" :key="r.id">
						<td class="wide">
							{{ describeRule(r) }}
							<div class="amount-edit muted">
								amount
								<input
									:value="
										r.amount != null ? (r.amount / 100).toFixed(2).replace('.', ',') : ''
									"
									class="amount"
									inputmode="decimal"
									placeholder="any"
									@change="setAmount(r, ($event.target as HTMLInputElement).value)"
								/>
							</div>
						</td>
						<td>
							<CategorySelect
								:model-value="r.category"
								placeholder="—"
								@update:model-value="update(r, { category: $event })"
							/>
						</td>
						<td>
							<input
								:value="r.tags.join(', ')"
								class="tags"
								placeholder="tags"
								@change="
									update(r, { tags: parseTags(($event.target as HTMLInputElement).value) })
								"
							/>
						</td>
						<td class="num">
							<NuxtLink :to="{ path: '/transactions', query: { rule: r.id } }">{{
								hits.get(r.id!) ?? 0
							}}</NuxtLink>
						</td>
						<td class="actions">
							<button :disabled="i === 0" title="Move up" @click="move(i, -1)">↑</button>
							<button :disabled="i === rules.length - 1" title="Move down" @click="move(i, 1)">
								↓
							</button>
							<button class="danger" title="Delete" @click="remove(r)">✕</button>
						</td>
					</tr>
				</tbody>
			</table>
		</div>

		<div class="card">
			<h2>Categories</h2>
			<p class="muted">
				"Not counted" categories are left out of income and spending, e.g. moving money to
				savings or investments. Fixed costs feed the fixed vs. variable split.
			</p>
			<table class="stack">
				<thead>
					<tr>
						<th>Name</th>
						<th>Type</th>
						<th>Fixed cost</th>
						<th class="num">Transactions</th>
						<th />
					</tr>
				</thead>
				<tbody>
					<tr v-for="c in sorted" :key="c.id">
						<td class="wide">
							<input
								:value="c.name"
								@change="
									db.categories.update(c.id, {
										name: ($event.target as HTMLInputElement).value.trim() || c.name,
									})
								"
							/>
						</td>
						<td>
							<select
								:value="c.kind"
								@change="
									db.categories.update(c.id, {
										kind: ($event.target as HTMLSelectElement).value as CategoryKind,
									})
								"
							>
								<option value="expense">Spending</option>
								<option value="income">Income</option>
								<option value="transfer">Not counted</option>
							</select>
						</td>
						<td>
							<input
								type="checkbox"
								:checked="c.fixed"
								:disabled="c.kind !== 'expense'"
								@change="
									db.categories.update(c.id, {
										fixed: ($event.target as HTMLInputElement).checked,
									})
								"
							/>
						</td>
						<td class="num">{{ usage.get(c.id) ?? 0 }}</td>
						<td>
							<button
								class="danger"
								:disabled="!!usage.get(c.id) || c.id === TRANSFER_CATEGORY"
								title="Only unused categories can be deleted"
								@click="db.categories.delete(c.id)"
							>
								✕
							</button>
						</td>
					</tr>
				</tbody>
			</table>
			<div class="row add">
				<input v-model="newCategory" placeholder="New category" @keyup.enter="addCategory" />
				<button :disabled="!newCategory.trim()" @click="addCategory">Add category</button>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { CategoryKind, Rule } from "~/utils/db"

	const rules = useLiveQuery(() => db.rules.orderBy("order").toArray(), [] as Rule[])
	const txs = useTransactions()
	const { sorted } = useCategories()

	const draft = reactive<Omit<Rule, "id" | "order">>({
		field: "counterparty",
		pattern: "",
		direction: "any",
		category: null,
		tags: [],
	})
	const draftTags = ref("")
	const draftAmount = ref("")
	const draftCents = computed(() =>
		draftAmount.value.trim() ? parseAmount(draftAmount.value) : null,
	)
	const newCategory = ref("")

	const parseTags = (s: string) => [
		...new Set(
			s
				.split(",")
				.map((t) => t.trim().toLowerCase())
				.filter(Boolean),
		),
	]

	const draftMatches = computed(
		() =>
			txs.value.filter((t) => ruleMatches({ ...draft, amount: draftCents.value, order: 0 }, t))
				.length,
	)
	const hits = computed(() => {
		const m = new Map<number, number>()
		for (const r of rules.value)
			m.set(r.id!, txs.value.filter((t) => ruleMatches(r, t)).length)
		return m
	})
	const usage = computed(() => {
		const m = new Map<string, number>()
		for (const t of txs.value) if (t.category) m.set(t.category, (m.get(t.category) ?? 0) + 1)
		for (const r of rules.value)
			if (r.category) m.set(r.category, (m.get(r.category) ?? 0) + 1)
		return m
	})

	async function create() {
		await addRule({
			...draft,
			amount: draftCents.value,
			pattern: draft.pattern.trim(),
			tags: parseTags(draftTags.value),
		})
		draft.pattern = ""
		draftAmount.value = ""
		draftTags.value = ""
	}

	async function setAmount(r: Rule, value: string) {
		const cents = value.trim() ? parseAmount(value) : null
		if (value.trim() && cents === null) return alert(`“${value}” is not an amount`)
		if (cents === null && !r.pattern.trim())
			return alert("A rule needs a text match or an amount")
		await update(r, { amount: cents })
	}

	async function update(r: Rule, changes: Partial<Rule>) {
		await db.rules.update(r.id!, changes)
		await recategorizeAll()
	}

	async function move(i: number, delta: number) {
		const a = rules.value[i]!
		const b = rules.value[i + delta]!
		await db.transaction("rw", db.rules, async () => {
			await db.rules.update(a.id!, { order: b.order })
			await db.rules.update(b.id!, { order: a.order })
		})
		await recategorizeAll()
	}

	async function remove(r: Rule) {
		await db.rules.delete(r.id!)
		await recategorizeAll()
	}

	async function addCategory() {
		const name = newCategory.value.trim()
		const id = slugify(name)
		if (!id || (await db.categories.get(id))) return
		await db.categories.add({ id, name, kind: "expense", fixed: false })
		newCategory.value = ""
	}

	/** Rules, categories and hand-made choices; enough to rebuild after re-importing the XML. */
	async function exportBackup() {
		const all = await db.transactions.toArray()
		const data = {
			version: 1,
			exportedAt: new Date().toISOString(),
			categories: await db.categories.toArray(),
			rules: await db.rules.toArray(),
			accounts: await db.accounts.toArray(),
			manual: all
				.filter((t) => t.categorySource === "manual" || t.tags.length || t.note)
				.map((t) => ({
					id: t.id,
					category: t.categorySource === "manual" ? t.category : undefined,
					tags: t.tags,
					note: t.note,
				})),
		}
		const url = URL.createObjectURL(
			new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
		)
		const a = Object.assign(document.createElement("a"), {
			href: url,
			download: `wrap-up-backup-${data.exportedAt.slice(0, 10)}.json`,
		})
		a.click()
		URL.revokeObjectURL(url)
	}

	async function importBackup(e: Event) {
		const input = e.target as HTMLInputElement
		const file = input.files?.[0]
		input.value = ""
		if (!file) return
		try {
			const data = JSON.parse(await file.text())
			if (data.version !== 1) throw new Error("Unknown backup format")
			if (
				!confirm(
					`Replace rules and categories with the backup (${data.rules.length} rules, ${data.categories.length} categories)?`,
				)
			)
				return
			await db.transaction(
				"rw",
				[db.categories, db.rules, db.accounts, db.transactions],
				async () => {
					await db.categories.clear()
					await db.categories.bulkAdd(data.categories)
					await db.rules.clear()
					await db.rules.bulkAdd(data.rules)
					await db.accounts.bulkPut(data.accounts ?? [])
					for (const m of data.manual ?? []) {
						await db.transactions.update(m.id, {
							...(m.category
								? { category: m.category, categorySource: "manual" as const }
								: {}),
							tags: m.tags ?? [],
							note: m.note,
						})
					}
				},
			)
			await recategorizeAll()
		} catch (err) {
			alert(`Could not import the backup: ${err instanceof Error ? err.message : err}`)
		}
	}
</script>

<style scoped>
	.amount {
		width: 110px;
	}
	.amount-edit {
		font-size: 0.8rem;
		margin-top: 4px;
	}
	.amount-edit .amount {
		width: 90px;
		padding: 2px 6px;
		font-size: 0.8rem;
	}
	.invalid {
		border-color: var(--bad-text);
	}
	.grow {
		flex: 1;
		min-width: 160px;
	}
	.small {
		font-size: 0.85rem;
		margin: 8px 0 0;
	}
	.tags {
		width: 140px;
	}
	.actions {
		white-space: nowrap;
		text-align: right;
	}
	.actions button {
		padding: 4px 8px;
	}
	.add {
		margin-top: 12px;
	}
	label.button {
		display: inline-block;
	}
</style>
