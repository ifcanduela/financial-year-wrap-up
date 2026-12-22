<template>
	<div class="tag-editor" @click.self="input?.focus()">
		<span v-for="tag in ruleTags" :key="`r:${tag}`" class="chip rule" title="Added by a rule">
			{{ tag }}
		</span>
		<span v-for="tag in tags" :key="tag" class="chip">
			{{ tag }}
			<button class="remove" :aria-label="`Remove tag ${tag}`" @click="remove(tag)">✕</button>
		</span>
		<input
			ref="input"
			v-model="draft"
			:list="list"
			class="add"
			placeholder="+ tag"
			aria-label="Add a tag"
			@keydown.enter.prevent="commit"
			@keydown.,.prevent="commit"
			@keydown.backspace="removeLast"
			@blur="commit"
			@change="commit"
		/>
	</div>
</template>

<script setup lang="ts">
	const props = defineProps<{
		/** Tags set by hand; these can be removed. */
		tags: string[]
		/** Tags from rules; shown, but managed on the Rules page. */
		ruleTags?: string[]
		/** id of a <datalist> with suggestions. */
		list?: string
	}>()
	const emit = defineEmits<{ "update:tags": [tags: string[]] }>()

	const input = ref<HTMLInputElement>()
	const draft = ref("")

	function commit() {
		const added = draft.value
			.split(",")
			.map((t) => t.trim().toLowerCase().replace(/^#/, ""))
			.filter((t) => t && !props.tags.includes(t))
		draft.value = ""
		if (added.length) emit("update:tags", [...props.tags, ...new Set(added)])
	}

	function remove(tag: string) {
		emit(
			"update:tags",
			props.tags.filter((t) => t !== tag),
		)
	}

	function removeLast() {
		if (!draft.value && props.tags.length) remove(props.tags.at(-1)!)
	}
</script>

<style scoped>
	.tag-editor {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		padding: 3px;
		border: 1px solid transparent;
		border-radius: var(--radius);
		cursor: text;
	}
	.tag-editor:hover,
	.tag-editor:focus-within {
		border-color: var(--border);
		background: var(--surface);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 1px 4px 1px 7px;
		border: 1px solid var(--border);
		border-radius: 2px;
		background: var(--surface-2);
		font-size: 0.78rem;
		line-height: 1.5;
		white-space: nowrap;
	}
	.chip::before {
		content: "#";
		color: var(--accent);
	}
	.chip.rule {
		padding-right: 7px;
		background: transparent;
		border-style: dashed;
		color: var(--text-2);
	}
	.remove {
		padding: 0 3px;
		border: 0;
		background: transparent;
		color: var(--text-2);
		font-size: 0.7rem;
		line-height: 1;
	}
	.remove:hover:not(:disabled) {
		color: var(--bad-text);
		box-shadow: none;
	}
	.add {
		flex: 1;
		min-width: 64px;
		padding: 2px 4px;
		border: 0;
		background: transparent;
		font-size: 0.8rem;
	}
	.add:focus,
	.add:focus-visible {
		outline: none;
		box-shadow: none;
	}
</style>
