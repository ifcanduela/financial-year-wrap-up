<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Transactions</h1>
				<p class="muted">
					{{ filtered.length }} shown · net {{ money(total) }}. Changing a category here
					overrides rules for that transaction.
				</p>
			</div>
		</div>

		<div class="card filters row">
			<input
				v-model="q"
				type="search"
				placeholder="Search name, description, IBAN or amount…"
				class="search"
			/>
			<button
				v-if="activeRule"
				class="rule-chip"
				title="Show all transactions"
				@click="ruleFilter = null"
			>
				Rule: {{ describeRule(activeRule) }} ✕
			</button>
			<select v-model="year">
				<option value="">All years</option>
				<option v-for="y in years" :key="y">{{ y }}</option>
			</select>
			<select v-model="month">
				<option value="">All months</option>
				<option v-for="(m, i) in MONTHS" :key="m" :value="String(i + 1).padStart(2, '0')">
					{{ m }}
				</option>
			</select>
			<select v-model="category">
				<option value="">All categories</option>
				<option :value="UNCATEGORIZED">Not categorized</option>
				<option v-for="c in sorted" :key="c.id" :value="c.id">{{ c.name }}</option>
			</select>
			<select v-model="direction">
				<option value="">In and out</option>
				<option value="out">Money out</option>
				<option value="in">Money in</option>
			</select>
		</div>

		<div class="card">
			<datalist id="tag-suggestions">
				<option v-for="tag in allTags" :key="tag" :value="tag" />
			</datalist>
			<table class="tx">
				<colgroup>
					<col class="c-money" />
					<col />
					<col class="c-cat" />
					<col class="c-tags" />
				</colgroup>
				<thead>
					<tr>
						<th class="num">Amount</th>
						<th>Counterparty</th>
						<th>Category</th>
						<th>Tags</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="t in shown" :key="t.id">
						<td class="money">
							<div class="amount" :class="{ pos: t.amount > 0 }">{{ money(t.amount) }}</div>
							<div class="when muted">
								{{ shortDate(t.date) }}{{ t.time ? ` · ${t.time}` : "" }}
							</div>
						</td>
						<td class="party">
							<div class="name">{{ payee(t) }}</div>
							<div v-if="t.paypal" class="desc">
								via PayPal{{ t.paypal.itemTitle ? ` · ${t.paypal.itemTitle}` : ""
								}}{{ t.paypal.currency !== "EUR" ? ` · ${foreign(t.paypal)}` : "" }}
							</div>
							<div v-else-if="t.description" class="desc">{{ t.description }}</div>
						</td>
						<td class="cat">
							<CategorySelect
								:model-value="t.category"
								placeholder="—"
								@update:model-value="setCategory(t, $event)"
							/>
							<div v-if="t.categorySource" class="src muted">
								<NuxtLink
									v-if="t.categorySource === 'rule' && t.ruleId !== null"
									:to="{ query: { rule: t.ruleId } }"
									:title="ruleTitle(t)"
									@click="ruleFilter = t.ruleId"
									>via rule</NuxtLink
								>
								<template v-else>{{ sourceLabel(t) }}</template>
							</div>
						</td>
						<td class="tags-cell">
							<TagEditor
								:tags="t.tags"
								:rule-tags="t.ruleTags"
								list="tag-suggestions"
								@update:tags="setTags(t, $event)"
							/>
						</td>
					</tr>
				</tbody>
			</table>
			<button v-if="filtered.length > limit" class="more" @click="limit += 100">
				Show more ({{ filtered.length - limit }} left)
			</button>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { Transaction } from "~/utils/db"
	import type { PaypalInfo } from "~/utils/paypal"

	const MONTHS = [
		"Jan",
		"Feb",
		"Mar",
		"Apr",
		"May",
		"Jun",
		"Jul",
		"Aug",
		"Sep",
		"Oct",
		"Nov",
		"Dec",
	]

	const route = useRoute()
	const txs = useTransactions()
	const { sorted } = useCategories()
	const rules = useLiveQuery(() => db.rules.toArray(), [])

	const q = ref((route.query.q as string) ?? "")
	const year = ref((route.query.year as string) ?? "")
	const month = ref((route.query.month as string) ?? "")
	const category = ref((route.query.category as string) ?? "")
	const direction = ref("")
	/** Set from the Rules page: show what one rule categorized. */
	const ruleFilter = ref(route.query.rule ? Number(route.query.rule) : null)
	const activeRule = computed(() => rules.value.find((r) => r.id === ruleFilter.value))
	const limit = ref(100)

	const years = computed(() =>
		[...new Set(txs.value.map((t) => t.date.slice(0, 4)))].sort().reverse(),
	)

	const filtered = computed(() => {
		const needle = q.value.trim().toLowerCase()
		// Typing an amount such as "12,99" also finds payments of exactly that amount.
		const cents = needle ? parseAmount(needle) : null
		return txs.value.filter(
			(t) =>
				(ruleFilter.value === null || t.ruleId === ruleFilter.value) &&
				(!year.value || t.date.startsWith(year.value)) &&
				(!month.value || t.date.slice(5, 7) === month.value) &&
				(!category.value ||
					(category.value === UNCATEGORIZED ? !t.category : t.category === category.value)) &&
				(!direction.value || (direction.value === "in" ? t.amount > 0 : t.amount < 0)) &&
				(!needle ||
					(cents !== null && Math.abs(t.amount) === cents) ||
					[
						t.counterparty,
						t.description,
						t.counterpartyIban,
						t.paypal?.name ?? "",
						t.paypal?.itemTitle ?? "",
						...t.tags,
						...t.ruleTags,
					].some((f) => f.toLowerCase().includes(needle))),
		)
	})
	const shown = computed(() => filtered.value.slice(0, limit.value))
	const total = computed(() => filtered.value.reduce((s, t) => s + t.amount, 0))

	watch([q, year, month, category, direction, ruleFilter], () => (limit.value = 100))

	/** Original PayPal amount, e.g. "US$ 10.00". */
	const foreign = (p: PaypalInfo) =>
		new Intl.NumberFormat("nl-NL", { style: "currency", currency: p.currency }).format(
			Math.abs(p.amount) / 100,
		)

	function sourceLabel(t: Transaction) {
		if (t.categorySource === "manual") return "set by hand"
		if (t.categorySource === "own-account") return "own account"
		return ""
	}

	function ruleTitle(t: Transaction) {
		const r = rules.value.find((r) => r.id === t.ruleId)
		return r ? `Rule: ${describeRule(r)}. Click to see everything it matched.` : ""
	}

	const allTags = computed(() =>
		[...new Set(txs.value.flatMap((t) => [...t.tags, ...t.ruleTags]))].sort(),
	)

	const dateFmt = new Intl.DateTimeFormat("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
	})
	const thisYear = String(new Date().getFullYear())
	const shortDate = (d: string) =>
		dateFmt.format(new Date(`${d}T12:00:00`)) +
		(d.startsWith(thisYear) ? "" : ` ${d.slice(0, 4)}`)

	async function setCategory(t: Transaction, value: string | null) {
		if (value === null) {
			// Clearing hands the transaction back to the rules.
			await db.transactions.update(t.id, { categorySource: null, category: null })
			await recategorizeAll()
		} else {
			await db.transactions.update(t.id, {
				category: value,
				categorySource: "manual",
				ruleId: null,
			})
		}
	}

	async function setTags(t: Transaction, tags: string[]) {
		await db.transactions.update(t.id, { tags })
	}
</script>

<style scoped>
	.filters {
		position: sticky;
		top: 52px;
		z-index: 5;
	}
	.rule-chip {
		border-color: var(--accent);
		font-size: 0.8rem;
	}
	.search {
		flex: 1;
		min-width: 200px;
	}
	/* Transactions table: top-aligned rows, amount + date in the first column. */
	.tx {
		table-layout: fixed;
	}
	.c-money {
		width: 130px;
	}
	.c-cat {
		width: 190px;
	}
	.c-tags {
		width: 240px;
	}
	.tx td {
		vertical-align: top;
		padding-top: 12px;
		padding-bottom: 12px;
	}
	.tx tbody tr:hover {
		background: color-mix(in srgb, var(--surface-2) 60%, transparent);
	}
	.money {
		text-align: right;
		padding-right: 16px;
	}
	.amount {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.when {
		font-size: 0.78rem;
		white-space: nowrap;
	}
	.name {
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.desc {
		color: var(--text-2);
		font-size: 0.8rem;
		overflow-wrap: anywhere;
		margin-top: 2px;
	}
	.cat select {
		width: 100%;
	}
	.src {
		font-size: 0.72rem;
		margin-top: 3px;
	}
	.src a {
		color: var(--text-2);
	}
	.tags-cell {
		padding-top: 10px;
	}

	/* Phones: name and amount on top, then category and tags side by side. */
	@media (max-width: 760px) {
		/* The filters wrap to several lines here: keep them in the page flow. */
		.filters {
			position: static;
		}
		.tx colgroup,
		.tx thead {
			display: none;
		}
		.tx tr {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
			grid-template-areas:
				"party party money"
				"cat tags tags";
			gap: 6px 12px;
			padding: 12px 0;
			border-bottom: 1px dashed var(--border);
		}
		.tx td {
			padding: 0;
			border: 0;
		}
		.party {
			grid-area: party;
		}
		.money {
			grid-area: money;
			padding-right: 0;
		}
		.cat {
			grid-area: cat;
		}
		.tags-cell {
			grid-area: tags;
		}
	}
	.more {
		margin-top: 12px;
	}
</style>
