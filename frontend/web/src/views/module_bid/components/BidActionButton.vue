<!-- 表格操作图标按钮：统一提供悬停说明与无障碍名称（DESIGN-SPEC 5.1） -->
<template>
  <ElTooltip :content="label" placement="top" :show-after="200" :disabled="disabled">
    <FaIconButton
      :icon="icon"
      :aria-label="label"
      :class="iconClass"
      :disabled="disabled"
      @click="emit('click')"
    />
  </ElTooltip>
</template>

<script setup lang="ts">
defineOptions({ name: "BidActionButton", inheritAttrs: false });

withDefaults(
  defineProps<{
    /** Remix Icon 图标名 */
    icon: string;
    /** 悬停说明与无障碍名称 */
    label: string;
    /** 图标颜色类（danger / primary / default） */
    iconClass?: string;
    /** 禁用态：进行中的操作不再接受点击 */
    disabled?: boolean;
  }>(),
  { iconClass: "", disabled: false }
);

const emit = defineEmits<{ click: [] }>();
</script>
