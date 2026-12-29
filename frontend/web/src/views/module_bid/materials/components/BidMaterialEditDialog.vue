<!-- 编辑素材基本信息：标题 / 来源项目名 / 备注 / 状态 -->
<template>
  <ElDialog
    v-model="visible"
    :title="t('common.bid.material.editTitle')"
    width="min(640px, calc(100vw - 32px))"
    destroy-on-close
    append-to-body
  >
    <ElForm ref="formRef" :model="form" :rules="rules" label-width="104px">
      <ElFormItem :label="t('common.bid.material.editFormTitle')" prop="title">
        <ElInput
          v-model="form.title"
          :placeholder="t('common.bid.material.uploadTitlePlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>

      <ElFormItem :label="t('common.bid.material.editFormSource')" prop="source_project_name">
        <ElInput
          v-model="form.sourceProjectName"
          :placeholder="t('common.bid.material.uploadSourceProjectPlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>

      <ElFormItem :label="t('common.bid.material.editFormRemark')" prop="remark">
        <ElInput v-model="form.remark" type="textarea" :rows="3" maxlength="500" show-word-limit />
      </ElFormItem>

      <ElFormItem :label="t('common.bid.material.editFormStatus')" prop="status">
        <ElRadioGroup v-model="form.status">
          <ElRadio :value="0">{{ t("common.bid.material.statusNormal") }}</ElRadio>
          <ElRadio :value="1">{{ t("common.bid.material.statusDisabled") }}</ElRadio>
        </ElRadioGroup>
      </ElFormItem>
    </ElForm>

    <template #footer>
      <ElButton @click="visible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton type="primary" :loading="submitting" @click="submit">
        {{ t("common.bid.material.editSubmit") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from "element-plus";
import { ElMessage } from "element-plus";
import { useI18n } from "vue-i18n";
import BidMaterialAPI from "@/api/module_bid/material";
import type { BidMaterialOut } from "@/api/module_bid/types";

defineOptions({ name: "BidMaterialEditDialog", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  modelValue: boolean;
  /** 待编辑素材（为空时禁用提交） */
  material?: BidMaterialOut | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  /** 保存成功：通知父级刷新列表 */
  saved: [material: BidMaterialOut];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit("update:modelValue", value),
});

const formRef = ref<FormInstance>();
const submitting = ref(false);
const form = reactive({
  title: "",
  sourceProjectName: "",
  remark: "",
  status: 0,
});

const rules = computed<FormRules>(() => ({
  title: [{ required: true, message: t("common.bid.material.titleRequired"), trigger: "blur" }],
}));

watch(
  () => props.modelValue,
  (value) => {
    if (!value) return;
    form.title = props.material?.title ?? "";
    form.sourceProjectName = props.material?.source_project_name ?? "";
    form.remark = props.material?.remark ?? "";
    form.status = props.material?.status ?? 0;
  }
);

async function submit() {
  const instance = formRef.value;
  if (instance) {
    try {
      await instance.validate();
    } catch {
      return;
    }
  }
  const id = props.material?.id;
  if (id == null) return;
  if (!form.title.trim()) {
    ElMessage.warning(t("common.bid.material.titleRequired"));
    return;
  }

  submitting.value = true;
  try {
    const res = await BidMaterialAPI.update(id, {
      title: form.title.trim(),
      source_project_name: form.sourceProjectName.trim() || null,
      remark: form.remark.trim() || null,
      status: form.status,
    });
    visible.value = false;
    emit("saved", res.data.data);
  } finally {
    submitting.value = false;
  }
}
</script>
