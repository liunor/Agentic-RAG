<template>
  <article>
    <div class="bar">
      <strong
        >命中 {{ group.leaves.length }} 个叶子
        <template v-if="group.threshold != null">
          / 折叠阈值 {{ group.threshold }}</template
        ></strong
      >
      <el-tag :type="group.folded ? 'success' : 'info'">{{
        group.folded ? group.reason : "保留叶子 · " + group.reason
      }}</el-tag>
    </div>
    <small>父节点 {{ group.parent || "未关联" }}</small>
    <div class="pair">
      <div>
        <h4>折叠前 · 命中原文</h4>
        <details v-for="(leaf, i) in group.leaves" :id="prefix + '-' + leaf.id" :key="leaf.id">
          <summary>
            {{ i + 1 }}　{{ leaf.title }}<small>{{ leaf.source }}</small>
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
      <div>
        <h4>{{ group.folded ? "折叠后 · 父摘要与事实" : "判断结果" }}</h4>
        <template v-if="group.folded">
          <p class="abstract">{{ group.summary || "摘要为空" }}</p>
          <small v-if="!selected.length">没有绑定关键事实</small>
          <button
            v-for="fact in selected"
            :key="fact.content"
            type="button"
            @click="$emit('locate', prefix + '-' + fact.node)"
          >
            {{ fact.content }}
            <small v-if="!group.summary?.includes(fact.content)">摘要未逐字包含 · 已保留原句</small>
          </button>
        </template>
        <p v-else>{{ group.reason }}，本组原文没有被父摘要替换。</p>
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
article {
  margin-top: 16px;
  overflow-wrap: anywhere;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 10px;
}
.pair > div {
  min-width: 0;
  background: var(--el-fill-color-light);
  padding: 14px;
  border-radius: 10px;
}
h4 {
  margin: 0 0 12px;
}
details,
button {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 10px;
  background: var(--el-bg-color);
  border: 0;
  border-radius: 6px;
  margin-top: 8px;
  text-align: left;
  font: inherit;
  color: inherit;
}
summary,
button {
  cursor: pointer;
  line-height: 1.65;
}
button {
  border-left: 3px solid var(--el-color-success);
}
button small {
  color: var(--el-color-warning);
}
small {
  display: block;
  margin-top: 5px;
  color: var(--el-text-color-secondary);
}
.excerpt {
  display: block;
  margin-top: 6px;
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
.pair p.abstract {
  border-left: 3px solid var(--el-color-primary);
  padding: 10px;
  background: var(--el-color-primary-light-9);
}
@media (max-width: 620px) {
  .pair {
    grid-template-columns: 1fr;
  }
}
</style>
