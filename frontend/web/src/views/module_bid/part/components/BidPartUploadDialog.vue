<!-- 上传商务格式件（docx）：后端同步解析空位并返回含 slots 的详情 -->
<template>
  <ElDialog
    v-model="visible"
    :title="t('common.bid.parts.uploadTitle')"
    width="min(720px, calc(100vw - 32px))"
    destroy-on-close
    append-to-body
  >
    <ElForm ref="formRef" :model="form" :rules="rules" label-width="104px">
      <ElFormItem :label="t('common.bid.parts.uploadFile')" prop="file">
        <ElUpload
          ref="uploadRef"
          drag
          :auto-upload="false"
          :limit="1"
          accept=".docx"
          :on-change="handleFileChange"
          :on-remove="handleFileRemove"
          :on-exceed="handleExceed"
        >
          <ElIcon class="el-icon--upload"><FaSvgIcon icon="ri:upload-cloud-2-line" /></ElIcon>
          <div class="el-upload__text">{{ t("common.bid.dropFileHint") }}</div>
          <template #tip>
            <div class="el-upload__tip">{{ t("common.bid.parts.uploadFileTip") }}</div>
          </template>
        </ElUpload>
      </ElFormItem>

      <ElFormItem :label="t('common.bid.parts.uploadName')" prop="name">
        <ElInput
          v-model="form.name"
          :placeholder="t('common.bid.parts.uploadNamePlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>
    </ElForm>

    <template #footer>
      <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton type="primary" :loading="submitting" @click="submit">
        {{ t("common.bid.parts.upload") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from "element-plus";
import type { UploadFile, UploadInstance } from "element-plus";
import { ElMessage } from "element-plus";
import { useI18n } from "vue-i18n";
import BidPartAPI from "@/api/module_bid/part";
import type { BidPartDocDetail } from "@/api/module_bid/types";

defineOptions({ name: "BidPartUploadDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  /** 归属项目：格式件按项目隔离，上传时随表单提交。 */
  projectId: number | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 上传成功：后端已同步解析空位，直接回传详情 */
  uploaded: [detail: BidPartDocDetail];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const formRef = ref<FormInstance>();
const uploadRef = ref<UploadInstance>();
const submitting = ref(false);
const form = reactive({
  file: null as File | null,
  name: "",
});

/** 规则随语言实时重建，避免切换语言后仍提示旧文案 */
const rules = computed<FormRules>(() => ({
  file: [{ required: true, message: t("common.bid.parts.fileRequired"), trigger: "change" }],
}));

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    form.file = null;
    form.name = "";
    uploadRef.value?.clearFiles();
  }
);

function handleFileChange(file: UploadFile) {
  const raw = file.raw;
  if (raw && !/\.docx$/i.test(raw.name)) {
    ElMessage.warning(t("common.bid.parts.onlyDocx"));
    uploadRef.value?.clearFiles();
    form.file = null;
    return;
  }
  form.file = raw ?? null;
  if (form.file) formRef.value?.clearValidate("file");
}

function handleFileRemove() {
  form.file = null;
}

function handleExceed() {
  ElMessage.warning(t("common.bid.parts.onlyOneFile"));
}

async function submit() {
  const instance = formRef.value;
  if (instance) {
    try {
      await instance.validate();
    } catch {
      return;
    }
  }
  if (!form.file) {
    ElMessage.warning(t("common.bid.parts.fileRequired"));
    return;
  }
  if (props.projectId == null) {
    ElMessage.warning(t("common.bid.parts.projectRequired"));
    return;
  }

  const body = new FormData();
  body.append("project_id", String(props.projectId));
  body.append("file", form.file);
  if (form.name.trim()) body.append("name", form.name.trim());

  submitting.value = true;
  try {
    const res = await BidPartAPI.upload(body);
    visible.value = false;
    ElMessage.success(t("common.bid.parts.uploadSuccess"));
    emit("uploaded", res.data.data);
  } finally {
    submitting.value = false;
  }
}
</script>
