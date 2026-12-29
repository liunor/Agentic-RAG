<!-- 左侧投标项目列表：搜索、选择、新建/编辑项目 -->
<template>
  <FaSidePanel :title="t('common.bid.projectList')" class="bid-project-panel">
    <template #actions>
      <ElButton
        v-hasPerm="['module_bid:project:create']"
        type="primary"
        size="small"
        :aria-label="t('common.bid.createProject')"
        @click="openCreate"
      >
        <ElIcon class="mr-1"><FaSvgIcon icon="ri:add-line" /></ElIcon>
        {{ t("common.bid.createProject") }}
      </ElButton>
    </template>

    <template #search>
      <ElInput
        v-model="keyword"
        size="small"
        clearable
        :placeholder="t('common.bid.searchProject')"
        :aria-label="t('common.bid.searchProject')"
      >
        <template #prefix>
          <ElIcon><FaSvgIcon icon="ri:search-line" /></ElIcon>
        </template>
      </ElInput>
    </template>

    <div class="px-1">
      <div
        v-for="(project, index) in filteredProjects"
        :key="project.id ?? index"
        class="fa-list-item"
        :class="{ 'is-active': project.id === modelValue }"
        @click="select(project)"
      >
        <div class="min-w-0 flex-1">
          <div class="fa-list-item__title" :title="project.name">{{ project.name }}</div>
        </div>
        <ElDropdown trigger="click" @click.stop>
          <FaIconButton
            icon="ri:more-2-fill"
            class="fa-list-item__action size-7!"
            :aria-label="t('common.more')"
          />
          <template #dropdown>
            <ElDropdownMenu>
              <ElDropdownItem
                v-hasPerm="['module_bid:project:update']"
                command="edit"
                @click="openEdit(project)"
              >
                {{ t("common.bid.editProject") }}
              </ElDropdownItem>
              <ElDropdownItem
                v-hasPerm="['module_bid:project:delete']"
                command="delete"
                divided
                @click="removeProject(project)"
              >
                {{ t("common.delete") }}
              </ElDropdownItem>
            </ElDropdownMenu>
          </template>
        </ElDropdown>
      </div>

      <FaEmptyState
        v-if="!filteredProjects.length"
        icon="ri:folder-open-line"
        :title="t('common.bid.noProject')"
        :description="t('common.bid.noProjectDesc')"
        compact
      />
    </div>

    <template #footer>
      <div class="fa-hint px-2">{{ t("common.bid.projectPanelHint") }}</div>
    </template>
  </FaSidePanel>

  <!-- 新建 / 编辑项目 -->
  <ElDialog
    v-model="dialogVisible"
    :title="dialogTitle"
    width="520px"
    destroy-on-close
    append-to-body
  >
    <ElForm ref="formRef" :model="form" :rules="rules" label-width="96px">
      <ElFormItem :label="t('common.bid.projectName')" prop="name">
        <ElInput
          v-model="form.name"
          :placeholder="t('common.bid.projectNamePlaceholder')"
          maxlength="200"
          show-word-limit
        />
      </ElFormItem>
    </ElForm>
    <template #footer>
      <ElButton @click="dialogVisible = false">{{ t("common.cancel") }}</ElButton>
      <ElButton type="primary" :loading="submitting" @click="submit">
        {{ t("common.confirm") }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import type { FormInstance, FormRules } from "element-plus";
import BidProjectAPI from "@/api/module_bid/project";
import type { BidProjectOut } from "@/api/module_bid/types";
import { useTable } from "@/hooks/core/useTable";

defineOptions({ name: "BidProjectList", inheritAttrs: false });

const { t } = useI18n();

const props = defineProps<{
  /** 当前选中的项目 ID */
  modelValue?: number | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: number | null];
  /** 项目列表变化：通知父级刷新工作区 */
  changed: [];
}>();

const keyword = ref("");
const dialogVisible = ref(false);
const submitting = ref(false);
const editingId = ref<number | null>(null);
const formRef = ref<FormInstance>();

const form = reactive({ name: "" });

const rules: FormRules = {
  name: [{ required: true, message: "", trigger: "blur" }],
};

const {
  data: projects,
  refreshData,
  getData,
} = useTable({
  core: {
    apiFn: BidProjectAPI.page,
    apiParams: { page_no: 1, page_size: 50 },
    columnsFactory: () => [],
  },
});

const filteredProjects = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return projects.value;
  return projects.value.filter((item) => item.name.toLowerCase().includes(kw));
});

const dialogTitle = computed(() =>
  editingId.value ? t("common.bid.editProject") : t("common.bid.createProject")
);

function select(project: BidProjectOut) {
  if (project.id == null) return;
  emit("update:modelValue", project.id);
}

function openCreate() {
  editingId.value = null;
  form.name = "";
  dialogVisible.value = true;
}

function openEdit(project: BidProjectOut) {
  editingId.value = project.id ?? null;
  form.name = project.name;
  dialogVisible.value = true;
}

async function submit() {
  const instance = formRef.value;
  if (!instance) return;
  try {
    await instance.validate();
  } catch {
    return;
  }
  if (!form.name.trim()) {
    ElMessage.warning(t("common.bid.nameRequired"));
    return;
  }

  const payload = { name: form.name.trim() };

  submitting.value = true;
  try {
    const res = editingId.value
      ? await BidProjectAPI.update(editingId.value, payload)
      : await BidProjectAPI.create(payload);
    dialogVisible.value = false;
    await refreshData();
    emit("changed");
    const created = res.data.data;
    if (!editingId.value && created?.id != null) {
      projects.value = [created, ...projects.value.filter((project) => project.id !== created.id)].slice(0, 50);
      emit("update:modelValue", created.id);
    }
  } finally {
    submitting.value = false;
  }
}

async function removeProject(project: BidProjectOut) {
  if (project.id == null) return;
  await ElMessageBox.confirm(
    t("common.bid.deleteProjectConfirm", { name: project.name }),
    t("common.bid.deleteProjectTitle"),
    {
      type: "warning",
      confirmButtonText: t("common.confirm"),
      cancelButtonText: t("common.cancel"),
    }
  );
  await BidProjectAPI.remove(project.id);
  await refreshData();
  emit("changed");
  if (props.modelValue === project.id) emit("update:modelValue", null);
}

// KeepAlive：页面失活时取消在途请求（useTable 内部已处理），恢复后刷新列表
let loaded = false;
onActivated(() => {
  if (loaded) void getData();
  loaded = true;
});
</script>
