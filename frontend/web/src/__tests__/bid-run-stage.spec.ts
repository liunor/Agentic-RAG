import { defineComponent, h, KeepAlive, ref } from "vue";
import { mount } from "@vue/test-utils";
import { ElAlert, ElButton, ElCard } from "element-plus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "vue-i18n";
import zh from "@/locales/langs/zh.json";
import en from "@/locales/langs/en.json";
import BidRunPanel from "@/views/module_bid/components/BidRunPanel.vue";
import BidRunAPI, { type BidRunStatus } from "@/api/module_bid/run";
import BidTenderAPI from "@/api/module_bid/tender";
import { RUN_PROCESS_STAGES, runStageLabel, runStatusLabel } from "@/views/module_bid/labels";
import { elapsedSince, formatElapsedDuration, parseServerTime } from "@/views/module_bid/run-timing";

vi.mock("@/api/module_bid/run", () => ({
  default: { submit: vi.fn(), detail: vi.fn(), latest: vi.fn() },
}));

vi.mock("@/api/module_bid/tender", () => ({
  default: { page: vi.fn() },
}));

const RUN_STARTED_AT = "2026-12-03 09:13:26";

const buildRun = (overrides: Partial<BidRunStatus> = {}): BidRunStatus => ({
  id: 7,
  project_id: 42,
  document_id: 18,
  run_key: "full-document:42:18",
  status: "running",
  stage: "calling_model",
  started_at: RUN_STARTED_AT,
  error_msg: null,
  result: null,
  ...overrides,
});

const StatusTagStub = defineComponent({
  props: { label: { type: String, default: "" }, type: { type: String, default: "" }, size: { type: String, default: "" } },
  setup(props) {
    return () => h("span", { class: "fa-status-tag" }, props.label);
  },
});

const makeI18n = (locale = "zh") => createI18n({ legacy: false, locale, messages: { zh, en } });

const mountPanel = (locale = "zh") =>
  mount(BidRunPanel, {
    props: { projectId: 42 },
    global: {
      plugins: [makeI18n(locale)],
      stubs: { ElCard, ElButton, ElAlert, FaStatusTag: StatusTagStub },
      directives: { hasPerm: () => undefined },
    },
  });

/** 页面级遮罩状态：由运行面板下发给父页面。 */
interface MaskState {
  active: boolean;
  text: string;
}

/** 用 KeepAlive 包裹运行面板，覆盖停用（deactivate）路径。 */
const KeepAliveHost = defineComponent({
  components: { BidRunPanel },
  setup() {
    const visible = ref(true);
    const masks = ref<MaskState[]>([]);
    return { visible, masks };
  },
  render() {
    return h(KeepAlive, null, {
      default: () => (this.visible
        ? h(BidRunPanel, {
          projectId: 42,
          onMaskChange: (state: MaskState) => {
            this.masks.push(state);
          },
        })
        : null),
    });
  },
});

describe("BID 运行阶段与用时展示", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // 与 RUN_STARTED_AT 同一时区口径，固定「当前时间」让用时断言可重复。
    vi.setSystemTime(new Date("2026-12-03T09:15:26+08:00"));
    vi.mocked(BidTenderAPI.page).mockResolvedValue({
      data: {
        data: {
          items: [{
            id: 18,
            project_id: 42,
            filename: "招标文件.docx",
            file_format: "docx",
            file_size: 1024,
            content_hash: "a".repeat(64),
            parse_status: "parsed",
            status: 0,
          }],
          has_next: false,
        },
      },
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("阶段文案只映射已知阶段，未知阶段回退到通用文案", () => {
    expect(runStageLabel("preparing")).toBe("准备分析");
    expect(runStageLabel("parsing")).toBe("解析招标文件");
    expect(runStageLabel("checking_coverage")).toBe("核对文件覆盖");
    expect(runStageLabel("scanning_markers")).toBe("扫描重点标记");
    expect(runStageLabel("checking_budget")).toBe("核对分批预算");
    expect(runStageLabel("calling_model")).toBe("分批抽取应标事项");
    expect(runStageLabel("validating")).toBe("校验抽取结果");
    expect(runStageLabel("persisting")).toBe("写入分析结果");
    expect(runStageLabel("completed")).toBe("分析完成");
    expect(runStageLabel("blocked")).toBe("分析受阻");
    expect(runStageLabel("failed")).toBe("分析失败");
    // 未下发阶段：不给文案；未收录阶段：回退而不是把内部标识抛给用户。
    expect(runStageLabel(null)).toBe("");
    expect(runStageLabel(undefined)).toBe("");
    expect(runStageLabel("some_internal_stage")).toBe("正在分析");
    expect(runStageLabel("constructor")).toBe("正在分析");
    expect(runStatusLabel("running")).toBe("正在自动分析");
    expect(runStatusLabel("mystery")).toBe("状态未知");
  });

  it("服务端本地时间按固定偏移换算，带时区的时间原样解析", () => {
    expect(parseServerTime(RUN_STARTED_AT)).toBe(Date.parse("2026-12-03T09:13:26+08:00"));
    expect(parseServerTime("2026-12-03T01:13:26Z")).toBe(Date.parse("2026-12-03T01:13:26Z"));
    expect(parseServerTime("2026-12-03T09:13:26+08:00")).toBe(Date.parse("2026-12-03T09:13:26+08:00"));
    expect(parseServerTime(null)).toBeNull();
    expect(parseServerTime("")).toBeNull();
    expect(parseServerTime("not-a-time")).toBeNull();
    expect(elapsedSince(RUN_STARTED_AT, Date.parse("2026-12-03T09:15:26+08:00"))).toBe(120);
    expect(elapsedSince(null)).toBeNull();
    expect(formatElapsedDuration(120)).toBe("02 分 00 秒");
    expect(formatElapsedDuration(3725)).toBe("01 小时 02 分 05 秒");
  });

  it("运行中展示当前阶段与真实已用时长，不展示百分比或预计完成时间", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get(".bid-run-status").text()).toContain("正在自动分析");
    expect(wrapper.get(".bid-run-status__activity").attributes("aria-hidden")).toBe("true");
    expect(wrapper.findAll(".bid-run-status__activity-dot")).toHaveLength(3);
    expect(wrapper.get(".bid-run-status__phase").text()).toBe("分批抽取应标事项");
    expect(wrapper.get(".bid-run-status__elapsed").text()).toBe("已用 02 分 00 秒");
    expect(wrapper.findAll(".bid-run-process__step").map((step) => step.text())).toEqual([
      "准备分析", "解析招标文件", "核对文件覆盖", "扫描重点标记",
      "核对分批预算", "分批抽取应标事项", "校验抽取结果", "写入分析结果",
    ]);
    expect(wrapper.get(".bid-run-process__hint").text()).toContain("分析过程中的内部阶段");
    expect(wrapper.findAll('[aria-current="step"]')).toHaveLength(1);
    expect(wrapper.get('[aria-current="step"]').text()).toBe("分批抽取应标事项");
    expect(wrapper.get("ol").text()).not.toMatch(/已完成|已跳过|待执行/);
    expect(wrapper.text()).not.toMatch(/%|预计|剩余|ETA/);
    wrapper.unmount();
  });

  it.each(RUN_PROCESS_STAGES)("只高亮接口报告的 %s 阶段", async (stage) => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun({ stage }) } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.findAll('[aria-current="step"]')).toHaveLength(1);
    expect(wrapper.get('[aria-current="step"]').text()).toBe(runStageLabel(stage));
    wrapper.unmount();
  });

  it("英文概览和阶段使用翻译词条", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mountPanel("en");
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get("ol").attributes("aria-label")).toBe(en.common.bid.runProcess.label);
    expect(wrapper.get(".bid-run-process__hint").text()).toBe(en.common.bid.runProcess.overview);
    expect(wrapper.get('[aria-current="step"]').text()).toBe(en.common.bid.runStages.calling_model);
    expect(wrapper.get(".bid-run-status__phase").text()).toBe(en.common.bid.runStages.calling_model);
    wrapper.unmount();
  });

  it("没有运行记录时保留概览但不高亮阶段", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: null } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.findAll(".bid-run-process__step")).toHaveLength(0);
    expect(wrapper.find("[aria-current]").exists()).toBe(false);
    wrapper.unmount();
  });

  it("计时器按秒推进，且沿用既有轮询刷新状态", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({ data: { data: buildRun({ stage: "validating" }) } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(wrapper.get(".bid-run-status__elapsed").text()).toBe("已用 02 分 00 秒");

    await vi.advanceTimersByTimeAsync(1000);
    expect(wrapper.get(".bid-run-status__elapsed").text()).toBe("已用 02 分 01 秒");

    await vi.advanceTimersByTimeAsync(1500);
    expect(BidRunAPI.detail).toHaveBeenCalledWith(7);
    expect(wrapper.get(".bid-run-status__phase").text()).toBe("校验抽取结果");
    expect(wrapper.find(".bid-run-status__activity").exists()).toBe(true);
    expect(wrapper.findAll('[aria-current="step"]')).toHaveLength(1);
    expect(wrapper.get('[aria-current="step"]').text()).toBe("校验抽取结果");
    wrapper.unmount();
  });

  it("运行中下发批次进度时展示次级批次条，且不挤占主进度条", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun({ stage_detail: "3/12" }) } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get(".bid-run-process__batch").text()).toBe("批次 3/12");
    expect(wrapper.get(".bid-run-process__batch-fill").attributes("style")).toContain("width: 25%");
    // 批次条是装饰件：progressbar 语义仍唯一指向主进度条。
    expect(wrapper.findAll('[role="progressbar"]')).toHaveLength(1);
    expect(wrapper.findAll(".bid-run-process__step")).toHaveLength(8);
    wrapper.unmount();
  });

  it("英文批次进度使用翻译词条", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun({ stage_detail: "5/12" }) } } as never);
    const wrapper = mountPanel("en");
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get(".bid-run-process__batch").text()).toBe("Batch 5/12");
    wrapper.unmount();
  });

  it.each([null, "", "abc", " 3/12 ", "0/0", "3", "12x/3"] as const)(
    "批次进度 %j 缺失或格式不符时不渲染批次条",
    async (stage_detail) => {
      vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun({ stage_detail }) } } as never);
      const wrapper = mountPanel();
      await vi.advanceTimersByTimeAsync(20);

      expect(wrapper.find(".bid-run-process__batch").exists()).toBe(false);
      wrapper.unmount();
    },
  );

  it("非 calling_model 阶段或终态即使残留批次字段也不渲染批次条", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ stage: "validating", stage_detail: "3/12" }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(wrapper.find(".bid-run-process__batch").exists()).toBe(false);
    wrapper.unmount();

    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ status: "failed", stage_detail: "3/12" }) },
    } as never);
    const failedPanel = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(failedPanel.find(".bid-run-process__batch").exists()).toBe(false);
    failedPanel.unmount();
  });

  it("轮询推进批次进度时批次条同步更新", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun({ stage_detail: "3/12" }) } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({ data: { data: buildRun({ stage_detail: "6/12" }) } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(wrapper.get(".bid-run-process__batch").text()).toBe("批次 3/12");

    await vi.advanceTimersByTimeAsync(2500);
    expect(BidRunAPI.detail).toHaveBeenCalledWith(7);
    expect(wrapper.get(".bid-run-process__batch").text()).toBe("批次 6/12");
    expect(wrapper.get(".bid-run-process__batch-fill").attributes("style")).toContain("width: 50%");
    wrapper.unmount();
  });

  it("未知阶段回退为通用文案，缺失开始时间时不展示用时", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ stage: "some_internal_stage", started_at: null }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get(".bid-run-status__phase").text()).toBe("正在分析");
    expect(wrapper.find(".bid-run-status__elapsed").exists()).toBe(false);
    expect(wrapper.find("[aria-current]").exists()).toBe(false);
    wrapper.unmount();
  });

  it.each(["completed", "blocked", "failed"] as const)("%s 终态保留中性概览，不再展示当前阶段与用时", async (status) => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ status, stage: "calling_model" }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.get(".fa-status-tag").text()).toBe(runStatusLabel(status));
    expect(wrapper.find(".bid-run-status__phase").exists()).toBe(false);
    expect(wrapper.find(".bid-run-status__elapsed").exists()).toBe(false);
    expect(wrapper.find(".bid-run-status__activity").exists()).toBe(false);
    expect(wrapper.findAll(".bid-run-process__step")).toHaveLength(0);
    expect(wrapper.find("[aria-current]").exists()).toBe(false);
    wrapper.unmount();
  });

  it("仅有已保存快照时显示解析结果入口，并把快照 ID 交给弹窗", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ status: "completed", stage: "completed", result: { snapshot_id: 7 } }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    const button = wrapper.findAll("button").find((item) => item.text().includes("解析结果"));
    expect(button).toBeDefined();
    await button?.trigger("click");
    expect(wrapper.emitted("open-results")).toEqual([[7]]);
    wrapper.unmount();
  });

  it("没有已保存快照时隐藏解析结果入口", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({
      data: { data: buildRun({ status: "running", result: null }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    expect(wrapper.text()).not.toContain("解析结果");
    wrapper.unmount();
  });

  it("卸载后清理计时器与轮询", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("KeepAlive 停用后不再轮询与计时", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mount(KeepAliveHost, {
      global: {
        plugins: [makeI18n()],
        stubs: { ElCard, ElButton, ElAlert, FaStatusTag: StatusTagStub },
        directives: { hasPerm: () => undefined },
      },
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    wrapper.vm.visible = false;
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(5000);

    expect(BidRunAPI.detail).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    wrapper.unmount();
  });

  it("运行中向父页面下发页面级遮罩状态：阶段 + 已完成阶段数 + 已用时长", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);

    const emissions = wrapper.emitted("mask-change") ?? [];
    const state = emissions.at(-1)?.[0] as MaskState;
    expect(state.active).toBe(true);
    expect(state.text).toContain("正在自动分析");
    expect(state.text).toContain("分批抽取应标事项");
    expect(state.text).toContain("已完成 5/8");
    expect(state.text).toContain("已用 02 分 00 秒");
    // 硬约束：遮罩文案不得出现百分比、预计完成时间与剩余时间。
    expect(state.text).not.toMatch(/%|预计|剩余|ETA/);
    wrapper.unmount();
  });

  it("没有运行时遮罩保持关闭，运行结束后遮罩撤下", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: null } } as never);
    const emptyWrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    const emptyState = (emptyWrapper.emitted("mask-change") ?? []).at(-1)?.[0] as MaskState;
    expect(emptyState.active).toBe(false);
    expect(emptyState.text).toBe("");
    emptyWrapper.unmount();

    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({
      data: { data: buildRun({ status: "completed", stage: "completed" }) },
    } as never);
    const wrapper = mountPanel();
    await vi.advanceTimersByTimeAsync(20);
    expect(((wrapper.emitted("mask-change") ?? []).at(-1)?.[0] as MaskState).active).toBe(true);

    // 轮询到终态后遮罩撤下
    await vi.advanceTimersByTimeAsync(1500);
    const state = (wrapper.emitted("mask-change") ?? []).at(-1)?.[0] as MaskState;
    expect(state.active).toBe(false);
    expect(state.text).toBe("");
    wrapper.unmount();
  });

  it("KeepAlive 重新激活后重新下发遮罩状态并恢复轮询", async () => {
    vi.mocked(BidRunAPI.latest).mockResolvedValue({ data: { data: buildRun() } } as never);
    vi.mocked(BidRunAPI.detail).mockResolvedValue({ data: { data: buildRun() } } as never);
    const wrapper = mount(KeepAliveHost, {
      global: {
        plugins: [makeI18n()],
        stubs: { ElCard, ElButton, ElAlert, FaStatusTag: StatusTagStub },
        directives: { hasPerm: () => undefined },
      },
    });
    await vi.advanceTimersByTimeAsync(20);
    const masks = wrapper.vm.masks as MaskState[];
    expect(masks.at(-1)?.active).toBe(true);

    wrapper.vm.visible = false;
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(BidRunAPI.detail).not.toHaveBeenCalled();

    wrapper.vm.visible = true;
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(20);
    // 重新激活：遮罩状态重新下发，轮询恢复。
    expect(masks.length).toBeGreaterThan(1);
    expect(masks.at(-1)?.active).toBe(true);
    expect(masks.at(-1)?.text).not.toMatch(/%|预计|剩余|ETA/);
    await vi.advanceTimersByTimeAsync(1500);
    expect(BidRunAPI.detail).toHaveBeenCalledWith(7);
    wrapper.unmount();
  });

  it("提交在途时切走页面：运行结果仍然落库，回到页面不会误判为「没有运行」", async () => {
    let latestRun: BidRunStatus | null = null;
    vi.mocked(BidRunAPI.latest).mockImplementation(async () => ({ data: { data: latestRun } }) as never);
    type SubmitResult = Awaited<ReturnType<typeof BidRunAPI.submit>>;
    let resolveSubmit!: (result: SubmitResult) => void;
    vi.mocked(BidRunAPI.submit).mockImplementation(() => new Promise<SubmitResult>((resolve) => { resolveSubmit = resolve; }));    const wrapper = mount(KeepAliveHost, {
      global: {
        plugins: [makeI18n()],
        stubs: { ElCard, ElButton, ElAlert, FaStatusTag: StatusTagStub },
        directives: { hasPerm: () => undefined },
      },
    });
    await vi.advanceTimersByTimeAsync(20);

    // 触发自动分析，POST 在途
    const submitButton = wrapper.findAll("button").find((item) => item.text().includes("自动分析"));
    await submitButton!.trigger("click");
    expect(BidRunAPI.submit).toHaveBeenCalled();

    // 提交在途时切走页面
    wrapper.vm.visible = false;
    await wrapper.vm.$nextTick();

    // 后端返回运行状态：即使页面已停用，运行状态也必须落库
    latestRun = buildRun();
    resolveSubmit({ data: { data: buildRun() } } as never);
    await vi.advanceTimersByTimeAsync(20);
    const masks = wrapper.vm.masks as MaskState[];
    expect(masks.at(-1)?.active).toBe(true);

    // 回到页面：遮罩仍然罩住工作区，分析按钮不会重新可点
    wrapper.vm.visible = true;
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(20);
    const panel = wrapper.findComponent(BidRunPanel);
    const autoButton = panel.findAll("button").find((item) => item.text().includes("自动分析"));
    expect(autoButton?.attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });
});
