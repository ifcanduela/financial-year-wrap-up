const VARS = {
	text: "--text",
	text2: "--text-2",
	grid: "--grid",
	axis: "--axis",
	surface: "--surface",
	income: "--income",
	spending: "--spending",
	pos: "--pos",
	neg: "--neg",
	accent: "--accent",
} as const

export type ChartTheme = Record<keyof typeof VARS, string> & { font: string; dark: boolean }

/**
 * Chart colors from the CSS variables. They are written with light-dark(), which only
 * resolves on a real property, so each one is read back through a hidden probe's color.
 */
export function useChartTheme() {
	const { dark } = useTheme()

	const read = (): ChartTheme => {
		const probe = document.createElement("span")
		probe.style.display = "none"
		document.body.appendChild(probe)
		const out = {} as Record<keyof typeof VARS, string>
		for (const [key, name] of Object.entries(VARS)) {
			probe.style.color = `var(${name})`
			out[key as keyof typeof VARS] = getComputedStyle(probe).color
		}
		probe.remove()
		return { ...out, font: getComputedStyle(document.body).fontFamily, dark: dark.value }
	}

	const theme = shallowRef(read())
	// Wait a frame so the new color-scheme has been applied before reading.
	watch(dark, () => requestAnimationFrame(() => (theme.value = read())))
	return theme
}
