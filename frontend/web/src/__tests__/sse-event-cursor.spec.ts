import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@utils/auth", () => ({ Auth: { getAccessToken: () => "" } }));

describe("SSE event cursor", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("parses LF-delimited named events and forwards the replay id", async () => {
    const { createSSEClient } = await import("@/utils/sse");
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('id: 17\nevent: progress\ndata: {"status":"running"}\n\n'));
          controller.close();
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const received = vi.fn();
    const client = createSSEClient({ url: "http://localhost/api/v1/bid/m3/events?after=0", onEvent: received });

    await vi.waitFor(() => expect(received).toHaveBeenCalledWith("progress", '{"status":"running"}', "17"));
    client.disconnect();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toContain("after=0");
  });

  it("retries a GET subscription after a temporary HTTP error", async () => {
    const { createSSEClient } = await import("@/utils/sse");
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ status: 503, ok: false });
    vi.stubGlobal("fetch", fetchMock);
    const client = createSSEClient({ url: "/api/v1/events", onEvent: vi.fn() });

    try {
      await vi.advanceTimersByTimeAsync(2000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      client.disconnect();
    }
  });

  it("reports a POST error without submitting the question again", async () => {
    const { createSSEClient } = await import("@/utils/sse");
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      status: 503,
      ok: false,
      json: async () => ({ msg: "服务暂不可用" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const onFatal = vi.fn();
    const client = createSSEClient({
      url: "/api/v1/ask",
      onEvent: vi.fn(),
      onFatal,
      method: "POST",
      body: { question: "如何报销？" },
      reconnect: false,
    });

    try {
      await vi.advanceTimersByTimeAsync(5000);
      expect(onFatal).toHaveBeenCalledWith("服务暂不可用");
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      client.disconnect();
    }
  });
});
