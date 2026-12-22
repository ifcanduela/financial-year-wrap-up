<template>
	<div>
		<div class="page-head">
			<div>
				<h1>Import statements</h1>
				<p class="muted">
					CAMT.053 XML files from ABN AMRO, and optionally a PayPal activity export (CSV) to
					see which merchant is behind each PayPal debit. Files are read in this browser and
					never uploaded. Importing the same file twice is safe.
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
				accept=".xml,.csv,application/xml,text/xml,text/csv"
				multiple
				hidden
				@change="onPick"
			/>
			<strong>{{ busy ? "Importing…" : "Drop XML or PayPal CSV files here" }}</strong>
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

		<div v-if="paypal" class="card">
			<h2>PayPal import finished</h2>
			<p>
				{{ paypal.payments }} PayPal payments read, {{ paypal.bankFunded }} of them paid from a
				bank account. <strong>{{ paypal.matched }}</strong> are linked to a bank debit: they
				now show the merchant, and rules on the counterparty (e.g. "GitHub") match them.
			</p>
			<p v-if="!count" class="muted">
				No bank statements imported yet: import them too and the payments are linked then.
			</p>
			<div v-if="paypal.failed.length">
				<p>These files could not be read:</p>
				<ul>
					<li v-for="f in paypal.failed" :key="f.name">{{ f.name }}: {{ f.error }}</li>
				</ul>
			</div>
			<details v-if="count && paypal.unmatched.length">
				<summary>{{ paypal.unmatched.length }} PayPal payments without a bank debit</summary>
				<p class="muted small">
					No PayPal debit for the same euro amount within a week. The statements for those days
					may not be imported yet.
				</p>
				<table class="stack">
					<tbody>
						<tr v-for="p in paypal.unmatched" :key="p.id">
							<td class="muted">{{ p.date }}</td>
							<td class="wide">{{ p.name || p.type }}</td>
							<td class="num">{{ money(-(p.bankAmount ?? 0)) }}</td>
						</tr>
					</tbody>
				</table>
			</details>
			<details v-if="paypal.unexplained.length">
				<summary>
					{{ paypal.unexplained.length }} PayPal debits on the bank statements without a PayPal
					payment
				</summary>
				<p class="muted small">
					Usually from a period the export does not cover, or from another PayPal account.
				</p>
				<table class="stack">
					<tbody>
						<tr v-for="t in paypal.unexplained" :key="t.id">
							<td class="muted">{{ t.date }}</td>
							<td class="wide">{{ t.counterparty }}</td>
							<td class="num">{{ money(t.amount) }}</td>
						</tr>
					</tbody>
				</table>
			</details>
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
			<p v-if="paypalCount" class="muted">
				{{ paypalCount }} PayPal payments stored, {{ linkedCount }} linked to bank debits.
			</p>
			<button class="danger" :disabled="!count" @click="wipe">Delete all transactions</button>
			<p class="muted small">
				Rules and categories are kept; export them from the Rules page to back them up.
			</p>
		</div>
	</div>
</template>

<script setup lang="ts">
	import type { Account } from "~/utils/db"
	import type { ImportResult, PaypalImportResult } from "~/utils/importer"

	const busy = ref(false)
	const over = ref(false)
	const result = ref<ImportResult>()
	const paypal = ref<PaypalImportResult>()
	const paypalCount = useLiveQuery(() => db.paypal.count(), 0)
	const linkedCount = useLiveQuery(() => db.transactions.filter((t) => !!t.paypal).count(), 0)
	const count = useLiveQuery(() => db.transactions.count(), 0)
	const accounts = useLiveQuery(() => db.accounts.toArray(), [] as Account[])

	async function run(files: File[]) {
		if (!files.length || busy.value) return
		busy.value = true
		const isCsv = (f: File) => f.name.toLowerCase().endsWith(".csv")
		const xml = files.filter((f) => !isCsv(f))
		const csv = files.filter(isCsv)
		try {
			// Bank first, so the PayPal summary reflects the statements just added.
			if (xml.length) result.value = await importFiles(xml)
			if (csv.length) paypal.value = await importPaypalFiles(csv)
		} finally {
			busy.value = false
		}
	}

	function onDrop(e: DragEvent) {
		over.value = false
		run([...(e.dataTransfer?.files ?? [])].filter((f) => /\.(xml|csv)$/i.test(f.name)))
	}

	function onPick(e: Event) {
		const input = e.target as HTMLInputElement
		run([...(input.files ?? [])])
		input.value = ""
	}

	async function wipe() {
		if (
			!confirm(
				"Delete all imported transactions, balances and PayPal payments? Manual categories are lost too.",
			)
		)
			return
		await db.transaction(
			"rw",
			db.transactions,
			db.balances,
			db.accounts,
			db.paypal,
			async () => {
				await db.transactions.clear()
				await db.paypal.clear()
				await db.balances.clear()
				await db.accounts.clear()
			},
		)
		result.value = undefined
		paypal.value = undefined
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
