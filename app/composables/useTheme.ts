export type ThemeMode = "auto" | "light" | "dark"

const KEY = "theme"

/** Applies a theme choice to <html>; "auto" follows the operating system. */
export function applyTheme(mode: ThemeMode) {
	const root = document.documentElement
	if (mode === "auto") delete root.dataset.theme
	else root.dataset.theme = mode
}

/** Theme choice shared across the app and remembered in localStorage. */
export function useTheme() {
	const mode = useState<ThemeMode>("theme-mode", () => {
		const saved = localStorage.getItem(KEY)
		return saved === "light" || saved === "dark" ? saved : "auto"
	})
	const system = useState(
		"theme-system-dark",
		() => matchMedia("(prefers-color-scheme: dark)").matches,
	)
	const dark = computed(() => (mode.value === "auto" ? system.value : mode.value === "dark"))

	function set(next: ThemeMode) {
		mode.value = next
		if (next === "auto") localStorage.removeItem(KEY)
		else localStorage.setItem(KEY, next)
		applyTheme(next)
	}

	return { mode, dark, system, set }
}
