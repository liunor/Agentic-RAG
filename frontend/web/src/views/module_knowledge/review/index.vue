<!-- 审核工作台：待审材料（一般文本 + 问答对）通过/驳回；无按钮级权限 -->
<template>
  <div class="fa-full-height">
    <ElCard class="fa-table-card">
      <FaTableHeader v-model:columns="columnChecks" v-model:showSearchBar="showSearchBar" :loading="loading" @refresh="loadData">
        <template #left>
          <div class="flex items-center gap-2">
            <ElButton type="success" plain :disabled="selectedIds.length === 0" :loading="acting" @click="handleApprove">
              通过{{ selectedIds.length ? `(${selectedIds.length})` : "" }}
            </ElButton>
            <ElButton type="danger" plain :disabled="selectedIds.length === 0" :loading="acting" @click="handleReject">
              驳回{{ selectedIds.length ? `(${selectedIds.length})` : "" }}
            </ElButton>
          </div>
        </template>
      </FaTableHeader>

      <FaTable
        mobile-cards
        ref="faTableRef"
        :row-key="assetRowKey"
        :loading="loading"
        :data="data"
        :columns="columns"
        :error="error"
        @selection-change="onTableSelectionChange"
        @retry="loadData"
      />
    </ElCard>

    <ElDialog v-model="dialogVisible" :title="dialogTitle" width="420px" destroy-on-close>
      <p v-if="action === 'approve'">确定通过选中的 {{ selectedIds.length }} 条材料或问答对？</p>
      <ElForm v-else label-width="80px">
        <ElFormItem label="驳回原因" required>
          <ElInput v-model="form.reason" type="textarea" :rows="3" placeholder="请输入意见（可选）" />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="dialogVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="acting" @click="submitAction">确定</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
import { useTable } from "@/hooks/core/useTable";
import { useTableSelection } from "@/hooks/core/useTableSelection";
import ReviewAPI, { type ReviewMaterial } from "@/api/module_knowledge/review";
import { assetRowKey, groupRowsByAssetType, normalizeAssetType } from "@utils";
import { adaptReviewPendingResponse } from "./responseAdapter";

defineOptions({ name: "KnowledgeReview", inheritAttrs: false });

const showSearchBar = ref(false);
const acting = ref(false);
const faTableRef = ref<{ clearSelection: () => void } | null>(null);
const { selectedRows, selectedIds, onTableSelectionChange } = useTableSelection<ReviewMaterial>();

const action = ref<"approve" | "reject">("approve");
const dialogVisible = ref(false);
const form = reactive({ reason: "" });
const dialogTitle = computed(() => (action.value === "approve" ? "审核通过" : "审核驳回"));

const STATUS_LABEL: Record<string, string> = { draft: "草稿", review: "待审核", published: "已发布", archived: "已归档" };

/** 资产类型：一般文本材料 / 问答对（两表主键空间独立，审核时必须按类型分别提交） */
function assetTypeLabel(type?: string): string {
  return normalizeAssetType(type) === "qa" ? "问答对" : "一般文本";
}

const {
  columns,
  columnChecks,
  data,
  loading,
  error,
  refreshData,
} = useTable({
  core: {
    apiFn: ReviewAPI.pending,
    columnsFactory: () => [
      { type: "selection", width: 48 },
      {
        prop: "asset_type",
        label: "类型",
        width: 100,
        formatter: (row: ReviewMaterial) => assetTypeLabel(row.asset_type),
      },
      { prop: "title", label: "材料标题 / 问题", minWidth: 220, showOverflowTooltip: true },
      { prop: "source", label: "来源", width: 110 },
      { prop: "status", label: "状态", width: 110, formatter: (row: ReviewMaterial) => STATUS_LABEL[row.status ?? ""] ?? row.status },
      { prop: "created_time", label: "提交时间", width: 160 },
    ],
  },
  transform: {
    responseAdapter: adaptReviewPendingResponse,
  },
});

async function loadData() {
  await refreshData();
}

function openAction(type: "approve" | "reject") {
  action.value = type;
  form.reason = "";
  dialogVisible.value = true;
}
function handleApprove() {
  openAction("approve");
}
function handleReject() {
  openAction("reject");
}

/**
 * 审核动作按资产类型分组提交：
 * 材料与问答对分属两张表，主键空间独立，混在一个 ids 里会审核错行。
 */
async function submitAction() {
  const rows = selectedRows.value;
  if (!rows.length) return;
  if (action.value === "reject" && !form.reason.trim()) {
    ElMessage.warning("请填写驳回原因");
    return;
  }
  const groups = groupRowsByAssetType(rows);
  let succeeded = 0;
  const failed: string[] = [];
  acting.value = true;
  try {
    for (const [assetType, groupRows] of groups) {
      const ids = groupRows.map((row) => row.id).filter((id): id is number => id != null);
      if (!ids.length) continue;
      const body = {
        ids,
        asset_type: assetType,
        ...(action.value === "reject" ? { reason: form.reason } : {}),
      };
      try {
        if (action.value === "approve") await ReviewAPI.approve(body);
        else await ReviewAPI.reject(body);
        succeeded += ids.length;
      } catch (error) {
        failed.push(assetTypeLabel(assetType));
        console.error(`[${assetTypeLabel(assetType)}审核失败]`, error);
      }
    }
    if (succeeded > 0) {
      dialogVisible.value = false;
      ElMessage.success(`${action.value === "approve" ? "审核通过" : "已驳回"} ${succeeded} 条`);
    }
    if (failed.length) {
      ElMessage.error(`${failed.join("、")}批次处理失败，请刷新列表后重试`);
    }
    if (succeeded > 0) faTableRef.value?.clearSelection();
    await loadData();
  } finally {
    acting.value = false;
  }
}

let reviewPageActivated = false;
onActivated(() => {
  if (reviewPageActivated) void loadData();
  reviewPageActivated = true;
});
</script>
