import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import KnowledgeText from "@/views/module_knowledge/components/KnowledgeText.vue";

describe("knowledge table display", () => {
  it("renders Markdown tables", () => {
    const view = mount(KnowledgeText, {
      props: { content: "| 项目 | 责任人 |\n| --- | --- |\n| 验收 | 项目经理 |" },
    });
    expect(view.get("th").text()).toBe("项目");
    expect(view.get("td").text()).toBe("验收");
  });

  it("renders a clipped HTML table after a heading and sanitizes the markup", () => {
    const view = mount(KnowledgeText, {
      props: { content: '运维工作表\n<table><tr><td onclick="alert(1)">实施<td>测试' },
    });
    expect(view.get("p").text()).toBe("运维工作表");
    expect(view.findAll("td").map((cell) => cell.text())).toEqual(["实施", "测试"]);
    expect(view.get("td").attributes("onclick")).toBeUndefined();
  });

  it("wraps orphan cells from a later slice", () => {
    const view = mount(KnowledgeText, {
      props: { content: "运维工作表 </td><td>部署</td></tr>" },
    });
    expect(view.get("p").text()).toBe("运维工作表");
    expect(view.get("table").text()).toBe("部署");
  });
});
