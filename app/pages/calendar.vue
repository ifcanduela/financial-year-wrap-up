<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Daily spending {{ year }}</h1>
				<p class="muted">
					Each square is a day; the stronger the color, the more you spent. Refunds are netted
					out; income and transfers are left out.
				</p>
			</div>
			<select v-if="years.length > 1" v-model="year">
				<option v-for="y in years" :key="y">{{ y }}</option>
			</select>
		</div>

		<div class="card filters row">
			<input v-model="name" type="search" placeholder="Name, e.g. Albert Heijn" class="grow" />
			<select v-model="category">
				<option value="">All categories</option>
				<option :value="UNCATEGORIZED">Not categorized</option>
				<option v-for="c in spendCategories" :key="c.id" :value="c.id">{{ c.name }}</option>
			</select>
			<select v-model="tag" :disabled="!allTags.length">
				<option value="">{{ allTags.length ? "All tags" : "No tags yet" }}</option>
				<option v-for="t in allTags" :key="t" :value="t">{{ t }}</option>
			</select>
			<label
				class="check"
				:title="fixedCount ? '' : 'Mark categories as fixed costs on the Rules page'"
			>
				<input v-model="variableOnly" type="checkbox" />
				Leave out fixed costs
			</label>
			<button v-if="filtered" @click="clearFilters">Clear</button>
		</div>

		<div class="tiles">
			<div class="tile">
				<div class="label">Spent</div>
				<div class="value">{{ moneyRound(total) }}</div>
				<div class="sub">{{ txCount }} transactions</div>
			</div>
			<div class="tile">
				<div class="label">Days with spending</div>
				<div class="value">{{ spendDays }}</div>
				<div class="sub">of {{ daysInRange }} days with data</div>
			</div>
			<div class="tile">
				<div class="label">Average spending day</div>
				<div class="value">{{ spendDays ? money(total / spendDays) : "–" }}</div>
			</div>
			<div class="tile">
				<div class="label">Biggest day</div>
				<div class="value">{{ topDays[0] ? moneyRound(topDays[0].total) : "–" }}</div>
				<div class="sub">{{ topDays[0] ? longDate(topDays[0].date) : "" }}</div>
			</div>
		</div>

		<div class="card">
			<div class="months" @mouseleave="hover = null">
				<section v-for="m in months" :key="m.month" class="month">
					<h3>{{ monthName(m.month) }}</h3>
					<div class="week">
						<span v-for="(d, i) in WEEKDAYS" :key="i">{{ d }}</span>
					</div>
					<div class="days">
						<span v-for="i in m.offset" :key="`b${i}`" />
						<button
							v-for="date in m.days"
							:key="date"
							class="day"
							:class="[
								`l${level(date)}`,
								{ out: !inRange(date), selected: date === selected },
							]"
							:aria-label="`${longDate(date)}: ${money(days.get(date)?.total ?? 0)}`"
							:aria-pressed="date === selected"
							@mouseenter="showTip(date, $event)"
							@focus="showTip(date, $event)"
							@blur="hover = null"
							@click="selected = selected === date ? null : date"
						/>
					</div>
				</section>
			</div>

			<div class="legend">
				<span class="muted">Less</span>
				<span v-for="(b, i) in legend" :key="i" class="swatch-item" :title="b.label">
					<span class="day swatch" :class="`l${i}`" />
					<span class="muted small">{{ b.label }}</span>
				</span>
				<span class="muted">More</span>
			</div>
		</div>

		<div
			v-if="hover && tip"
			class="tip"
			:class="{ above: tipAbove }"
			:style="{ left: `${tip.x}px`, top: `${tip.y}px` }"
			role="tooltip"
		>
			<div class="tip-date">{{ longDate(hover) }}</div>
			<div class="tip-total">{{ money(days.get(hover)?.total ?? 0) }}</div>
			<div v-for="t in days.get(hover)?.txs.slice(0, 4)" :key="t.id" class="tip-row">
				<span>{{ t.counterparty }}</span><span class="num">{{ money(-t.amount) }}</span>
			</div>
			<div v-if="(days.get(hover)?.txs.length ?? 0) > 4" class="muted small">
				+{{ days.get(hover)!.txs.length - 4 }} more
			</div>
			<div v-if="!inRange(hover)" class="muted small">No statement data for this day</div>
		</div>

		<div class="grid two">
			<div class="card">
				<h2>{{ selected ? longDate(selected) : "Pick a day" }}</h2>
				<p v-if="!selected" class="muted">Click a square to list that day's spending.</p>
				<p v-else-if="!selectedDay" class="muted">
					Nothing spent{{ filtered ? " matching the filters" : "" }}.
				</p>
				<table v-else class="stack">
					<tbody>
						<tr v-for="t in selectedDay.txs" :key="t.id">
							<td class="wide">
								<div>{{ t.counterparty }}</div>
								<div class="muted small">
									{{ catName(t.category) }}<template v-if="t.time"> · {{ t.time }}</template>
								</div>
							</td>
							<td class="num" :class="{ pos: t.amount > 0 }">{{ money(-t.amount) }}</td>
						</tr>
						<tr>
							<td class="wide"><strong>Total</strong></td>
							<td class="num">
								<strong>{{ money(selectedDay.total) }}</strong>
							</td>
						</tr>
					</tbody>
				</table>
			</div>

			<div class="card">
				<h2>Biggest days</h2>
				<table class="stack">
					<tbody>
						<tr
							v-for="d in topDays"
							:key="d.date"
							class="clickable"
							:class="{ active: d.date === selected }"
							@click="selected = d.date"
						>
							<td class="wide">
								<div>{{ longDate(d.date) }}</div>
								<div class="muted small">{{ summary(d) }}</div>
							</td>
							<td class="num">{{ money(d.total) }}</td>
						</tr>
					</tbody>
				</table>
				<p v-if="!topDays.length" class="muted">No spending matches the filters.</p>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { DaySpending } from "~/utils/heatmap"

	const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"]

	const route = useRoute()
	const router = useRouter()
	const txs = useTransactions()
	const { map: categories, sorted } = useCategories()
	const { years, year } = useYear(txs)

	const q = (k: string) => (route.query[k] as string) ?? ""
	const name = ref(q("name"))
	const category = ref(q("category"))
	const tag = ref(q("tag"))
	const variableOnly = ref(q("fixed") === "0")
	const selected = ref<string | null>(null)
	const hover = ref<string | null>(null)
	const tip = ref<{ x: number; y: number } | null>(null)

	// Keep filters in the URL so a view can be bookmarked.
	watch([name, category, tag, variableOnly], () => {
		const query = {
			...route.query,
			fixed: variableOnly.value ? "0" : undefined,
			name: name.value || undefined,
			category: category.value || undefined,
			tag: tag.value || undefined,
		}
		router.replace({ query })
	})
	watch(year, () => (selected.value = null))

	const filtered = computed(
		() => !!(name.value.trim() || category.value || tag.value || variableOnly.value),
	)
	const spendCategories = computed(() => sorted.value.filter((c) => c.kind === "expense"))
	const fixedCount = computed(() => spendCategories.value.filter((c) => c.fixed).length)
	const allTags = computed(() =>
		[...new Set(txs.value.flatMap((t) => [...t.tags, ...t.ruleTags]))].sort(),
	)

	const days = computed(() =>
		dailySpending(txs.value, categories.value, year.value, {
			name: name.value,
			category: category.value,
			tag: tag.value,
			variableOnly: variableOnly.value,
		}),
	)
	const thresholds = computed(() =>
		heatThresholds([...days.value.values()].map((d) => d.total)),
	)
	const level = (date: string) => heatLevel(days.value.get(date)?.total ?? 0, thresholds.value)

	const months = computed(() => calendarMonths(year.value))

	// Days before the first or after the last statement have no data, which is not "spent nothing".
	const range = computed(() => {
		const dates = txs.value
			.map((t) => t.date)
			.filter((d) => d.startsWith(year.value))
			.sort()
		return { from: dates[0] ?? "", to: dates.at(-1) ?? "" }
	})
	const inRange = (date: string) => date >= range.value.from && date <= range.value.to
	const daysInRange = computed(() =>
		range.value.from
			? Math.round((Date.parse(range.value.to) - Date.parse(range.value.from)) / 86400000) + 1
			: 0,
	)

	const dayList = computed(() => [...days.value.values()])
	const total = computed(() => dayList.value.reduce((s, d) => s + d.total, 0))
	const txCount = computed(() => dayList.value.reduce((s, d) => s + d.txs.length, 0))
	const spendDays = computed(() => dayList.value.filter((d) => d.total > 0).length)
	const topDays = computed(() =>
		[...dayList.value]
			.sort((a, b) => b.total - a.total)
			.filter((d) => d.total > 0)
			.slice(0, 10),
	)
	const selectedDay = computed(() =>
		selected.value ? days.value.get(selected.value) : undefined,
	)

	const legend = computed(() => {
		const t = thresholds.value
		return [
			{ label: "€0" },
			...t.map((b, i) => ({
				label: i === t.length - 1 ? `up to ${moneyRound(b)}` : `≤ ${moneyRound(b)}`,
			})),
		]
	})

	const dateFmt = new Intl.DateTimeFormat("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
	})
	const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long" })
	const longDate = (d: string) => dateFmt.format(new Date(`${d}T12:00:00`))
	const monthName = (m: string) => monthFmt.format(new Date(`${m}-01T12:00:00`))
	const catName = (id: string | null) =>
		id ? (categories.value.get(id)?.name ?? id) : "Not categorized"

	function summary(d: DaySpending) {
		const names = [...new Set(d.txs.map((t) => t.counterparty))]
		return names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "")
	}

	const tipAbove = ref(true)
	function showTip(date: string, e: Event) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
		const width = 240
		// Above the square, or below it when close to the top of the window.
		tipAbove.value = r.top > 200
		hover.value = date
		tip.value = {
			x: Math.min(
				Math.max(8, r.left + r.width / 2 - width / 2),
				window.innerWidth - width - 8,
			),
			y: tipAbove.value ? r.top - 8 : r.bottom + 8,
		}
	}
	const hideTip = () => (hover.value = null)
	onMounted(() => window.addEventListener("scroll", hideTip, { passive: true }))
	onBeforeUnmount(() => window.removeEventListener("scroll", hideTip))

	function clearFilters() {
		name.value = ""
		category.value = ""
		tag.value = ""
		variableOnly.value = false
	}
</script>

<style scoped>
	.check {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}
	.grow {
		flex: 1;
		min-width: 180px;
	}
	.small {
		font-size: 0.8rem;
	}

	/* 4 × 3 on wide screens, 3 × 4 on tablets, 2 × 6 on phones. */
	.months {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 24px 28px;
	}
	@media (max-width: 900px) {
		.months {
			grid-template-columns: repeat(3, 1fr);
		}
	}
	@media (max-width: 560px) {
		.months {
			grid-template-columns: repeat(2, 1fr);
			gap: 16px;
		}
	}
	.month h3 {
		font-size: 0.9rem;
		margin: 0 0 6px;
	}
	.week,
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 3px;
	}
	.week span {
		font-size: 0.65rem;
		color: var(--text-2);
		text-align: center;
	}

	.day {
		aspect-ratio: 1;
		width: 100%;
		padding: 0;
		border: 0;
		border-radius: 2px;
		background: var(--heat-0);
		cursor: pointer;
	}
	.day:hover,
	.day:focus-visible {
		outline: 2px solid var(--text);
		outline-offset: 1px;
	}
	.day.selected {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
	.day.out {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--border);
	}
	.l1 {
		background: var(--heat-1);
	}
	.l2 {
		background: var(--heat-2);
	}
	.l3 {
		background: var(--heat-3);
	}
	.l4 {
		background: var(--heat-4);
	}
	.l5 {
		background: var(--heat-5);
	}
	/* The biggest days glow at night (the glow is transparent on paper). */
	.day.l4 {
		box-shadow: 0 0 6px var(--heat-glow);
	}
	.day.l5 {
		box-shadow: 0 0 12px var(--heat-glow);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		margin-top: 20px;
		font-size: 0.85rem;
	}
	.swatch-item {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.swatch {
		display: inline-block;
		width: 14px;
		height: 14px;
		cursor: default;
	}

	.tip {
		position: fixed;
		z-index: 20;
		width: 240px;
		padding: 10px 12px;
		background: var(--surface);
		border: 1px solid var(--grid);
		border-radius: var(--radius);
		box-shadow:
			var(--shadow),
			0 0 18px var(--glow-soft);
		pointer-events: none;
		font-size: 0.85rem;
	}
	.tip.above {
		transform: translateY(-100%);
	}
	.tip-date {
		color: var(--text-2);
	}
	.tip-total {
		font-weight: 650;
		font-size: 1.05rem;
		margin-bottom: 4px;
	}
	.tip-row {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.tip-row span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.two {
		grid-template-columns: 1fr 1fr;
	}
	@media (max-width: 760px) {
		.two {
			grid-template-columns: 1fr;
		}
	}
	.clickable {
		cursor: pointer;
	}
	.clickable:hover,
	.clickable.active {
		background: var(--surface-2);
	}
</style>
