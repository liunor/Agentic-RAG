<!-- 制度检索单条消息：正文、过程状态和引用依据 -->
<template>
  <div class="rs-message" :class="`is-${message.role}`">
    <div v-if="message.role === 'assistant'" class="rs-avatar rs-avatar--assistant">
      <FaSvgIcon icon="ri:file-search-line" />
    </div>

    <div class="rs-message-main">
      <div v-if="message.role === 'user'" class="rs-bubble rs-bubble--user">
        {{ message.content }}
      </div>

      <template v-else>
        <div v-if="isStreaming" class="rs-progress">
          <span class="rs-progress-dot" />
          <span>{{ stageText || "正在处理…" }}</span>
        </div>

        <ElAlert
          v-if="message.status === 'invalidated'"
          class="rs-message-alert"
          type="warning"
          :closable="false"
          show-icon
          :title="message.invalidated_reason || '回答依据已不可用，本条内容已隐藏。'"
        />
        <div v-else-if="message.status === 'failed'" class="rs-state rs-state--error">
          {{ message.content || "回答生成失败，请重试。" }}
        </div>
        <div v-else-if="message.status === 'stopped'" class="rs-state">已停止生成。</div>

        <details v-if="processRows.length" open class="rs-process">
          <summary>检索过程</summary>
          <ol class="rs-process-list">
            <li v-for="(row, index) in processRows" :key="`${row}-${index}`">{{ row }}</li>
            <li v-if="processCounts">{{ processCounts }}</li>
            <li v-if="message.status === 'completed' && !message.degraded">引用校验通过</li>
            <li v-else-if="message.degraded">依据不足，未生成可核验的引用</li>
          </ol>
          <div v-if="process?.retrievalQuery || citationSources.length" class="rs-search-notes">
            <div v-if="process?.retrievalQuery">检索问句 · {{ process.retrievalQuery }}</div>
            <div v-if="citationSources.length">
              引用 {{ message.citations.length }} 条原文，来源为《{{ citationSources.join("》、《") }}》
            </div>
          </div>
        </details>

        <details v-if="thinking" open class="rs-process rs-thinking">
          <summary>{{ isStreaming && !message.content ? "模型思考中…" : "模型思考" }}</summary>
          <div class="rs-search-notes">{{ thinking }}</div>
        </details>

        <div v-if="message.content && !isStreaming" class="rs-answer" @click="handleContentClick">
          <FaMarkdownRenderer :content="renderContent" />
        </div>
        <div v-else-if="message.content" class="rs-answer rs-answer--streaming" @click="handleContentClick">
          <FaMarkdownRenderer :content="renderContent" />
        </div>

        <div v-if="message.degraded" class="rs-degraded">
          <ElTag type="warning" size="small" effect="plain">依据不足</ElTag>
          <span>本条回答未找到足够的制度依据，请补充资料或换一种问法。</span>
        </div>

        <details
          v-if="message.citations.length"
          ref="citationsRef"
          class="rs-citations"
          :open="citationsOpen"
          @toggle="handleToggle"
        >
          <summary class="rs-citations-summary">
            <FaSvgIcon icon="ri:links-line" />
            <span>相关依据（{{ message.citations.length }} 条）</span>
          </summary>

          <div
            v-for="(citation, index) in message.citations"
            :key="`${citation.chunk_id}-${index}`"
            class="rs-citation"
            :class="{ 'is-selected': selectedCitation === index + 1 }"
            :data-source-index="index + 1"
            tabindex="-1"
          >
            <div class="rs-citation-head">
              <span class="rs-citation-index">[{{ index + 1 }}]</span>
              <span class="rs-citation-file" :title="fileName(citation.source_file)">
                {{ fileName(citation.source_file) }}
              </span>
              <span v-if="citation.page" class="rs-citation-page">第 {{ citation.page }} 页</span>
            </div>
            <div v-if="citation.section" class="rs-citation-section">{{ citation.section }}</div>
            <details v-if="citation.quote.length > 240" class="rs-citation-details">
              <summary>展开或收起完整片段</summary>
              <blockquote class="rs-citation-quote">
                <KnowledgeText :content="citation.quote" />
              </blockquote>
            </details>
            <blockquote class="rs-citation-quote rs-citation-preview">
              <KnowledgeText
                :content="citation.quote.length > 240 ? citation.quote.slice(0, 240) + '…' : citation.quote"
              />
            </blockquote>
          </div>
        </details>
      </template>
    </div>

    <div v-if="message.role === 'user'" class="rs-avatar rs-avatar--user">
      <FaSvgIcon icon="ri:user-3-line" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import FaMarkdownRenderer from "@/components/display/fa-markdown-renderer/index.vue";
import KnowledgeText from "@/views/module_knowledge/components/KnowledgeText.vue";
import FaSvgIcon from "@/components/base/fa-svg-icon/index.vue";
import type { RegulationMessage } from "@/api/module_knowledge/regulation_search";

defineOptions({ name: "RegulationMessageItem", inheritAttrs: false });

const props = defineProps<{
  message: RegulationMessage;
  stageText?: string;
  process?: { stages: string[]; evidenceCount?: number; candidateCount?: number; retrievalQuery?: string };
  thinking?: string;
}>();

const STAGE_LABELS: Record<string, string> = {
  understanding: "理解问题",
  retrieving: "检索制度",
  composing: "整理回答",
  verifying: "核对依据",
};

const processRows = computed(() =>
  (props.process?.stages.length
    ? props.process.stages
    : props.message.status === "completed" && props.message.citations.length
      ? Object.keys(STAGE_LABELS)
      : [])
    .filter((stage, index, all) => index === 0 || all[index - 1] !== stage)
    .map((stage) => STAGE_LABELS[stage] ?? stage)
);

const processCounts = computed(() => {
  const { candidateCount, evidenceCount } = props.process ?? {};
  const counts: string[] = [];
  if (candidateCount !== undefined) counts.push(`检索命中 ${candidateCount} 条`);
  if (evidenceCount !== undefined) counts.push(`核对选用 ${evidenceCount} 条依据`);
  return counts.join("，");
});

const citationSources = computed(() =>
  [...new Set(props.message.citations.filter((citation) => citation.source_file).map((citation) => fileName(citation.source_file)))]
);

const citationsOpen = ref(false);
const citationsRef = ref<HTMLDetailsElement>();
const selectedCitation = ref<number>();

const isStreaming = computed(() => props.message.status === "streaming");

/** 把答案里的 [1] 变成可点击锚点；详情仍由 FaMarkdownRenderer 做 XSS 消毒。 */
const renderContent = computed(() => {
  if (props.message.role !== "assistant" || !props.message.content) return props.message.content;
  return props.message.content.replace(
    /\[(\d+)\]/g,
    (marker, number: string) => {
      const index = Number(number);
      if (!Number.isSafeInteger(index) || index < 1 || index > props.message.citations.length) {
        return marker;
      }
      return `<a href="#" class="rs-citation-anchor" data-cite="${index}" aria-label="查看依据 ${index}">${marker}</a>`;
    }
  );
});

function handleContentClick(event: MouseEvent): void {
  const anchor = (event.target as HTMLElement).closest("[data-cite]");
  if (!anchor) return;
  event.preventDefault();
  const index = Number(anchor.getAttribute("data-cite"));
  if (!Number.isSafeInteger(index) || index < 1 || index > props.message.citations.length) return;
  selectedCitation.value = index;
  citationsOpen.value = true;
  nextTick(() => {
    const source = citationsRef.value?.querySelector<HTMLElement>(`[data-source-index="${index}"]`);
    source?.focus({ preventScroll: true });
    source?.scrollIntoView?.({ block: "nearest" });
  });
}

function handleToggle(event: Event): void {
  citationsOpen.value = (event.target as HTMLDetailsElement).open;
}

function fileName(url?: string | null): string {
  if (!url) return "未知来源";
  try {
    const pathname = new URL(url).pathname;
    return decodeURIComponent(pathname.split("/").filter(Boolean).pop() || "") || "未知来源";
  } catch {
    return url.split("/").filter(Boolean).pop() || url;
  }
}

</script>

<style lang="scss" scoped>
.rs-message {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 18px;

  &:last-child {
    margin-bottom: 0;
  }

  &.is-user {
    justify-content: flex-end;
  }
}

.rs-avatar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin-top: 2px;
  border-radius: 10px;

  &--assistant {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }

  &--user {
    color: var(--el-text-color-primary);
    background: var(--el-color-primary-light-9);
  }
}

.rs-message-main {
  max-width: min(820px, 86%);
  min-width: 0;
}

.rs-bubble {
  padding: 10px 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  border-radius: 12px;

  &--user {
    color: var(--el-color-white);
    background: var(--el-color-primary);
    border-top-right-radius: 4px;
  }
}

.rs-progress {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  padding: 6px 12px;
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 999px;
}

.rs-progress-dot {
  width: 7px;
  height: 7px;
  background: var(--el-color-primary);
  border-radius: 50%;
  animation: rs-pulse 1.2s ease-in-out infinite;
}

@keyframes rs-pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1); }
}

.rs-answer {
  padding-block: 4px;
  overflow-wrap: anywhere;
}

.rs-answer :deep(.rs-citation-anchor) {
  color: var(--el-color-primary);
  text-decoration: none;
  font-weight: 600;
}

.rs-message-alert {
  margin-bottom: 8px;
}

.rs-state {
  padding: 10px 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 8px;

  &--error {
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
  }
}

.rs-degraded {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  margin-top: 8px;
  font-size: 13px;
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border-radius: 8px;
}

.rs-process {
  margin-bottom: 4px;
  font-size: 13px;

  summary {
    padding: 5px 0;
    color: var(--el-text-color-secondary);
    cursor: pointer;
    user-select: none;
  }
}

.rs-thinking .rs-search-notes {
  white-space: pre-wrap;
}

.rs-search-notes {
  display: grid;
  gap: 4px;
  padding: 6px 0 6px 12px;
  margin: 0 0 8px 2px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
  border-inline-start: 2px solid var(--el-border-color);
}

.rs-process-list {
  padding: 2px 0 8px 20px;
  margin: 0;
  color: var(--el-text-color-regular);
  list-style: decimal;

  li + li {
    margin-top: 4px;
  }
}

.rs-citations {
  margin-top: 8px;
  font-size: 13px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-extra-light);

  summary {
    padding: 9px 12px;
    color: var(--el-color-primary);
    cursor: pointer;
    user-select: none;
  }
}

.rs-citations-summary {
  display: flex;
  gap: 6px;
  align-items: center;

  &::after {
    width: 6px;
    height: 6px;
    margin-inline-start: auto;
    content: "";
    border-right: 1px solid currentColor;
    border-bottom: 1px solid currentColor;
    transform: rotate(45deg);
  }
}

.rs-citations[open] .rs-citations-summary::after {
  transform: rotate(225deg);
}

.rs-citation {
  padding: 10px 12px 12px;
  border-top: 1px solid var(--el-border-color-lighter);

  &.is-selected {
    background: var(--el-color-primary-light-9);
    box-shadow: inset 2px 0 var(--el-color-primary);
  }
}

.rs-citation-head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  min-width: 0;
}

.rs-citation-index {
  font-weight: 600;
  color: var(--el-color-primary);
}

.rs-citation-file {
  overflow: hidden;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rs-citation-page {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
}

.rs-citation-section {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.rs-citation-details > summary {
  width: fit-content;
  margin-top: 4px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.rs-citation-details[open] + .rs-citation-preview {
  display: none;
}

.rs-citation-quote {
  padding: 8px 10px;
  margin: 8px 0 0;
  line-height: 1.7;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--el-color-primary-light-5);
  border-radius: 0 6px 6px 0;
}

</style>
