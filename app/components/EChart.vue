<template>
	<div ref="el" class="echart" :style="{ height }" />
</template>

<script setup lang="ts">
	import * as echarts from "echarts/core"
	import { BarChart, LineChart } from "echarts/charts"
	import {
		GridComponent,
		LegendComponent,
		TooltipComponent,
		DatasetComponent,
	} from "echarts/components"
	import { SVGRenderer } from "echarts/renderers"

	echarts.use([
		BarChart,
		LineChart,
		GridComponent,
		LegendComponent,
		TooltipComponent,
		DatasetComponent,
		SVGRenderer,
	])

	const props = withDefaults(
		defineProps<{ option: echarts.EChartsCoreOption; height?: string }>(),
		{ height: "320px" },
	)
	const emit = defineEmits<{ click: [params: unknown] }>()
	const el = ref<HTMLElement>()
	let chart: echarts.ECharts | undefined
	let ro: ResizeObserver | undefined

	onMounted(() => {
		chart = echarts.init(el.value!, undefined, { renderer: "svg" })
		chart.setOption(props.option)
		chart.on("click", (p) => emit("click", p))
		ro = new ResizeObserver(() => chart?.resize())
		ro.observe(el.value!)
	})

	watch(
		() => props.option,
		(o) => chart?.setOption(o, { notMerge: true }),
		{ deep: true },
	)

	onBeforeUnmount(() => {
		ro?.disconnect()
		chart?.dispose()
	})
</script>

<style scoped>
	.echart {
		width: 100%;
	}
</style>
