<!-- 素材章节挑选对话框：跨素材检索「已核对」章节，多选挂载（≤20 章） -->
<template>
  <FaDialog
    v-model="visible"
    :title="t('common.bid.writing.pickerTitle')"
    size="xl"
    :close-on-click-modal="false"
    @close="handleClose"
  >
    <FaSearchBar
      v-model="searchForm"
      :items="searchItems"
      :is-expand="false"
      :show-expand="false"
      :show-reset="true"
      :show-search="true"
      :disabled-search="false"
      @search="handleSearch"
      @reset="handleReset"
    />

    <div v-loading="loading" class="bid-picker">
      <FaEmptyState
        v-if="!chapters.length && !loading"
        icon="ri:archive-line"
        :title="t('common.bid.writing.pickerEmpty')"
        :description="t('common.bid.writing.pickerEmptyDesc')"
        compact
      />

      <ul v-else class="bid-picker__list">
        <li v-for="chapter in chapters" :key="chapter.id" class="bid-picker__item">
          <ElCheckbox
            :model-value="isSelected(chapter.id)"
            :disabled="!isSelected(chapter.id) && selectedMap.size >= CHAPTER_LIMIT"
            :aria-label="chapter.title"
            @change="(value: unknown) => toggleChapter(chapter, value === true)"
          />
          <div class="bid-picker__main">
            <div class="bid-picker__title" :title="chapter.title">{{ chapter.title }}</div>
            <div class="bid-picker__meta">
              <span :title="t('common.bid.writing.pickerColumnMaterial')">
                {{ chapter.material_title }}
              </span>
              <span :title="t('common.bid.writing.pickerColumnCharCount')">
                {{ t("common.bid.material.charCount", { count: chapter.char_count }) }}
              </span>
            </div>
          </div>
        </li>
      </ul>

      <ElPagination
        v-if="chapters.length"
        class="bid-picker__pagination"
        layout="total, prev, pager, next"
        :total="pagination.total"
        :page-size="pagination.size"
        :current-page="pagination.current"
        @current-change="handleCurrentChange"
      />
    </div>

    <template #footer>
      <div class="bid-picker__footer">
        <span class="bid-picker__counter">
          {{ t("common.bid.writing.pickerSelected", { count: selectedMap.size, limit: CHAPTER_LIMIT }) }}
        </span>
        <div class="flex gap-2">
          <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
          <ElButton type="primary" :disabled="!selectedMap.size" @click="confirm">
            {{ t("common.bid.writing.pickerConfirm") }}
          </ElButton>
        </div>
      </div>
    </template>
  </FaDialog>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import BidMaterialAPI from "@/api/module_bid/material";
import type { BidMaterialChapterPageItem } from "@/api/module_bid/types";
import { useTable } from "@/hooks/core/useTable";
import type { ColumnOption } from "@/types/component";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import FaSearchBar from "@/components/forms/fa-search-bar/index.vue";

defineOptions({ name: "BidWritingChapterPickerDialog", inheritAttrs: false });

const { t } = useI18n();

/** 单次生成最多挂载 20 章（与后端 `chapter_ids` 的 max_length 一致）。 */
const CHAPTER_LIMIT = 20;

const props = defineProps<{ modelValue: boolean }>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 确认挂载：回传选中的章节行 */
  confirm: [chapters: BidMaterialChapterPageItem[]];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

type ChapterSearchForm = {
  keyword?: string;
  tag?: string;
};

const searchForm = ref<ChapterSearchForm>({ keyword: undefined, tag: undefined });

/** 已选章节：按 id 存行对象，翻页后仍能回显标题与来源。 */
const selectedMap = ref(new Map<number, BidMaterialChapterPageItem>());

const searchItems = computed<SearchFormItem[]>(() => [
  {
    label: t("common.bid.writing.pickerKeyword"),
    key: "keyword",
    type: "input",
    placeholder: t("common.bid.writing.pickerKeywordPlaceholder"),
    clearable: true,
    span: 12,
  },
  {
    label: t("common.bid.writing.pickerTag"),
    key: "tag",
    type: "input",
    placeholder: t("common.bid.writing.pickerTagPlaceholder"),
    clearable: true,
    span: 12,
  },
]);

const {
  data: chapters,
  loading,
  pagination,
  getData,
  replaceSearchParams,
  resetSearchParams,
  handleCurrentChange,
} = useTable({
  core: {
    apiFn: BidMaterialAPI.chaptersPage,
    apiParams: {
      page_no: 1,
      page_size: 20,
      // 只挑人工核对通过的章节
      status: "available",
    },
    columnsFactory: (): ColumnOption<BidMaterialChapterPageItem>[] => [],
  },
});

function isSelected(id: number) {
  return selectedMap.value.has(id);
}

function toggleChapter(chapter: BidMaterialChapterPageItem, checked: boolean) {
  const next = new Map(selectedMap.value);
  if (checked) {
    if (next.size >= CHAPTER_LIMIT) return;
    next.set(chapter.id, chapter);
  } else {
    next.delete(chapter.id);
  }
  selectedMap.value = next;
}

async function handleSearch(params: ChapterSearchForm) {
  replaceSearchParams({
    keyword: params.keyword || undefined,
    tag: params.tag || undefined,
    status: "available",
  });
  await getData();
}

async function handleReset() {
  searchForm.value = { keyword: undefined, tag: undefined };
  await resetSearchParams();
}

function confirm() {
  emit("confirm", [...selectedMap.value.values()]);
  visible.value = false;
}

function handleClose() {
  emit("update:modelValue", false);
}

// 打开时重新拉取：可用章节集合会随素材库的人工核对结论变化
watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    void getData();
  }
);
</script>

<style lang="scss" scoped>
.bid-picker {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-3, 12px);
  min-height: 240px;
  max-height: 52vh;
  margin-top: var(--fa-space-3, 12px);
  overflow-y: auto;
}

.bid-picker__list {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  margin: 0;
  padding: 0;
  list-style: none;
}

.bid-picker__item {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: flex-start;
  padding: var(--fa-space-2, 8px);
  border: 1px solid var(--fa-border, #e6e8ec);
  border-radius: var(--fa-radius-md, 12px);
}

.bid-picker__main {
  flex: 1;
  min-width: 0;
}

.bid-picker__title {
  font-size: 14px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bid-picker__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  margin-top: 4px;
  font-size: 12px;
  color: var(--fa-text-3);
}

.bid-picker__pagination {
  justify-content: flex-end;
}

.bid-picker__footer {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fa-space-2, 8px);
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.bid-picker__counter {
  font-size: 13px;
  color: var(--fa-text-2);
  font-variant-numeric: tabular-nums;
}
</style>
