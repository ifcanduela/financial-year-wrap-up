// Apply the saved theme before the first render, and keep track of the OS setting.
export default defineNuxtPlugin(() => {
	const { mode, system } = useTheme()
	applyTheme(mode.value)
	const mq = matchMedia("(prefers-color-scheme: dark)")
	mq.addEventListener("change", () => (system.value = mq.matches))
})
