// Local-first: everything runs in the browser and bank data stays in IndexedDB.
export default defineNuxtConfig({
	compatibilityDate: "2026-12-01",
	ssr: false,
	devtools: { enabled: false },
	css: [
		"@fontsource/ibm-plex-mono/400.css",
		"@fontsource/ibm-plex-mono/500.css",
		"@fontsource/ibm-plex-mono/600.css",
		"@fontsource/ibm-plex-mono/700.css",
		"~/assets/main.css",
	],
	app: {
		head: {
			title: "Year wrap-up",
			htmlAttrs: { lang: "en" },
			meta: [{ name: "viewport", content: "width=device-width, initial-scale=1" }],
		},
	},
})
