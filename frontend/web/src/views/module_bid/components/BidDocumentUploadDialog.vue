<!-- Upload the complete tender document -->
<template>
  <ElDialog
    v-model="visible"
    :title="$t('common.bid.uploadDocument')"
    width="min(720px, calc(100vw - 32px))"
    destroy-on-close
    append-to-body
  >
    <ElForm ref="formRef" :model="form" :rules="rules" label-width="104px">
      <ElFormItem :label="$t('common.bid.documentFile')" prop="file">
        <ElUpload
          ref="uploadRef"
          drag
          :auto-upload="false"
          :limit="1"
          :accept="'.docx,.xlsx,.pdf'"
          :on-change="handleFileChange"
          :on-remove="handleFileRemove"
          :on-exceed="handleExceed"
        >
          <ElIcon class="el-icon--upload"><FaSvgIcon icon="ri:upload-cloud-2-line" /></ElIcon>
          <div class="el-upload__text">{{ $t("common.bid.dropFileHint") }}</div>
          <template #tip>
            <div class="el-upload__tip">{{ $t("common.bid.fileTypeTip") }}</div>
          </template>
        </ElUpload>
      </ElFormItem>
    </ElForm>

    <template #footer>
      <ElButton @click="visible = false">{{ $t("common.cancel") }}</ElButton>
      <ElButton type="primary" :loading="submitting" @click="submit">
        {{ $t("common.confirm") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from "element-plus";
import type { UploadFile, UploadInstance } from "element-plus";
import { $t } from "@/locales";
import BidTenderAPI from "@/api/module_bid/tender";
import type { BidTenderDocumentOut } from "@/api/module_bid/types";

defineOptions({ name: "BidDocumentUploadDialog", inheritAttrs: false });

const props = defineProps<{
  modelValue: boolean;
  /** 所属投标项目 */
  projectId: number;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 上传成功：通知父级刷新列表 */
  uploaded: [document: BidTenderDocumentOut];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const formRef = ref<FormInstance>();
const uploadRef = ref<UploadInstance>();
const submitting = ref(false);
const form = reactive({ file: null as File | null });

const rules: FormRules = {
  file: [{ required: true, message: $t("common.bid.fileRequired"), trigger: "change" }],
};

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    form.file = null;
    uploadRef.value?.clearFiles();
  }
);

function handleFileChange(file: UploadFile) {
  form.file = file.raw ?? null;
  if (form.file) formRef.value?.clearValidate("file");
}

function handleFileRemove() {
  form.file = null;
}

function handleExceed() {
  ElMessage.warning($t("common.bid.onlyOneFile"));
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
  if (!form.file) return;

  const body = new FormData();
  body.append("file", form.file);
  body.append("project_id", String(props.projectId));

  submitting.value = true;
  try {
    const res = await BidTenderAPI.upload(body);
    visible.value = false;
    emit("uploaded", res.data.data);
  } finally {
    submitting.value = false;
  }
}
</script>
