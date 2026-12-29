<template>
  <main class="patent" :class="{ experiment }">
    <header>
      <div>
        <small>SHILIU　 /　 RAG 方法演示</small>
        <h1>{{ title }}</h1>
      </div>
      <el-radio-group :model-value="$route.path" @change="(path) => $router.push(String(path))">
        <el-radio-button value="/patent/dashboard">指标总览</el-radio-button>
        <el-radio-button value="/patent/trace">单次问答过程</el-radio-button>
      </el-radio-group>
    </header>
    <slot />
  </main>
</template>
<script setup lang="ts">
defineProps<{ title: string; experiment?: boolean }>();
</script>
<style scoped>
.patent {
  height: 100vh;
  overflow: auto;
  background: var(--el-bg-color-page);
  padding: 28px max(4vw, calc((100vw - 1200px) / 2)) 60px;
  color: var(--el-text-color-primary);
}
.experiment {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 3vw;
}
@media (max-width: 900px) {
  .experiment {
    display: block;
  }
}
header,
.patent :deep(.bar) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
small,
.patent :deep(b) {
  color: var(--el-color-primary);
}
h1 {
  font-size: 26px;
  margin: 8px 0;
}
.patent :deep(.el-card) {
  margin-top: 18px;
  border-radius: 12px;
}
.patent :deep(h2) {
  font-size: 17px;
  margin: 0;
}
.patent :deep(p) {
  line-height: 1.7;
  margin: 10px 0;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
}
.patent :deep(pre) {
  font: inherit;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.8;
  padding: 14px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}
</style>
