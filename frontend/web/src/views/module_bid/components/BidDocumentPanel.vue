<!-- One complete tender document for the current project -->
<template>
  <div
    v-loading="deletingDocumentId !== null"
    :element-loading-text="t('common.bid.deletingDocument')"
    class="bid-document-toolbar"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="text-[15px] font-semibold">招标文件</h3>
        <p class="fa-hint pt-1">上传完整文件；一次只分析当前文件。</p>
      </div>
      <ElButton
        v-hasPerm="['module_bid:tender:create']"
        type="primary"
        size="small"
        @click="uploadVisible = true"
      >
        <ElIcon class="mr-1"><FaSvgIcon icon="ri:upload-cloud-2-line" /></ElIcon>
        {{ t("common.bid.uploadDocument") }}
      </ElButton>
      <ElButton
        text
        :loading="loading"
        :disabled="loading"
        :aria-label="t('common.refresh')"
        @click="loadDocuments"
      >
        <ElIcon><FaSvgIcon icon="ri:refresh-line" /></ElIcon>
        {{ t("common.refresh") }}
      </ElButton>
    </div>

    <section v-if="currentMain" class="bid-main-document">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 break-words text-[14px] font-medium">{{ currentMain.filename }}</span>
            <FaStatusTag
              :label="t(TENDER_PARSE_STATUS_LABEL[currentMain.parse_status])"
              :type="TENDER_PARSE_STATUS_TAG[currentMain.parse_status]"
              size="small"
            />
          </div>
          <div class="fa-hint mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{{ currentMain.file_format.toUpperCase() }}</span>
            <span>{{ formatSize(currentMain.file_size) }}</span>
            <span v-if="currentMain.parsed_at">
              {{ t("common.bid.parsedAt") }}: {{ currentMain.parsed_at }}
            </span>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <BidActionButton
            v-if="currentMain.parse_status === 'failed'"
            icon="ri:error-warning-line"
            :label="t('common.bid.parseFailedReason')"
            icon-class="text-error"
            @click="showParseError(currentMain)"
          />
          <BidActionButton
            v-hasPerm="['module_bid:tender:delete']"
            icon="ri:delete-bin-5-line"
            :label="t('common.delete')"
            icon-class="text-error"
            :disabled="deletingDocumentId !== null"
            @click="removeDocument(currentMain)"
          />
        </div>
      </div>

    </section>

    <div v-else-if="loading" class="fa-hint py-8 text-center" role="status">
      {{ t("common.loading") }}
    </div>
    <FaEmptyState
      v-else
      icon="ri:file-add-line"
      :title="t('common.bid.noMainDocument')"
      :description="t('common.bid.noMainDocumentDesc')"
      compact
    />

      <BidDocumentUploadDialog
        v-model="uploadVisible"
        :project-id="projectId"
        @uploaded="handleUploaded"
    />

  </div>
</template>

<script setup lang="ts">
import BidTenderAPI from "@/api/module_bid/tender";
import type { BidTenderDocumentOut } from "@/api/module_bid/types";
import { TENDER_PARSE_STATUS_LABEL, TENDER_PARSE_STATUS_TAG } from "../labels";

defineOptions({ name: "BidDocumentPanel", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  projectId: number;
}>();

const emit = defineEmits<{
      changed: [];
  uploaded: [documentId: number];
}>();

const documents = ref<(BidTenderDocumentOut & { id: number })[]>([]);
const loading = ref(false);
const uploadVisible = ref(false);
const deletingDocumentId = ref<number | null>(null);
let documentsRequest = 0;

const currentMain = computed(() => documents.value[0] ?? null);

async function loadDocuments() {
  const requestId = ++documentsRequest;
  if (!props.projectId) {
    documents.value = [];
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const loaded: (BidTenderDocumentOut & { id: number })[] = [];
    let pageNo = 1;
    let hasNext = true;
    while (hasNext) {
      const res = await BidTenderAPI.page({
        page_no: pageNo,
        page_size: 100,
        project_id: props.projectId,
      });
      const page = res.data.data;
      loaded.push(
          ...(page?.items ?? []).filter((item): item is BidTenderDocumentOut & { id: number } => item.id != null)
      );
      hasNext = page?.has_next ?? false;
      pageNo += 1;
    }
    if (requestId === documentsRequest) documents.value = loaded;
  } catch (error) {
    if (requestId === documentsRequest) {
      ElMessage.error(error instanceof Error ? error.message : t("common.requestFailed"));
    }
  } finally {
    if (requestId === documentsRequest) loading.value = false;
  }
}

watch(
  () => props.projectId,
  () => {
    documents.value = [];
    void loadDocuments();
  }
);
onMounted(() => void loadDocuments());
// KeepAlive：页面重新激活时刷新文件列表与解析状态，避免回到页面仍显示「待解析」。
onActivated(() => void loadDocuments());

function showParseError(row: BidTenderDocumentOut) {
  ElMessage.warning(row.parse_error || t("common.bid.parseFailedReason"));
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function removeDocument(row: BidTenderDocumentOut) {
  if (row.id == null || deletingDocumentId.value != null) return;
  try {
    await ElMessageBox.confirm(
      t("common.bid.deleteDocumentConfirm", { name: row.filename }),
      t("common.bid.deleteDocumentTitle"),
      {
        type: "warning",
        confirmButtonText: t("common.confirm"),
        cancelButtonText: t("common.cancel"),
      }
    );
  } catch {
    return;
  }
  deletingDocumentId.value = row.id;
  try {
    try {
      await BidTenderAPI.remove(row.id);
    } catch {
      // The HTTP client already displays the request error.
      return;
    }
    await loadDocuments();
    emit("changed");
  } finally {
    deletingDocumentId.value = null;
  }
}

async function handleUploaded(document: BidTenderDocumentOut) {
  await loadDocuments();
  if (document.id != null) {
    documents.value = [{ ...document, id: document.id }];
  }
  emit("changed");
  if (document.id != null) emit("uploaded", document.id);
}
</script>

<style lang="scss" scoped>
.bid-main-document {
  min-width: 0;
  padding: 8px 0;
  border-bottom: 1px solid var(--fa-border, #e6e8ec);
}

.bid-document-toolbar {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  min-width: 0;
}
</style>
