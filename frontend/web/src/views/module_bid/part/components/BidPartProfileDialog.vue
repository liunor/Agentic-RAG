<!-- 投标主体档案：键值对可编辑表格（全量替换，enterprise_fact 值来源的取值字典） -->
<template>
  <ElDialog
    v-model="visible"
    :title="t('common.bid.parts.profileTitle')"
    width="min(720px, calc(100vw - 32px))"
    destroy-on-close
    append-to-body
  >
    <p class="bid-part__hint">{{ t("common.bid.parts.profileHint") }}</p>

    <div class="bid-part__profile">
      <div v-for="(row, index) in localRows" :key="index" class="bid-part__profile-row">
        <ElInput
          v-model="row.key"
          class="bid-part__profile-key"
          :placeholder="t('common.bid.parts.profileKeyPlaceholder')"
          :aria-label="t('common.bid.parts.profileKey')"
        />
        <ElInput
          v-model="row.value"
          class="bid-part__profile-value"
          :placeholder="t('common.bid.parts.profileValuePlaceholder')"
          :aria-label="t('common.bid.parts.profileValue')"
        />
        <ElButton
          text
          :aria-label="t('common.bid.parts.profileRemove')"
          @click="removeRow(index)"
        >
          <FaSvgIcon icon="ri:delete-bin-4-line" />
        </ElButton>
      </div>

      <p v-if="!localRows.length" class="bid-part__hint">
        {{ t("common.bid.parts.profileEmpty") }}
      </p>
    </div>

    <template #footer>
      <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton @click="addRow">
        <FaSvgIcon icon="ri:add-line" class="mr-1" />
        {{ t("common.bid.parts.profileAdd") }}
      </ElButton>
      <ElButton type="primary" :loading="saving" @click="submit">
        {{ t("common.bid.parts.profileSave") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import { ElMessage } from "element-plus";
import { useI18n } from "vue-i18n";
import type { BidPartProfileRow } from "../utils";

defineOptions({ name: "BidPartProfileDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  /** 档案条目：由父级持有，弹窗内编辑副本，保存时整体回传。 */
  rows: BidPartProfileRow[];
  /** 保存中（父级等待 PUT /profile 返回） */
  saving?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 保存：回传编辑后的条目（父级负责调 PUT /profile）。 */
  save: [rows: BidPartProfileRow[]];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const localRows = ref<BidPartProfileRow[]>([]);

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    localRows.value = props.rows.map((row) => ({ key: row.key, value: row.value }));
  }
);

function addRow() {
  localRows.value.push({ key: "", value: "" });
}

function removeRow(index: number) {
  localRows.value.splice(index, 1);
}

function submit() {
  if (localRows.value.some((row) => !row.key.trim())) {
    ElMessage.warning(t("common.bid.parts.profileKeyRequired"));
    return;
  }
  emit("save", localRows.value.map((row) => ({ key: row.key.trim(), value: row.value })));
}
</script>

<style lang="scss" scoped>
.bid-part__profile {
  display: flex;
  flex-direction: column;
  gap: var(--fa-space-2, 8px);
  margin-top: var(--fa-space-2, 8px);
}

.bid-part__profile-row {
  display: flex;
  gap: var(--fa-space-2, 8px);
  align-items: center;
}

.bid-part__profile-key {
  flex: 0 0 180px;
}

.bid-part__profile-value {
  flex: 1 1 auto;
  min-width: 0;
}
</style>
