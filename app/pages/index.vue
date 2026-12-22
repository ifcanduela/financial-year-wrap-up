<template>
	<div v-if="loaded && !txs.length" class="card empty">
		<h1>Your year, in numbers</h1>
		<p class="muted">
			Everything stays in this browser. Start by importing your CAMT.053 statements.
		</p>
		<NuxtLink to="/import" class="button">Import statements</NuxtLink>
	</div>

	<div v-else-if="txs.length">
		<div class="page-head">
			<div>
				<h1>{{ year }} overview</h1>
				<p class="muted">
					{{ yearTxs.length }} transactions, {{ firstDate }} – {{ lastDate }}.
					<template v-if="untagged">
						<NuxtLink to="/review">{{ untagged }} still need a category</NuxtLink>; until then
						they count as income or spending by sign.
					</template>
				</p>
			</div>
			<select v-if="years.length > 1" v-model="year">
				<option v-for="y in years" :key="y">{{ y }}</option>
			</select>
		</div>

		<div class="tiles">
			<div class="tile">
				<div class="label">Income</div>
				<div class="value">{{ moneyRound(stats.income) }}</div>
			</div>
			<div class="tile">
				<div class="label">Spending</div>
				<div class="value">{{ moneyRound(stats.spending) }}</div>
				<div class="sub">{{ moneyRound(stats.spending / activeMonths) }} per month</div>
			</div>
			<div class="tile">
				<div class="label">Saved</div>
				<div class="value">{{ moneyRound(stats.net) }}</div>
				<div class="sub">Savings rate {{ percent(stats.savingsRate) }}</div>
			</div>
			<div class="tile">
				<div class="label">Fixed costs</div>
				<div class="value">
					{{ percent(stats.spending ? stats.fixed / stats.spending : null) }}
				</div>
				<div class="sub">{{ moneyRound(stats.fixed) }} of spending</div>
			</div>
		</div>

		<div class="card">
			<h2>Income and spending per month</h2>
			<EChart :option="monthlyOption" />
		</div>

		<div class="card">
			<h2>Saved per month</h2>
			<EChart :option="netOption" height="240px" />
		</div>

		<div class="card">
			<h2>Spending by category</h2>
			<p class="muted">Click a bar to see its transactions.</p>
			<EChart
				:option="categoryOption"
				:height="`${Math.max(200, stats.byCategory.length * 30 + 40)}px`"
				@click="openCategory"
			/>
		</div>

		<details class="card">
			<summary>Monthly table</summary>
			<table>
				<thead>
					<tr>
						<th>Month</th>
						<th class="num">Income</th>
						<th class="num">Spending</th>
						<th class="num">Saved</th>
					</tr>
				</thead>
				<tbody>
					<tr v-for="m in stats.months" :key="m.month">
						<td>{{ monthLabel(m.month) }}</td>
						<td class="num">{{ money(m.income) }}</td>
						<td class="num">{{ money(m.spending) }}</td>
						<td class="num">{{ money(m.net) }}</td>
					</tr>
				</tbody>
			</table>
		</details>
	</div>
</template>

<script setup lang="ts">
	const txs = useTransactions()
	const loaded = txs.loaded
	const { map: categories } = useCategories()
	const { years, year } = useYear(txs)
	const theme = useChartTheme()

	const yearTxs = computed(() => txs.value.filter((t) => t.date.startsWith(year.value)))
	const untagged = computed(() => yearTxs.value.filter((t) => !t.category).length)
	const stats = computed(() => yearStats(txs.value, categories.value, year.value))
	const firstDate = computed(() => yearTxs.value.at(-1)?.date ?? "")
	const lastDate = computed(() => yearTxs.value[0]?.date ?? "")
	const activeMonths = computed(() =>
		Math.max(1, stats.value.months.filter((m) => m.income || m.spending).length),
	)

	const catName = (id: string) =>
		id === UNCATEGORIZED ? "Not categorized yet" : (categories.value.get(id)?.name ?? id)

	function base() {
		const t = theme.value
		return {
			textStyle: { fontFamily: t.font, color: t.text2 },
			grid: { left: 8, right: 8, top: 36, bottom: 8, containLabel: true },
			tooltip: {
				trigger: "axis" as const,
				axisPointer: { type: "shadow" as const, shadowStyle: { color: t.grid, opacity: 0.5 } },
				backgroundColor: t.surface,
				borderColor: t.grid,
				textStyle: { color: t.text, fontFamily: t.font },
				extraCssText: t.dark
					? `border-radius: 4px; box-shadow: 0 0 18px ${t.accent.replace("rgb(", "rgba(").replace(")", ", 0.25)")}`
					: "border-radius: 4px; box-shadow: 0 2px 0 rgba(20, 33, 61, 0.08)",
				valueFormatter: (v: unknown) => money(Number(v) * 100),
			},
			yAxis: {
				type: "value" as const,
				splitLine: { lineStyle: { color: t.grid } },
				axisLabel: {
					color: t.text2,
					hideOverlap: true,
					formatter: (v: number) => moneyRound(v * 100),
				},
			},
		}
	}

	const xMonths = computed(() => ({
		type: "category" as const,
		data: stats.value.months.map((m) => monthLabel(m.month)),
		axisLine: { lineStyle: { color: theme.value.axis } },
		axisTick: { show: false },
		axisLabel: { color: theme.value.text2 },
	}))

	/** At night the bars glow in their own color. */
	const glow = (color: string) =>
		theme.value.dark ? { shadowBlur: 12, shadowColor: color } : {}

	const bar = { barMaxWidth: 22, barGap: "15%" }

	const monthlyOption = computed(() => ({
		...base(),
		legend: {
			top: 0,
			left: 0,
			icon: "rect",
			itemWidth: 12,
			itemHeight: 12,
			textStyle: { color: theme.value.text2 },
		},
		xAxis: xMonths.value,
		series: [
			{
				name: "Income",
				type: "bar",
				...bar,
				color: theme.value.income,
				itemStyle: { borderRadius: [2, 2, 0, 0], ...glow(theme.value.income) },
				data: stats.value.months.map((m) => m.income / 100),
			},
			{
				name: "Spending",
				type: "bar",
				...bar,
				color: theme.value.spending,
				itemStyle: { borderRadius: [2, 2, 0, 0], ...glow(theme.value.spending) },
				data: stats.value.months.map((m) => m.spending / 100),
			},
		],
	}))

	const netOption = computed(() => ({
		...base(),
		grid: { left: 8, right: 8, top: 12, bottom: 8, containLabel: true },
		xAxis: xMonths.value,
		series: [
			{
				name: "Saved",
				type: "bar",
				barMaxWidth: 28,
				data: stats.value.months.map((m) => ({
					value: m.net / 100,
					itemStyle: {
						color: m.net >= 0 ? theme.value.pos : theme.value.neg,
						borderRadius: m.net >= 0 ? [2, 2, 0, 0] : [0, 0, 2, 2],
						...glow(m.net >= 0 ? theme.value.pos : theme.value.neg),
					},
				})),
			},
		],
	}))

	const categoryOption = computed(() => {
		const rows = [...stats.value.byCategory].reverse()
		const t = theme.value
		return {
			...base(),
			grid: { left: 8, right: 64, top: 8, bottom: 8, containLabel: true },
			tooltip: { ...base().tooltip, axisPointer: { type: "none" as const } },
			xAxis: { ...base().yAxis, splitNumber: 3 },
			yAxis: {
				type: "category" as const,
				data: rows.map((r) => catName(r.category)),
				axisLine: { lineStyle: { color: t.axis } },
				axisTick: { show: false },
				axisLabel: { color: t.text },
			},
			series: [
				{
					name: "Spending",
					type: "bar",
					barMaxWidth: 18,
					cursor: "pointer",
					label: {
						show: true,
						position: "right",
						color: t.text2,
						formatter: (p: { value: number }) => moneyRound(p.value * 100),
					},
					data: rows.map((r) => ({
						value: r.amount / 100,
						id: r.category,
						itemStyle: {
							color: r.category === UNCATEGORIZED ? t.axis : t.spending,
							borderRadius: [0, 2, 2, 0],
							...(r.category === UNCATEGORIZED ? {} : glow(t.spending)),
						},
					})),
				},
			],
		}
	})

	function openCategory(p: unknown) {
		const id = (p as { data?: { id?: string } }).data?.id
		if (id) navigateTo({ path: "/transactions", query: { year: year.value, category: id } })
	}
</script>

<style scoped>
	.empty {
		text-align: center;
		padding: 48px 16px;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	details table {
		margin-top: 12px;
	}
</style>
