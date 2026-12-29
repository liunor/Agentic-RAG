<template>
  <FaMarkdownRenderer class="knowledge-text" :content="renderContent" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import FaMarkdownRenderer from "@/components/display/fa-markdown-renderer/index.vue";
import { normalizeKnowledgeTables } from "./knowledgeTableText";

const props = defineProps<{ content: string }>();
const renderContent = computed(() => normalizeKnowledgeTables(props.content));
</script>

<style scoped>
.knowledge-text {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  white-space: normal;
}

.knowledge-text :deep(th),
.knowledge-text :deep(td) {
  min-width: 3.5rem;
  white-space: normal;
  overflow-wrap: anywhere;
  vertical-align: top;
}
</style>
