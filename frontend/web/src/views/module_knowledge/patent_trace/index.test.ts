import { mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import ElementPlus from "element-plus";
import { runs } from "../patent";
import Trace from "./index.vue";

afterEach(() => {
  runs.value = [];
  vi.restoreAllMocks();
});

it("只链接生成阶段已有的证据，并从入选事实定位到命中原文", async () => {
  const content = "门票为160元。";
  const query = "门票";
  const leaf = {
    id: "leaf",
    title: "票价",
    source: "公告",
    text: content + "仅限当日。",
    embed: [],
    llm: [],
    cosine: 0.8,
    rrf: 0.02,
  };
  const fact = {
    content,
    node: leaf.id,
    source: leaf.source,
    kind: "price",
    selected: true,
    similarity: 0.8,
    density: 0.2,
    alpha: 0.65,
    beta: 0.35,
    score: 0.59,
    method: "embedding",
  };
  runs.value = [
    {
      question: query,
      answer: content + "[F1][F9]",
      traced: true,
      elapsed: 10,
      events: [
        {
          stage: "retrieval",
          query,
          task: 1,
          round: 1,
          groups: [
            {
              parent: "P",
              leaves: [leaf],
              candidates: [fact],
              threshold: 1,
              reason: "已折叠",
              folded: true,
              summary: "购票说明",
            },
          ],
        },
        { stage: "gate", query, task: 1, score: 0.8, band: "high", low: 0.55, high: 0.75 },
        {
          stage: "generation",
          query,
          items: [{ id: "F1", type: "key_fact", node: leaf.id, text: content }],
        },
      ],
    },
  ];
  const scroll = vi.fn();

  const wrapper = mount(Trace, {
    attachTo: document.body,
    global: { plugins: [ElementPlus], mocks: { $route: { path: "/patent/trace" } } },
  });
  try {
    for (const selector of ["#proof-F1", "#leaf-0-0-leaf"]) {
      Object.assign(wrapper.get(selector).element, { scrollIntoView: scroll, animate: vi.fn() });
    }
    expect(wrapper.findAll(".answer button")).toHaveLength(1);
    expect(wrapper.get("mark").text()).toBe(content);
    expect(wrapper.get(".scale").text()).toContain("模糊");
    const evidence = wrapper.get("#proof-F1").element.closest("details")!;
    evidence.open = false;
    await wrapper.get(".answer button").trigger("click");
    expect(evidence.open).toBe(true);
    await wrapper.get(".pair button").trigger("click");
    expect(wrapper.get("#leaf-0-0-leaf").attributes("open")).toBeDefined();
    expect(scroll).toHaveBeenCalledTimes(2);
  } finally {
    wrapper.unmount();
  }
});
