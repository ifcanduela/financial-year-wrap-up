<template>
	<div class="card group">
		<div class="head">
			<div>
				<strong>{{ group.name }}</strong>
				<div class="muted small">
					{{ group.txs.length }}× · {{ kinds }} · {{ first
					}}{{ first !== last ? ` – ${last}` : "" }}
					<span v-if="iban"> · {{ iban }}</span>
				</div>
			</div>
			<div class="num total" :class="{ pos: group.total > 0 }">{{ money(group.total) }}</div>
		</div>

		<details>
			<summary class="muted small">Transactions</summary>
			<table class="stack">
				<tbody>
					<tr v-for="t in group.txs" :key="t.id">
						<td class="muted">{{ t.date }}</td>
						<td class="num" :class="{ pos: t.amount > 0 }">{{ money(t.amount) }}</td>
						<td class="wide desc">
							{{
								t.paypal
									? `via PayPal${t.paypal.itemTitle ? ` · ${t.paypal.itemTitle}` : ""}`
									: t.description
							}}
						</td>
					</tr>
				</tbody>
			</table>
		</details>

		<div v-if="recurring.length" class="amounts">
			<span class="muted small">Recurring amounts:</span>
			<button
				v-for="r in recurring"
				:key="r.cents"
				class="chip"
				:class="{ on: amountCents === r.cents }"
				:aria-pressed="amountCents === r.cents"
				:title="`Only match payments of exactly ${money(r.cents)}`"
				@click="toggleAmount(r.cents)"
			>
				{{ money(r.cents) }} <span class="muted">×{{ r.count }}</span>
			</button>
		</div>

		<div class="form">
			<CategorySelect v-model="category" />
			<input v-model="tags" placeholder="Tags (comma separated)" />
			<details class="advanced">
				<summary class="muted small">Rule: {{ describeRule(draft) }}</summary>
				<div class="row">
					<select v-model="field">
						<option value="counterparty">Counterparty</option>
						<option value="description">Description</option>
						<option value="iban">IBAN</option>
						<option value="any">Anything</option>
					</select>
					<span>contains</span>
					<input v-model="pattern" class="pattern" />
					<input
						v-model="amount"
						class="amount"
						inputmode="decimal"
						placeholder="Any amount"
						:class="{ invalid: amount.trim() && amountCents === null }"
						title="Exact amount, e.g. 12,99"
					/>
					<select v-model="direction">
						<option value="any">In or out</option>
						<option value="out">Money out</option>
						<option value="in">Money in</option>
					</select>
					<span class="muted small">Matches {{ matchCount }} uncategorized here</span>
				</div>
			</details>
			<div class="row">
				<button
					class="primary"
					:disabled="
						!category || (!pattern.trim() && amountCents === null) || !matchCount || busy
					"
					@click="createRule"
				>
					Create rule
				</button>
				<button :disabled="!category || !matchCount || busy" @click="setOnly">
					Only these {{ matchCount }}
				</button>
				<span v-if="amountCents !== null" class="muted small">
					Amount rules go to the top of the list, so they win over broader ones.
				</span>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { ReviewGroup as Group } from "~/utils/stats"
	import type { Rule, RuleField } from "~/utils/db"

	const props = defineProps<{ group: Group }>()

	const category = ref<string | null>(null)
	const tags = ref("")
	const field = ref<RuleField>("counterparty")
	const pattern = ref(props.group.name)
	const amount = ref("")
	const busy = ref(false)

	const amountCents = computed(() => (amount.value.trim() ? parseAmount(amount.value) : null))
	function toggleAmount(cents: number) {
		amount.value =
			amountCents.value === cents ? "" : (cents / 100).toFixed(2).replace(".", ",")
	}

	/** Amounts paid more than once in this group, most frequent first (e.g. subscriptions). */
	const recurring = computed(() => {
		const counts = new Map<number, number>()
		for (const t of props.group.txs)
			counts.set(Math.abs(t.amount), (counts.get(Math.abs(t.amount)) ?? 0) + 1)
		return [...counts]
			.filter(([, count]) => count > 1 && count < props.group.txs.length)
			.map(([cents, count]) => ({ cents, count }))
			.sort((a, b) => b.count - a.count || b.cents - a.cents)
			.slice(0, 10)
	})

	const signs = new Set(props.group.txs.map((t) => Math.sign(t.amount)))
	const direction = ref<Rule["direction"]>(
		signs.size > 1 ? "any" : signs.has(1) ? "in" : "out",
	)

	const first = computed(() => props.group.txs.at(-1)?.date)
	const last = computed(() => props.group.txs[0]?.date)
	const iban = computed(
		() => props.group.txs.find((t) => t.counterpartyIban)?.counterpartyIban,
	)
	const kinds = computed(() => [...new Set(props.group.txs.map((t) => t.kind))].join(", "))

	const draft = computed<Rule>(() => ({
		field: field.value,
		pattern: pattern.value,
		direction: direction.value,
		amount: amountCents.value,
		category: category.value,
		tags: parseTags(tags.value),
		order: 0,
	}))
	const matching = computed(() => props.group.txs.filter((t) => ruleMatches(draft.value, t)))
	const matchCount = computed(() => matching.value.length)

	/** The card stays when only part of the group was handled, so start fresh for the rest. */
	function reset() {
		amount.value = ""
		category.value = null
		tags.value = ""
	}

	const parseTags = (s: string) =>
		s
			.split(",")
			.map((t) => t.trim().toLowerCase())
			.filter(Boolean)

	async function createRule() {
		busy.value = true
		try {
			const { order: _, ...rule } = draft.value
			await addRule({ ...rule, pattern: rule.pattern.trim() })
			reset()
		} finally {
			busy.value = false
		}
	}

	async function setOnly() {
		busy.value = true
		try {
			const extra = parseTags(tags.value)
			await db.transactions.bulkUpdate(
				matching.value.map((t) => ({
					key: t.id,
					changes: {
						category: category.value,
						categorySource: "manual" as const,
						ruleId: null,
						tags: [...new Set([...t.tags, ...extra])],
					},
				})),
			)
			reset()
		} finally {
			busy.value = false
		}
	}
</script>

<style scoped>
	.head {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.total {
		font-weight: 650;
		font-size: 1.1rem;
	}
	.small {
		font-size: 0.85rem;
	}
	details {
		margin: 8px 0;
	}
	summary {
		cursor: pointer;
	}
	.desc {
		color: var(--text-2);
		font-size: 0.85rem;
		word-break: break-word;
	}
	.form {
		display: grid;
		gap: 8px;
		grid-template-columns: 1fr 1fr;
		align-items: start;
	}
	.form .advanced,
	.form .row {
		grid-column: 1 / -1;
		margin: 0;
	}
	.advanced .row {
		margin-top: 8px;
	}
	.amounts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 4px 0 12px;
	}
	.chip {
		padding: 2px 8px;
		font-size: 0.8rem;
	}
	.chip.on {
		border-color: var(--accent);
		color: var(--accent);
		box-shadow: 0 0 10px var(--glow-soft);
	}
	.amount {
		width: 110px;
	}
	.invalid {
		border-color: var(--bad-text);
	}
	.pattern {
		flex: 1;
		min-width: 160px;
	}
	@media (max-width: 640px) {
		.form {
			grid-template-columns: 1fr;
		}
	}
</style>
