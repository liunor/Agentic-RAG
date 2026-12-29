import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const view = readFileSync(
  resolve(process.cwd(), "src/views/module_knowledge/material/index.vue"),
  "utf-8",
);

describe("knowledge base deletion entry", () => {
  it("shows a visible danger button and explains the irreversible cascade", () => {
    expect(view).toContain('type="danger"');
    expect(view).toContain("@click=\"handleDeleteBase(base)\"");
    expect(view).toContain("永久删除其中的文档原件、问答对、切片、向量索引及相关配置");
  });

  it("calls the existing delete API after confirmation", () => {
    expect(view).toContain("await BaseAPI.delete([base.id])");
    expect(view).toContain("await loadBases()");
    expect(view).not.toContain('<ElDropdownItem command="delete">');
  });
});
