<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Review</h1>
				<p class="muted">
					{{ done }} of {{ txs.length }} transactions have a category ({{
						percent(txs.length ? done / txs.length : null)
					}}). Uncategorized ones are grouped by counterparty, biggest amounts first. A rule
					also categorizes future imports.
				</p>
			</div>
		</div>

		<p v-if="loaded && !groups.length" class="card">
			Everything has a category. <NuxtLink to="/">See the overview</NuxtLink>.
		</p>

		<ReviewGroup v-for="g in visible" :key="g.key" :group="g" />

		<button v-if="groups.length > limit" @click="limit += 25">
			Show more ({{ groups.length - limit }} left)
		</button>
	</div>
</template>

<script setup lang="ts">
	import type { ReviewGroup as Group } from "~/utils/stats"

	const txs = useTransactions()
	const loaded = txs.loaded
	const limit = ref(25)

	const done = computed(() => txs.value.filter((t) => t.category).length)

	const groups = computed<Group[]>(() => {
		const map = new Map<string, Group>()
		for (const t of txs.value) {
			if (t.category) continue
			// PayPal debits are grouped by the merchant behind them, not by "PayPal".
			const name = payee(t)
			const key = name.toLowerCase()
			const g = map.get(key) ?? { key, name, txs: [], total: 0 }
			g.txs.push(t)
			g.total += t.amount
			map.set(key, g)
		}
		return [...map.values()].sort(
			(a, b) =>
				b.txs.reduce((s, t) => s + Math.abs(t.amount), 0) -
				a.txs.reduce((s, t) => s + Math.abs(t.amount), 0),
		)
	})

	const visible = computed(() => groups.value.slice(0, limit.value))
</script>
