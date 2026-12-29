<!-- 引文高亮文本：把命中引文的片段用 mark 标出，供原文对照定位 -->
<template>
  <span class="bid-quote-text">
    <template v-for="(segment, index) in segments" :key="index">
      <mark v-if="segment.mark" class="bid-quote-text__mark">{{ segment.text }}</mark>
      <template v-else>{{ segment.text }}</template>
    </template>
  </span>
</template>

<script setup lang="ts">
defineOptions({ name: "BidQuoteText", inheritAttrs: false });

const props = defineProps<{
  /** 节点正文 */
  text: string;
  /** 该节点命中的引文列表 */
  quotes?: string[];
}>();

interface Segment {
  text: string;
  mark: boolean;
}

/** 引文在正文中的所有出现位置标为高亮片段，重叠区间合并。 */
const segments = computed<Segment[]>(() => {
  const text = props.text ?? "";
  const quotes = (props.quotes ?? []).filter((quote) => quote && text.includes(quote));
  if (!quotes.length) return [{ text, mark: false }];
  const spans: Array<[number, number]> = [];
  for (const quote of quotes) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(quote, from);
      if (at < 0) break;
      spans.push([at, at + quote.length]);
      from = at + quote.length;
    }
  }
  if (!spans.length) return [{ text, mark: false }];
  spans.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span] as [number, number]);
  }
  const result: Segment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (cursor < start) result.push({ text: text.slice(cursor, start), mark: false });
    result.push({ text: text.slice(start, end), mark: true });
    cursor = end;
  }
  if (cursor < text.length) result.push({ text: text.slice(cursor), mark: false });
  return result;
});
</script>

<style lang="scss" scoped>
.bid-quote-text__mark {
  padding: 0 2px;
  color: var(--el-color-warning);
  font-weight: 600;
  background: var(--el-color-warning-light-9);
  border-radius: 3px;
}
</style>
