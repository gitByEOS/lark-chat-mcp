import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildStreamingCard } from "../lib/card-render.mjs";

const larkCliJson = vi.fn();

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  larkCliJson: (...args) => larkCliJson(...args),
}));

import {
  handleProgressToolCall,
} from "../lib/progress-tool.mjs";
import { StreamSessions } from "../lib/stream-sessions.mjs";

function mockOpenSequence() {
  larkCliJson
    .mockResolvedValueOnce({ code: 0, data: { card_id: "card_prog" } })
    .mockResolvedValueOnce({ code: 0, data: { message_id: "om_prog" } });
}

describe("progress-tool", () => {
  const runtime = { chatId: "oc_x", as: "bot" };
  const streamSessions = new StreamSessions();
  const listener = { markSent: vi.fn() };

  beforeEach(() => {
    larkCliJson.mockReset();
    streamSessions.resetProgressForTest();
    streamSessions.streams?.clear?.();
    streamSessions.createdAt?.clear?.();
  });

  it("首步 step 开卡并持久化", async () => {
    mockOpenSequence();
    larkCliJson.mockResolvedValue({ code: 0 });

    const r = await handleProgressToolCall(
      { step: "✅ 创建 lib/progress-tool.mjs", reply_to: "om_user" },
      { runtime, streamSessions, listener },
    );

    expect(r.ok).toBe(true);
    expect(r.opened).toBe(true);
    expect(r.lineCount).toBe(1);
    expect(r.stream_id).toBeTruthy();
    expect(r.stream_id).not.toBe("card_prog");
    expect(listener.markSent).toHaveBeenCalledWith("om_prog");

    const persisted = streamSessions.readProgressSnapshot();
    expect(persisted?.card_id).toBe("card_prog");
    expect(persisted?.lines).toEqual(["✅ 创建 lib/progress-tool.mjs"]);
  });

  it("后续 step 自动 append", async () => {
    mockOpenSequence();
    larkCliJson.mockResolvedValue({ code: 0 });

    await handleProgressToolCall(
      { step: "step-1" },
      { runtime, streamSessions, listener },
    );
    const r = await handleProgressToolCall(
      { step: "step-2", footer: "编码中" },
      { runtime, streamSessions, listener },
    );

    expect(r.lineCount).toBe(2);
    expect(r.text).toContain("step-1");
    expect(r.text).toContain("step-2");
    expect(streamSessions.readProgressSnapshot()?.lines).toHaveLength(2);
  });

  it("done=true 关闭并清活跃会话", async () => {
    mockOpenSequence();
    larkCliJson.mockResolvedValue({ code: 0 });

    await handleProgressToolCall({ step: "a" }, { runtime, streamSessions, listener });
    const r = await handleProgressToolCall(
      { done: true, step: "完成", footer: "done" },
      { runtime, streamSessions, listener },
    );

    expect(r.closed).toBe(true);
    expect(r.text).toContain("完成");
    expect(streamSessions.readProgressSnapshot()).toBeNull();

    const putCalls = larkCliJson.mock.calls.filter((c) => c[0]?.[0] === "api" && c[0]?.[1] === "PUT");
    const lastPut = putCalls[putCalls.length - 1];
    const dataIdx = lastPut[0].indexOf("--data");
    const payload = JSON.parse(lastPut[0][dataIdx + 1]);
    const card = JSON.parse(payload.card.data);
    expect(card.config.streaming_mode).toBe(false);
  });

  it("可沿用 watch 返回的 stream_id", async () => {
    larkCliJson.mockResolvedValue({ code: 0 });
    const { CardStream } = await import("../lib/card-stream.mjs");
    const stream = new CardStream({
      cardId: "card_ack",
      messageId: "om_ack",
      chatId: "oc_x",
      as: "bot",
    });
    stream.text = "收到，开始处理…";
    streamSessions.set(stream);

    const r = await handleProgressToolCall(
      { stream_id: stream.streamId, step: "✅ step-1" },
      { runtime, streamSessions, listener },
    );

    expect(r.lineCount).toBe(2);
    expect(r.text).toContain("收到，开始处理");
    expect(r.text).toContain("step-1");
  });
});
