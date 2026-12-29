<!-- 制度检索：独立对话入口，复用知识库检索证据与平台组件。 -->
<template>
  <div class="fa-full-height rs-page">
    <div class="rs-shell">
      <aside v-if="!isSidebarCollapsed" class="rs-sidebar" aria-label="历史会话">
        <RegulationSessionList
          :sessions="sessions"
          :current-id="currentSessionId"
          @select="selectSession"
          @delete="deleteSession"
        />
      </aside>

      <main class="rs-main">
        <header class="rs-header">
          <div class="rs-header-left">
            <ElButton
              class="rs-desktop-toggle"
              text
              circle
              :icon="isSidebarCollapsed ? Expand : Fold"
              :title="isSidebarCollapsed ? '展开会话栏' : '收起会话栏'"
              :aria-label="isSidebarCollapsed ? '展开会话栏' : '收起会话栏'"
              :aria-expanded="!isSidebarCollapsed"
              @click="toggleSidebar"
            />
            <ElButton
              class="rs-mobile-toggle"
              text
              circle
              :icon="MenuIcon"
              title="历史会话"
              aria-label="历史会话"
              @click="mobileSessionsOpen = true"
            />
            <div class="rs-heading">
              <div class="rs-title">
                制度检索
                <ElTag v-if="demoMode" type="warning" effect="plain" size="small">示例</ElTag>
              </div>
              <div class="rs-subtitle">
                <template v-if="status?.kb_name">{{ status.kb_name }}</template>
                <template v-else>制度知识库</template>
                <template v-if="status?.ready"> · {{ status.material_count }} 条可用资料</template>
              </div>
            </div>
          </div>
          <div class="rs-header-actions">
            <ElSwitch v-model="showThinking" aria-label="展示模型思考" active-text="模型思考" />
            <ElButton text :icon="Plus" @click="newConversation">新建对话</ElButton>
          </div>
        </header>

        <div ref="messageListRef" v-loading="detailLoading" class="rs-messages">
          <div class="rs-thread">
            <ElAlert
              v-if="pageError"
              class="rs-page-alert"
              type="error"
              :title="pageError"
              show-icon
              :closable="false"
            >
              <template #default>
                <ElButton text type="primary" @click="refreshAll">重试</ElButton>
              </template>
            </ElAlert>

            <div v-if="!messages.length" class="rs-empty">
              <FaEmptyState
                v-if="status && !status.ready"
                icon="ri:file-search-line"
                :title="statusTitle"
                :description="statusDescription"
              >
                <ElButton type="primary" plain @click="playDemo">查看示例对话</ElButton>
              </FaEmptyState>
              <FaEmptyState
                v-else-if="status?.ready"
                icon="ri:file-search-line"
                title="问制度，答依据"
                description="直接提问制度规定。回答只依据知识库中已发布且你有权查看的制度资料，并展示引用原文。"
              >
                <div class="rs-suggestions">
                  <ElButton
                    v-for="question in SUGGESTIONS"
                    :key="question"
                    plain
                    class="rs-suggestion"
                    @click="sendMessage(question)"
                  >
                    {{ question }}
                  </ElButton>
                </div>
              </FaEmptyState>
            </div>

            <template v-else>
              <RegulationMessageItem
                v-for="message in messages"
                :key="message.id"
                :message="message"
                :stage-text="message.id === activeAssistantId ? stageText : ''"
                :process="processes[message.id]"
                :thinking="showThinking ? processes[message.id]?.thinking : undefined"
              />
            </template>
          </div>
        </div>

        <footer v-if="status?.ready || streaming" class="rs-composer">
          <div class="rs-composer-box">
            <ElInput
              v-model="draft"
              class="rs-input"
              type="textarea"
              resize="none"
              :autosize="{ minRows: 1, maxRows: 6 }"
              aria-label="输入制度问题"
              :disabled="!status?.ready || streaming || detailLoading"
              :placeholder="composerPlaceholder"
              @keydown.enter.exact="handleEnter"
            />
            <div class="rs-composer-actions">
              <template v-if="streaming">
                <ElButton type="danger" plain :icon="VideoPause" @click="stopGeneration">
                  停止
                </ElButton>
              </template>
              <template v-else>
                <ElButton
                  type="primary"
                  :icon="Promotion"
                  :loading="sending"
                  :disabled="!status?.ready || !draft.trim() || detailLoading"
                  @click="sendMessage()"
                >
                  发送
                </ElButton>
              </template>
            </div>
          </div>
        </footer>
        <div v-else-if="!demoMode && status && messages.length" class="rs-readonly" role="status">
          {{ statusTitle }}
        </div>
      </main>
    </div>

    <ElDrawer v-model="mobileSessionsOpen" direction="ltr" size="82%" :with-header="false">
      <RegulationSessionList
        :sessions="sessions"
        :current-id="currentSessionId"
        @select="selectSession"
        @delete="deleteSession"
      />
    </ElDrawer>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref } from "vue";
import { ElMessageBox } from "element-plus";
import {
  Expand,
  Fold,
  Menu as MenuIcon,
  Plus,
  Promotion,
  VideoPause,
} from "@element-plus/icons-vue";
import RegulationSearchAPI, {
  type RegulationMessage,
  type RegulationSession,
  type RegulationStatus,
  type RegulationStreamFinal,
} from "@/api/module_knowledge/regulation_search";
import type { SSEClient } from "@utils/sse";
import FaEmptyState from "@/components/display/fa-empty-state/index.vue";
import RegulationMessageItem from "./components/RegulationMessageItem.vue";
import RegulationSessionList from "./components/RegulationSessionList.vue";

defineOptions({ name: "KnowledgeRegulationSearch", inheritAttrs: false });

const SUGGESTIONS = [
  "公司印章使用需要经过哪些审批？",
  "员工绩效考核分为哪些类别？",
  "登录正式应用服务器需要什么手续？",
];

const STAGE_LABELS: Record<string, string> = {
  understanding: "正在理解问题",
  retrieving: "正在检索制度资料",
  composing: "正在整理回答",
  verifying: "正在核对回答依据",
};

const status = ref<RegulationStatus | null>(null);
const sessions = ref<RegulationSession[]>([]);
const currentSessionId = ref("");
const messages = ref<RegulationMessage[]>([]);
const draft = ref("");
const streaming = ref(false);
const sending = ref(false);
const detailLoading = ref(false);
const stage = ref("");
const stageDetail = ref("");
const pageError = ref("");
const mobileSessionsOpen = ref(false);
const isSidebarCollapsed = ref(false);
const messageListRef = ref<HTMLElement>();
const showThinking = ref(false);
const processes = ref<
  Record<string, { stages: string[]; evidenceCount?: number; candidateCount?: number; retrievalQuery?: string; thinking?: string }>
>({});
const demoMode = ref(false);

const DEMO_ANSWER = `差旅报销通常需要提交以下材料：

1. 出差审批单；
2. 交通票据；
3. 住宿发票；
4. 报销申请单。

具体材料以本单位最新制度为准。[1]`;

let client: SSEClient | null = null;
let activeRequestId = "";
let firstActivation = true;
let demoRun = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const stageText = computed(() => stageDetail.value || STAGE_LABELS[stage.value] || "正在处理…");

const activeAssistantId = computed(() => {
  for (let index = messages.value.length - 1; index >= 0; index -= 1) {
    const message = messages.value[index];
    if (message && message.role === "assistant" && message.status === "streaming") return message.id;
  }
  return "";
});

const statusTitle = computed(() => {
  switch (status.value?.reason) {
    case "unconfigured":
      return "制度知识库尚未配置";
    case "kb_unavailable":
      return "制度知识库暂不可用";
    case "no_materials":
      return "制度资料尚未导入或发布";
    default:
      return "制度检索暂不可用";
  }
});

const statusDescription = computed(() => {
  switch (status.value?.reason) {
    case "unconfigured":
      return "请联系管理员在知识库管理中创建或指定制度知识库。配置前仍可查看自己的历史会话。";
    case "kb_unavailable":
      return "当前账号无法读取已绑定的制度知识库。请联系管理员确认知识库权限或重新绑定。";
    case "no_materials":
      return "制度知识库已绑定，但还没有已发布且已脱敏的制度资料。请管理员导入并发布资料后再提问。";
    default:
      return "制度库配置或资料状态异常，请联系管理员处理。";
  }
});

const composerPlaceholder = computed(() => {
  if (demoMode.value) return "示例对话，仅用于展示界面";
  if (!status.value?.ready) return "制度库暂不可用，暂时无法提问";
  return "请输入制度问题，Enter 发送，Shift+Enter 换行";
});

function createRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toggleSidebar(): void {
  isSidebarCollapsed.value = !isSidebarCollapsed.value;
}

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const element = messageListRef.value;
  if (element) element.scrollTop = element.scrollHeight;
}

async function loadStatus(): Promise<void> {
  try {
    const { data } = await RegulationSearchAPI.status();
    status.value = data.data;
  } catch (error) {
    pageError.value = error instanceof Error ? `制度库状态加载失败：${error.message}` : "制度库状态加载失败";
  }
}

async function loadSessions(): Promise<void> {
  try {
    const { data } = await RegulationSearchAPI.sessions();
    sessions.value = data.data ?? [];
  } catch (error) {
    pageError.value = error instanceof Error ? `会话列表加载失败：${error.message}` : "会话列表加载失败";
  }
}

async function refreshAll(): Promise<void> {
  pageError.value = "";
  await Promise.all([loadStatus(), loadSessions()]);
  const firstSession = sessions.value[0];
  if (!currentSessionId.value && firstSession) {
    await selectSession(firstSession.session_id);
  }
}

async function selectSession(sessionId: string): Promise<void> {
  if (sessionId === currentSessionId.value && messages.value.length) {
    mobileSessionsOpen.value = false;
    return;
  }
  if (streaming.value) await stopGeneration();
  demoRun += 1;
  demoMode.value = false;
  currentSessionId.value = sessionId;
  mobileSessionsOpen.value = false;
  pageError.value = "";
  processes.value = {};
  detailLoading.value = true;
  try {
    const { data } = await RegulationSearchAPI.session(sessionId);
    const detail = data.data;
    messages.value = detail.messages ?? [];
    const summary = sessions.value.find((item) => item.session_id === sessionId);
    if (summary) {
      Object.assign(summary, {
        title: detail.title,
        message_count: detail.message_count,
        updated_time: detail.updated_time,
      });
    }
    await scrollToBottom();
  } catch (error) {
    messages.value = [];
    pageError.value = error instanceof Error ? `会话加载失败：${error.message}` : "会话加载失败";
  } finally {
    detailLoading.value = false;
  }
}

async function newConversation(): Promise<void> {
  if (streaming.value) await stopGeneration();
  demoRun += 1;
  demoMode.value = false;
  currentSessionId.value = "";
  messages.value = [];
  pageError.value = "";
  stage.value = "";
  stageDetail.value = "";
  draft.value = "";
  processes.value = {};
  mobileSessionsOpen.value = false;
}

/** 无制度库时用前端示例数据展示对话过程和文字依据；不请求后端。 */
async function playDemo(): Promise<void> {
  if (streaming.value) return;
  const run = ++demoRun;
  demoMode.value = true;
  currentSessionId.value = "";
  pageError.value = "";
  processes.value = {};
  stage.value = "";
  stageDetail.value = "";

  const assistantId = "demo-assistant";
  messages.value = [
    {
      id: "demo-user",
      role: "user",
      content: "差旅报销需要提交哪些材料？",
      status: "completed",
      citations: [],
      attachments: [],
      degraded: false,
    },
    {
      id: assistantId,
      role: "assistant",
      content: "",
      status: "streaming",
      citations: [],
      attachments: [],
      degraded: false,
    },
  ];
  await scrollToBottom();

  stage.value = "understanding";
  stageDetail.value = "正在理解问题";
  recordStage(assistantId, "understanding");
  await sleep(400);
  if (run !== demoRun) return;

  stage.value = "retrieving";
  stageDetail.value = "正在检索制度资料";
  recordStage(assistantId, "retrieving");
  await sleep(600);
  if (run !== demoRun) return;

  stage.value = "composing";
  stageDetail.value = "正在整理回答";
  recordStage(assistantId, "composing");
  for (let index = 0; index < DEMO_ANSWER.length; index += 6) {
    if (run !== demoRun) return;
    appendDelta(assistantId, DEMO_ANSWER.slice(index, index + 6));
    await sleep(18);
  }

  stage.value = "verifying";
  stageDetail.value = "正在核对回答依据";
  recordStage(assistantId, "verifying", 3, 8);
  await sleep(500);
  if (run !== demoRun) return;

  const target = findMessage(assistantId);
  if (target) {
    target.status = "completed";
    target.content = DEMO_ANSWER;
    target.degraded = false;
    target.citations = [
      {
        chunk_id: "demo-chunk",
        kb_id: 0,
        source_type: "material",
        quote: "差旅报销需提交出差审批单、交通票据、住宿发票和报销申请单。",
        source_file: "差旅报销材料清单（示例）.pdf",
        page: 3,
      },
    ];
  }
  stage.value = "";
  stageDetail.value = "";
  await scrollToBottom();
}

async function deleteSession(session: RegulationSession): Promise<void> {
  try {
    await ElMessageBox.confirm(`确定删除会话「${session.title}」？删除后不可恢复。`, "删除会话", {
      type: "warning",
      confirmButtonText: "删除",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  if (session.session_id === currentSessionId.value && streaming.value) await stopGeneration();
  try {
    await RegulationSearchAPI.deleteSession(session.session_id);
    sessions.value = sessions.value.filter((item) => item.session_id !== session.session_id);
    if (session.session_id === currentSessionId.value) {
      currentSessionId.value = "";
      messages.value = [];
    }
  } catch (error) {
    pageError.value = error instanceof Error ? `删除失败：${error.message}` : "删除失败";
  }
}

async function ensureSession(): Promise<string> {
  if (currentSessionId.value) return currentSessionId.value;
  const { data } = await RegulationSearchAPI.createSession();
  const session = data.data;
  sessions.value = [session, ...sessions.value.filter((item) => item.session_id !== session.session_id)];
  currentSessionId.value = session.session_id;
  return session.session_id;
}

function findMessage(messageId: string): RegulationMessage | undefined {
  return messages.value.find((message) => message.id === messageId);
}

function appendDelta(messageId: string, text: string): void {
  const message = findMessage(messageId);
  if (!message) return;
  message.content += text;
  void scrollToBottom();
}

function recordStage(
  messageId: string,
  eventStage: string,
  evidenceCount?: number,
  candidateCount?: number,
  retrievalQuery?: string
): void {
  const current = processes.value[messageId] ?? { stages: [] };
  if (current.stages[current.stages.length - 1] !== eventStage) current.stages.push(eventStage);
  if (evidenceCount !== undefined) current.evidenceCount = evidenceCount;
  if (candidateCount !== undefined) current.candidateCount = candidateCount;
  if (retrievalQuery) current.retrievalQuery = retrievalQuery;
  processes.value = { ...processes.value, [messageId]: current };
}

async function sendMessage(questionText?: string): Promise<void> {
  const question = (typeof questionText === "string" ? questionText : draft.value).trim();
  if (!question || streaming.value || sending.value || !status.value?.ready || detailLoading.value) return;

  if (demoMode.value) {
    demoRun += 1;
    demoMode.value = false;
    messages.value = [];
    processes.value = {};
  }

  sending.value = true;
  pageError.value = "";
  let sessionId: string;
  try {
    sessionId = await ensureSession();
  } catch (error) {
    sending.value = false;
    pageError.value = error instanceof Error ? error.message : "新建会话失败";
    return;
  }

  const requestId = createRequestId();
  const assistantId = `pending-${requestId}`;
  const userMessage: RegulationMessage = {
    id: `local-${requestId}`,
    role: "user",
    content: question,
    status: "completed",
    citations: [],
    attachments: [],
    degraded: false,
  };
  const assistantMessage: RegulationMessage = {
    id: assistantId,
    role: "assistant",
    content: "",
    status: "streaming",
    citations: [],
    attachments: [],
    degraded: false,
  };
  messages.value = [...messages.value, userMessage, assistantMessage];
  draft.value = "";
  streaming.value = true;
  sending.value = false;
  activeRequestId = requestId;
  stage.value = "understanding";
  stageDetail.value = "正在理解问题";
  await scrollToBottom();

  client = RegulationSearchAPI.stream(
    sessionId,
    { question, request_id: requestId, show_thinking: showThinking.value },
    {
      onStatus: (event) => {
        stage.value = event.stage;
        stageDetail.value = event.detail ?? "";
        recordStage(
          assistantId,
          event.stage,
          event.evidence_count,
          event.candidate_count,
          event.retrieval_query
        );
      },
      onThinking: (text) => {
        const current = processes.value[assistantId] ?? { stages: [] };
        current.thinking = (current.thinking ?? "") + text;
        processes.value[assistantId] = current;
        if (showThinking.value) void scrollToBottom();
      },
      onDelta: (text) => appendDelta(assistantId, text),
      onFinal: (payload: RegulationStreamFinal) => {
        const index = messages.value.findIndex((message) => message.id === assistantId);
        if (index >= 0) messages.value[index] = payload.message;
        if (processes.value[assistantId]) {
          processes.value = {
            ...processes.value,
            [payload.message.id]: processes.value[assistantId],
          };
        }
        const summary = sessions.value.find((item) => item.session_id === payload.session.session_id);
        if (summary) Object.assign(summary, payload.session);
        streaming.value = false;
        activeRequestId = "";
        stage.value = "";
        stageDetail.value = "";
        void scrollToBottom();
      },
      onError: (message) => {
        const target = findMessage(assistantId);
        if (target) {
          target.status = "failed";
          target.content = message;
        }
        streaming.value = false;
        activeRequestId = "";
        stage.value = "";
        stageDetail.value = "";
      },
      onDone: (reason) => {
        if (!streaming.value) return;
        const target = findMessage(assistantId);
        if (target) {
          target.status = "failed";
          if (!target.content) {
            target.content = reason === "fatal" ? "认证失败，请重新登录后再试。" : "连接已断开，请重试。";
          }
        }
        streaming.value = false;
        activeRequestId = "";
        stage.value = "";
        stageDetail.value = "";
      },
    }
  );
}

async function stopGeneration(): Promise<void> {
  if (!streaming.value) return;
  const sessionId = currentSessionId.value;
  const requestId = activeRequestId;
  client?.disconnect();
  client = null;
  streaming.value = false;
  stage.value = "";
  stageDetail.value = "";
  activeRequestId = "";
  for (let index = messages.value.length - 1; index >= 0; index -= 1) {
    const message = messages.value[index];
    if (message && message.role === "assistant" && message.status === "streaming") {
      message.status = "stopped";
      break;
    }
  }
  if (sessionId && requestId) {
    try {
      await RegulationSearchAPI.stop(sessionId, requestId);
    } catch {
      // 停止是尽力而为；界面已断开，不重复提示
    }
  }
}

function handleEnter(event: Event | KeyboardEvent): void {
  if (!(event instanceof KeyboardEvent) || event.isComposing) return;
  event.preventDefault();
  void sendMessage();
}

onMounted(() => {
  void refreshAll();
});

onActivated(() => {
  // onActivated 也会在首次挂载时触发；首次请求由 onMounted 负责，避免重复加载
  if (firstActivation) {
    firstActivation = false;
    return;
  }
  if (!streaming.value) {
    void loadStatus();
    void loadSessions();
  }
});

onDeactivated(() => {
  demoRun += 1;
  if (demoMode.value) {
    messages.value = [];
    processes.value = {};
    stage.value = "";
    stageDetail.value = "";
  }
  demoMode.value = false;
  void stopGeneration();
});

onUnmounted(() => {
  demoRun += 1;
  client?.disconnect();
  client = null;
});
</script>

<style lang="scss" scoped>
.rs-page {
  --rs-thread-width: 760px;
  height: 100%;
  overflow: hidden;
}

.rs-shell {
  display: flex;
  height: 100%;
  overflow: hidden;
  background: var(--el-bg-color);
}

.rs-sidebar {
  display: flex;
  flex: 0 0 232px;
  flex-direction: column;
  min-width: 0;
  background: var(--el-fill-color-extra-light);
  border-right: 1px solid var(--el-border-color-lighter);
}

.rs-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.rs-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  min-height: 56px;
  padding: 0 20px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.rs-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  justify-content: flex-end;
}

.rs-header-left {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.rs-heading {
  min-width: 0;
}

.rs-title {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.rs-subtitle {
  margin-top: 2px;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rs-mobile-toggle {
  display: none;
}

.rs-desktop-toggle {
  flex-shrink: 0;
}

.rs-messages {
  flex: 1;
  min-height: 0;
  margin: 12px 20px;
  padding: 20px 22px 28px;
  overflow-y: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  background: var(--el-fill-color-extra-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}

.rs-thread {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--rs-thread-width);
  min-height: 100%;
  margin-inline: auto;
}

.rs-page-alert {
  margin-bottom: 12px;
}

.rs-empty {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
}

.rs-suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  max-width: 640px;
}

.rs-suggestion {
  white-space: normal;
  height: auto;
  padding: 6px 12px;
  line-height: 1.5;
}

.rs-composer {
  flex-shrink: 0;
  padding: 6px 22px 14px;
}

.rs-composer-box {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  max-width: var(--rs-thread-width);
  padding: 5px;
  margin: 0 auto;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 14px;

  &:focus-within {
    border-color: var(--el-color-primary);
  }
}

.rs-input {
  flex: 1;
  min-width: 0;
}

.rs-input :deep(.el-textarea__inner) {
  padding: 6px 9px;
  font-size: 14px;
  line-height: 1.5;
  background: transparent;
  box-shadow: none;
}

.rs-composer-actions {
  flex-shrink: 0;
}

.rs-readonly {
  padding: 8px 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
}

@media (max-width: 800px) {
  .rs-sidebar {
    display: none;
  }

  .rs-mobile-toggle {
    display: inline-flex;
  }

  .rs-desktop-toggle {
    display: none;
  }

  .rs-header {
    padding: 0 12px;
  }

  .rs-messages {
    margin: 8px 12px;
    padding: 14px 12px 20px;
  }

  .rs-composer {
    padding: 10px 12px 12px;
  }
}
</style>
