import { beforeEach, describe, expect, it, vi } from "vitest";
import ParseAPI, { type ParsePreviewResult } from "@/api/module_knowledge/parse";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));
vi.mock("@utils", () => ({ request: requestMock }));

describe("knowledge PDF OCR preview contract", () => {
  beforeEach(() => requestMock.mockClear());

  it("allows OCR metadata to be absent for older backend responses", () => {
    const preview: ParsePreviewResult = {
      file_name: "legacy.pdf",
      format: "pdf",
      page_count: 1,
      char_count: 0,
      max_chars: 1000,
      overlap_ratio: 0,
      chunks: [],
    };

    expect(preview.ocr_page_numbers).toBeUndefined();
    expect(preview.ocr_failed_pages).toBeUndefined();
  });

  it("gives OCR PDF preview enough time without changing shared request defaults", () => {
    const body = new FormData();
    body.append("file", new File(["pdf"], "scan.pdf", { type: "application/pdf" }));

    ParseAPI.preview(body);

    expect(requestMock).toHaveBeenCalledWith({
      url: "/knowledge/parse/preview",
      method: "post",
      data: body,
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 180000,
      showErrorMessage: false,
    });
  });
});
