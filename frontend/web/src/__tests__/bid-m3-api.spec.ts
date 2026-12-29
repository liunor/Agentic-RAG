import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("@utils", () => ({ request }));
import API from "@/api/module_bid/m3";

beforeEach(() => { request.mockReset(); request.mockResolvedValue({ data: { data: null } }); });

describe("M3 response contract", () => {
  it("reads task-scoped workspace, progress and JSON events with an encoded ID and cursor", () => {
    API.workspace("task/1");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/workspace", method: "get" }));
    API.progress("task/1");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/progress", method: "get" }));
    API.events("task/1", 12);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/events", params: { after: 12 }, method: "get" }));
  });

  it("reads and creates the target response outline with the version and the optional user outline", () => {
    API.readOutline("task/1");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/outline", method: "get" }));
    API.createOutline("task/1", { version: 8, user_outline: "1 施工组织设计" });
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({
      url: "/bid/m3/tasks/task%2F1/outline",
      method: "post",
      data: { version: 8, user_outline: "1 施工组织设计" },
      showSuccessMessage: false,
    }));
  });

  it("authorizes the round scope exactly once through a single task-level endpoint", () => {
    const body = {
      version: 8,
      confirmation_version: 1,
      outline_node_ids: ["node-1"],
      mapping_ids: ["map-1"],
      input_blocks: [1, 2],
      exclusions: [{ block: 3, kind: "not_analyzed" as const, reason: "not analyzed" }],
      material_policy: { mode: "auto_recommend" as const, chapter_ids: [], versions: [] },
    };
    API.confirmScope("task/1", body);
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      url: "/bid/m3/tasks/task%2F1/scope",
      method: "post",
      data: body,
      showSuccessMessage: false,
    }));
  });

  it("reads the unified exception queue and records a disposition on one exception", () => {
    API.readExceptions("task/1");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/exceptions", method: "get" }));
    const body = { version: 9, disposition: "resolved" as const, disposition_basis: "已按合同第 3.2 条确认" };
    API.disposeException("task/1", "exc/1", body);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/exceptions/exc%2F1", method: "put", data: body }));
  });

  it("posts multipart DOCX with an idempotency header and no legacy mode", () => {
    const file = new File(["docx"], "sample.docx");
    API.createTask(file, "retry-stable-key");
    const config = request.mock.calls[0]?.[0];
    expect(config.url).toBe("/bid/m3/tasks");
    expect(config.headers["Idempotency-Key"]).toBe("retry-stable-key");
    expect(config.data.get("file")).toBe(file);
    expect([...config.data.keys()]).toEqual(["file"]);
    expect(config.showSuccessMessage).toBe(false);
  });

  it("reads material candidates and keeps the fill ID in the path", () => {
    API.materialCandidates("t");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t/materials/candidates", method: "get" }));
    const body = { version: 7, value: "verified value", basis: "checked evidence", source_kind: "manual" as const };
    API.fill("task/1", "fill/1", body);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/task%2F1/fills/fill%2F1", method: "put", data: body }));
  });

  it("binds review and disposition to a revision and downloads a raw Blob", () => {
    API.review("t", 12);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t/reviews/12", method: "get" }));
    API.runReview("t", { version: 13, artifact_id: "a", revision: 12, artifact_hash: "h" });
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t/reviews/run", method: "post" }));
    const body = { version: 13, disposition: "resolved" as const, disposition_basis: "verified" };
    API.disposeFinding("t", 12, "f/1", body);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t/reviews/12/findings/f%2F1", data: body, method: "put" }));
    API.download("t", 12, "file/1");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t/artifacts/12/file%2F1", responseType: "blob", method: "get", showErrorMessage: false }));
    API.remove("t", { version: 14 });
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks/t", method: "delete", data: { version: 14 } }));
  });

  it("lists owner-scoped response tasks for the task selector", () => {
    API.listTasks(50);
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ url: "/bid/m3/tasks", method: "get", params: { limit: 50 }, showErrorMessage: false }));
  });
});
