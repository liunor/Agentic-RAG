<!-- 折叠前后对照：左侧命中叶子原文，右侧父摘要与保留事实。 -->
<template>
  <article class="fold">
    <div class="fold-header">
      <div class="flex flex-wrap items-center gap-2">
        <ElTag type="primary" effect="plain">命中 {{ group.leaves.length }} 个叶子</ElTag>
        <ElTag v-if="group.threshold != null" size="small" effect="plain"
          >折叠阈值 {{ group.threshold }}</ElTag
        >
        <ElTag :type="group.folded ? 'success' : 'info'" size="small" effect="plain">{{
          group.folded ? group.reason : "保留叶子 · " + group.reason
        }}</ElTag>
      </div>
      <span class="text-sm text-g-500">父节点 {{ group.parent || "未关联" }}</span>
    </div>
    <div class="pair">
      <div class="fold-panel">
        <div class="fold-panel__title">折叠前 · 命中原文</div>
        <details v-for="(leaf, i) in group.leaves" :id="prefix + '-' + leaf.id" :key="leaf.id">
          <summary>
            <span class="fold-leaf__title">{{ i + 1 }}. {{ leaf.title }}</span>
            <ElTag size="small" effect="plain" class="ml-2">{{ leaf.source }}</ElTag>
            <span class="excerpt"
              >{{ leaf.text.slice(0, 80) }}{{ leaf.text.length > 80 ? "…" : "" }}</span
            >
          </summary>
          <div class="original">
            <template v-for="(part, j) in highlight(leaf)" :key="j"
              ><mark v-if="part.hit">{{ part.text }}</mark
              ><template v-else>{{ part.text }}</template></template
            >
          </div>
        </details>
      </div>
      <div class="fold-panel">
        <div class="fold-panel__title">
          {{ group.folded ? "折叠后 · 父摘要与事实" : "判断结果" }}
        </div>
        <template v-if="group.folded">
          <div class="abstract">{{ group.summary || "摘要为空" }}</div>
          <div v-if="!selected.length" class="text-sm text-g-500">没有绑定关键事实</div>
          <button
            v-for="fact in selected"
            :key="fact.content"
            type="button"
            class="fact"
            @click="$emit('locate', prefix + '-' + fact.node)"
          >
            <span>{{ fact.content }}</span>
            <small v-if="!group.summary?.includes(fact.content)"
              >摘要未逐字包含 · 已保留原句</small
            >
          </button>
        </template>
        <ElAlert
          v-else
          type="info"
          :closable="false"
          :title="group.reason + '，本组原文没有被父摘要替换。'"
        />
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { FoldGroup, Leaf } from "../patent";
const props = defineProps<{ group: FoldGroup; prefix: string }>();
defineEmits<{ locate: [id: string] }>();
const selected = computed(() => props.group.candidates.filter((f) => f.selected));
function highlight(leaf: Leaf) {
  const ranges = selected.value
    .filter((f) => f.node === leaf.id && f.content)
    .map((f) => ({ start: leaf.text.indexOf(f.content), length: f.content.length }))
    .sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  for (const { start, length } of ranges) {
    if (start < cursor) continue;
    parts.push(
      { text: leaf.text.slice(cursor, start), hit: false },
      { text: leaf.text.slice(start, start + length), hit: true }
    );
    cursor = start + length;
  }
  parts.push({ text: leaf.text.slice(cursor), hit: false });
  return parts;
}
</script>
<style scoped>
.fold {
  margin-top: 12px;
  overflow-wrap: anywhere;
}
.fold-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}
.fold-panel {
  min-width: 0;
  padding: 14px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}
.fold-panel__title {
  margin-bottom: 10px;
  font-size: 14px;
  font-weight: 600;
}
details,
button.fact {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  margin-top: 8px;
  text-align: left;
  font: inherit;
  color: inherit;
}
summary,
button.fact {
  cursor: pointer;
  line-height: 1.65;
}
summary {
  list-style: none;
}
summary::-webkit-details-marker {
  display: none;
}
.fold-leaf__title {
  font-weight: 500;
}
button.fact {
  border-left: 3px solid var(--el-color-success);
}
button.fact small {
  display: block;
  margin-top: 5px;
  color: var(--el-color-warning);
  font-size: 12px;
}
.excerpt {
  display: block;
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
details[open] .excerpt {
  display: none;
}
.original {
  white-space: pre-wrap;
  line-height: 1.8;
  margin-top: 10px;
}
mark {
  background: var(--el-color-success-light-8);
  color: var(--el-text-color-primary);
}
.abstract {
  border-left: 3px solid var(--el-color-primary);
  padding: 10px;
  margin: 0;
  background: var(--el-color-primary-light-9);
  border-radius: 0 8px 8px 0;
}
@media (width <= 720px) {
  .pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
