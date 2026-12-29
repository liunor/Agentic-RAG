<!-- 制度检索会话列表：桌面侧栏与移动端抽屉共用 -->
<template>
  <div class="rs-session-list">
    <h2 class="rs-session-head">历史会话</h2>
    <ElScrollbar class="rs-session-scroll">
      <FaEmptyState
        v-if="!sessions.length"
        compact
        icon="ri:chat-history-line"
        title="暂无历史会话"
        description="发送第一个问题后会保存在这里"
      />
      <div
        v-for="session in sessions"
        :key="session.session_id"
        class="rs-session-item"
        :class="{ 'is-active': session.session_id === currentId }"
        @click="$emit('select', session.session_id)"
      >
        <div class="rs-session-content">
          <div class="rs-session-title" :title="session.title">{{ session.title }}</div>
          <div class="rs-session-meta">
            {{ session.message_count }} 条消息 · {{ relativeTime(session.updated_time) }}
          </div>
        </div>
        <ElButton
          class="rs-session-delete"
          text
          circle
          :icon="Delete"
          title="删除会话"
          @click.stop="$emit('delete', session)"
        />
      </div>
    </ElScrollbar>
  </div>
</template>

<script setup lang="ts">
import { Delete } from "@element-plus/icons-vue";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import type { RegulationSession } from "@/api/module_knowledge/regulation_search";

defineOptions({ name: "RegulationSessionList", inheritAttrs: false });

defineProps<{
  sessions: RegulationSession[];
  currentId: string;
}>();

defineEmits<{
  (event: "select", sessionId: string): void;
  (event: "delete", session: RegulationSession): void;
}>();

function relativeTime(value?: string | null): string {
  if (!value) return "刚刚";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "";
  const diff = Date.now() - time;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return new Date(value).toLocaleDateString("zh-CN");
}
</script>

<style lang="scss" scoped>
.rs-session-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.rs-session-head {
  padding: 16px 16px 8px;
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.rs-session-scroll {
  flex: 1;
  min-height: 0;
  padding: 0 8px 12px;
}

.rs-session-item {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px 10px 10px 12px;
  margin-bottom: 4px;
  cursor: pointer;
  border-radius: 8px;
  transition: background-color 0.15s ease;

  &:hover {
    background: var(--el-fill-color-light);
  }

  &.is-active {
    background: var(--el-color-primary-light-9);
  }

  &:hover .rs-session-delete {
    opacity: 1;
  }
}

.rs-session-content {
  flex: 1;
  min-width: 0;
}

.rs-session-title {
  overflow: hidden;
  font-size: 14px;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rs-session-meta {
  margin-top: 3px;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rs-session-delete {
  flex-shrink: 0;
  opacity: 0;
  transition: opacity 0.15s ease;
}
</style>
