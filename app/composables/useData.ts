import { liveQuery } from "dexie"
import type { Category, Transaction } from "~/utils/db"

/** Subscribes to a Dexie query and keeps a ref up to date as the database changes. */
export function useLiveQuery<T>(query: () => T | Promise<T>, initial: T) {
	const value = shallowRef<T>(initial)
	const loaded = ref(false)
	const sub = liveQuery(query).subscribe({
		next: (v) => {
			value.value = v
			loaded.value = true
		},
		error: (e) => console.error(e),
	})
	onScopeDispose(() => sub.unsubscribe())
	return Object.assign(value, { loaded })
}

export function useTransactions() {
	return useLiveQuery(
		() => db.transactions.orderBy("date").reverse().toArray(),
		[] as Transaction[],
	)
}

export function useCategories() {
	const list = useLiveQuery(() => db.categories.toArray(), [] as Category[])
	const map = computed(() => new Map(list.value.map((c) => [c.id, c])))
	const sorted = computed(() => {
		const order = { income: 0, expense: 1, transfer: 2 }
		return [...list.value].sort(
			(a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name),
		)
	})
	return { list, map, sorted }
}

/** Selected year, shared across pages and kept in the URL. */
export function useYear(txs: Ref<Transaction[]>) {
	const route = useRoute()
	const router = useRouter()
	const years = computed(() =>
		[...new Set(txs.value.map((t) => t.date.slice(0, 4)))].sort().reverse(),
	)
	const year = computed({
		get: () =>
			(route.query.year as string) || years.value[0] || String(new Date().getFullYear()),
		set: (v) => router.replace({ query: { ...route.query, year: v } }),
	})
	return { years, year }
}
