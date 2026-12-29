import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RegulationMessageItem from "@/views/module_knowledge/regulation_search/components/RegulationMessageItem.vue";
import type { RegulationMessage } from "@/api/module_knowledge/regulation_search";

const message: RegulationMessage = {
  id: "m1",
  role: "assistant",
  content: "制度规定 [1]。",
  status: "completed",
  citations: [
    {
      chunk_id: "c1",
      kb_id: 1,
      source_type: "material",
      quote: "制度原文",
      source_file: "https://example.test/a.docx",
      page: 2,
      images: [
        {
          asset_id: "img1",
          file_url: "https://example.test/a.png",
          description: "制度附件",
        },
      ],
    },
  ],
  attachments: [
    {
      asset_id: "img1",
      file_url: "https://example.test/a.png",
      description: "制度附件",
    },
  ],
  degraded: false,
};

const passthrough = { template: "<div><slot /></div>" };

function mountItem(currentMessage = message) {
  return mount(RegulationMessageItem, {
    props: {
      message: currentMessage,
      process: {
        stages: ["understanding", "retrieving", "composing", "verifying"],
        evidenceCount: 3,
        candidateCount: 8,
        retrievalQuery: "印章使用审批流程",
      },
    },
    global: {
      stubs: {
        FaSvgIcon: true,
        ElImage: true,
        ElTag: passthrough,
        ElButton: passthrough,
        ElLink: { props: ["href"], template: '<a :href="href"><slot /></a>' },
        ElAlert: passthrough,
      },
    },
  });
}

describe("制度检索消息展示", () => {
  it("展示检索与分析过程和文字依据", async () => {
    const wrapper = mountItem();
    const text = wrapper.text();

    expect(text).toContain("检索过程");
    expect(text).toContain("理解问题");
    expect(text).toContain("检索制度");
    expect(text).toContain("整理回答");
    expect(text).toContain("核对依据");
    expect(text).toContain("检索命中 8 条，核对选用 3 条依据");
    expect(text).toContain("引用校验通过");
    expect(text).toContain("相关依据（1 条）");
    expect(text).toContain("制度原文");
    expect(text).toContain("第 2 页");
    expect(text).toContain("a.docx");
    expect(text).not.toContain("打开原件");
    expect(wrapper.html()).not.toContain("https://example.test");
    expect(wrapper.find(".rs-thinking").exists()).toBe(false);
    await wrapper.setProps({ thinking: "先核对用印条款" });
    expect(wrapper.get(".rs-thinking").text()).toContain("先核对用印条款");
    expect(wrapper.get(".rs-process .rs-search-notes").text()).toContain("印章使用审批流程");
    expect(wrapper.get(".rs-process").attributes("open")).toBeDefined();
  });

  it("点击编号时展开并定位本条回答中的对应依据", async () => {
    const wrapper = mountItem({
      ...message,
      content: "第一条 [1]，第二条 [2]，无对应依据 [3]。",
      citations: [
        message.citations[0]!,
        { ...message.citations[0]!, chunk_id: "c2", quote: "第二条制度原文" },
      ],
    });

    expect(wrapper.find('[data-cite="3"]').exists()).toBe(false);
    await wrapper.get('[data-cite="2"]').trigger("click");
    expect((wrapper.get(".rs-citations").element as HTMLDetailsElement).open).toBe(true);
    expect(wrapper.get(".rs-citation.is-selected").text()).toContain("第二条制度原文");
  });
});
