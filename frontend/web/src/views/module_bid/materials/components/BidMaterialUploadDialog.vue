<!-- 上传素材原件（docx）：后端接收后自动切章，返回章节摘要 -->
<template>
  <ElDialog
    v-model="visible"
    :title="t('common.bid.material.uploadTitle')"
    width="min(720px, calc(100vw - 32px))"
    destroy-on-close
    append-to-body
  >
    <ElForm ref="formRef" :model="form" :rules="rules" label-width="104px">
      <ElFormItem :label="t('common.bid.material.uploadFile')" prop="file">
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
            <div class="el-upload__tip">{{ t("common.bid.material.uploadFileTip") }}</div>
          </template>
        </ElUpload>
      </ElFormItem>

      <ElFormItem :label="t('common.bid.material.uploadTitleField')" prop="title">
        <ElInput
          v-model="form.title"
          :placeholder="t('common.bid.material.uploadTitlePlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>

      <ElFormItem :label="t('common.bid.material.uploadSourceProject')" prop="source_project_name">
        <ElInput
          v-model="form.sourceProjectName"
          :placeholder="t('common.bid.material.uploadSourceProjectPlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>
    </ElForm>

    <template #footer>
      <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton type="primary" :loading="submitting" @click="submit">
        {{ t("common.bid.material.upload") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from "element-plus";
import type { UploadFile, UploadInstance } from "element-plus";
import { ElMessage } from "element-plus";
import { useI18n } from "vue-i18n";
import BidMaterialAPI from "@/api/module_bid/material";
import type { BidMaterialDetail } from "@/api/module_bid/types";

defineOptions({ name: "BidMaterialUploadDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 上传成功：通知父级刷新列表 */
  uploaded: [material: BidMaterialDetail];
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
  title: "",
  sourceProjectName: "",
});

/** 规则随语言实时重建，避免切换语言后仍提示旧文案 */
const rules = computed<FormRules>(() => ({
  file: [{ required: true, message: t("common.bid.material.fileRequired"), trigger: "change" }],
}));

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    form.file = null;
    form.title = "";
    form.sourceProjectName = "";
    uploadRef.value?.clearFiles();
  }
);

function handleFileChange(file: UploadFile) {
  const raw = file.raw;
  if (raw && !/\.docx$/i.test(raw.name)) {
    ElMessage.warning(t("common.bid.material.onlyDocx"));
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
  ElMessage.warning(t("common.bid.material.onlyOneFile"));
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
    ElMessage.warning(t("common.bid.material.fileRequired"));
    return;
  }

  const body = new FormData();
  body.append("file", form.file);
  if (form.title.trim()) body.append("title", form.title.trim());
  if (form.sourceProjectName.trim()) {
    body.append("source_project_name", form.sourceProjectName.trim());
  }

  submitting.value = true;
  try {
    const res = await BidMaterialAPI.upload(body);
    visible.value = false;
    ElMessage.success(t("common.bid.material.uploadSuccess"));
    emit("uploaded", res.data.data);
  } finally {
    submitting.value = false;
  }
}
</script>
