<template>
	<div class="shell">
		<header class="topbar">
			<NuxtLink to="/" class="brand">Year wrap-up</NuxtLink>
			<nav>
				<NuxtLink to="/">Overview</NuxtLink>
				<NuxtLink to="/review"
					>Review <span v-if="untagged" class="badge">{{ untagged }}</span></NuxtLink
				>
				<NuxtLink to="/calendar">Calendar</NuxtLink>
				<NuxtLink to="/transactions">Transactions</NuxtLink>
				<NuxtLink to="/rules">Rules</NuxtLink>
				<NuxtLink to="/import">Import</NuxtLink>
			</nav>
			<div class="theme" role="group" aria-label="Theme">
				<button
					v-for="o in THEMES"
					:key="o.mode"
					:class="{ on: theme.mode.value === o.mode }"
					:aria-pressed="theme.mode.value === o.mode"
					:title="o.title"
					@click="theme.set(o.mode)"
				>
					{{ o.label }}
				</button>
			</div>
		</header>
		<main>
			<NuxtPage />
		</main>
	</div>
</template>

<script setup lang="ts">
	import type { ThemeMode } from "~/composables/useTheme"

	const THEMES: Array<{ mode: ThemeMode; label: string; title: string }> = [
		{ mode: "light", label: "paper", title: "Beige paper, navy ink" },
		{ mode: "dark", label: "night", title: "Deep navy, glowing amber" },
		{ mode: "auto", label: "auto", title: "Follow the system setting" },
	]
	const theme = useTheme()
	const untagged = useLiveQuery(
		() => db.transactions.filter((t) => t.category === null).count(),
		0,
	)
</script>

<style scoped>
	.theme {
		display: flex;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.theme button {
		border: 0;
		border-radius: 0;
		background: transparent;
		color: var(--text-2);
		font-size: 0.75rem;
		padding: 4px 9px;
	}
	.theme button:hover:not(.on) {
		box-shadow: none;
		color: var(--text);
	}
	.theme button.on {
		background: var(--accent);
		color: var(--on-accent);
		box-shadow: 0 0 12px var(--glow);
	}
</style>
