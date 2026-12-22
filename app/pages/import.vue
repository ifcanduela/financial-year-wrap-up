<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Import statements</h1>
				<p class="muted">
					CAMT.053 XML files from ABN AMRO. Files are read in this browser and never uploaded.
					Importing the same file twice is safe.
				</p>
			</div>
		</div>

		<label
			class="drop card"
			:class="{ over }"
			@dragover.prevent="over = true"
			@dragleave="over = false"
			@drop.prevent="onDrop"
		>
			<input
				type="file"
				accept=".xml,application/xml,text/xml"
				multiple
				hidden
				@change="onPick"
			/>
			<strong>{{ busy ? "Importing…" : "Drop XML files here" }}</strong>
			<span class="muted"
				>or click to choose them (select a whole folder's worth at once)</span
			>
		</label>

		<div v-if="result" class="card">
			<h2>Import finished</h2>
			<p>
				Read {{ result.files }} file{{ result.files === 1 ? "" : "s" }}:
				<strong>{{ result.added }}</strong> new transactions, {{ result.skipped }} already
				imported.
				<template v-if="result.updated">
					{{ result.updated }} of those were updated with corrected details; their categories
					and tags were kept.
				</template>
			</p>
			<p v-if="result.accounts.length" class="muted">
				Accounts: {{ result.accounts.join(", ") }}
			</p>
			<div v-if="result.failed.length">
				<p>These files could not be read:</p>
				<ul>
					<li v-for="f in result.failed" :key="f.name">{{ f.name }}: {{ f.error }}</li>
				</ul>
			</div>
			<div class="row">
				<NuxtLink to="/review" class="button">Review uncategorized</NuxtLink>
				<NuxtLink to="/" class="button">Overview</NuxtLink>
			</div>
		</div>

		<div class="card">
			<h2>Stored data</h2>
			<p class="muted">
				{{ count }} transactions across {{ accounts.length }} account{{
					accounts.length === 1 ? "" : "s"
				}}. Money moving between these accounts is filed under "Own accounts" and left out of
				totals.
			</p>
			<ul v-if="accounts.length">
				<li v-for="a in accounts" :key="a.iban">{{ a.iban }}</li>
			</ul>
			<button class="danger" :disabled="!count" @click="wipe">Delete all transactions</button>
			<p class="muted small">
				Rules and categories are kept; export them from the Rules page to back them up.
			</p>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { Account } from "~/utils/db"
	import type { ImportResult } from "~/utils/importer"

	const busy = ref(false)
	const over = ref(false)
	const result = ref<ImportResult>()
	const count = useLiveQuery(() => db.transactions.count(), 0)
	const accounts = useLiveQuery(() => db.accounts.toArray(), [] as Account[])

	async function run(files: File[]) {
		if (!files.length || busy.value) return
		busy.value = true
		try {
			result.value = await importFiles(files)
		} finally {
			busy.value = false
		}
	}

	function onDrop(e: DragEvent) {
		over.value = false
		run(
			[...(e.dataTransfer?.files ?? [])].filter((f) => f.name.toLowerCase().endsWith(".xml")),
		)
	}

	function onPick(e: Event) {
		const input = e.target as HTMLInputElement
		run([...(input.files ?? [])])
		input.value = ""
	}

	async function wipe() {
		if (
			!confirm(
				"Delete all imported transactions and balances? Manual categories are lost too.",
			)
		)
			return
		await db.transaction("rw", db.transactions, db.balances, db.accounts, async () => {
			await db.transactions.clear()
			await db.balances.clear()
			await db.accounts.clear()
		})
		result.value = undefined
	}
</script>

<style scoped>
	.drop {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		padding: 40px 16px;
		border: 2px dashed var(--border);
		cursor: pointer;
		text-align: center;
	}
	.drop.over {
		border-color: var(--accent);
		background: var(--surface-2);
	}
	.small {
		font-size: 0.85rem;
		margin-top: 8px;
	}
</style>
