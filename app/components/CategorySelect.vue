<template>
	<select :value="modelValue ?? ''" @change="onChange">
		<option value="">{{ placeholder }}</option>
		<optgroup v-for="g in groups" :key="g.kind" :label="g.label">
			<option v-for="c in g.items" :key="c.id" :value="c.id">{{ c.name }}</option>
		</optgroup>
	</select>
</template>

<script setup lang="ts">
	withDefaults(defineProps<{ modelValue: string | null; placeholder?: string }>(), {
		placeholder: "Category…",
	})
	const emit = defineEmits<{ "update:modelValue": [value: string | null] }>()
	const { sorted } = useCategories()

	const groups = computed(() =>
		[
			{ kind: "expense", label: "Spending" },
			{ kind: "income", label: "Income" },
			{ kind: "transfer", label: "Not counted (transfers)" },
		].map((g) => ({ ...g, items: sorted.value.filter((c) => c.kind === g.kind) })),
	)

	function onChange(e: Event) {
		const v = (e.target as HTMLSelectElement).value
		emit("update:modelValue", v || null)
	}
</script>
