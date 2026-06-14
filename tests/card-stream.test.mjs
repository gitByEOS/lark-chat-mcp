import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildStreamingCard } from "../lib/card-render.mjs";

const larkCliJson = vi.fn();

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  larkCliJson: (...args) => larkCliJson(...args),
}));

import { CardStream } from "../lib/card-stream.mjs";
import { handleStreamToolCall } from "../lib/stream-tool.mjs";
import { StreamSessions } from "../lib/stream-sessions.mjs";

describe("CardStream 失败路径", () => {
  beforeEach(() => {
    larkCliJson.mockReset();
  });

  it("sendCardUpdate 重试耗尽后抛错", async () => {
    larkCliJson.mockRejectedValue(new Error("cardkit update failed"));
    const stream = new CardStream({
      cardId: "card_1",
      messageId: "om_1",
      chatId: "oc_x",
      as: "bot",
    });
    await expect(stream.sendCardUpdate(buildStreamingCard("x"), 1))
      .rejects.toThrow("cardkit update failed");
    expect(larkCliJson).toHaveBeenCalledTimes(3);
  });

  it("append 走元素流式更新 API", async () => {
    larkCliJson.mockResolvedValue({ code: 0 });
    const stream = new CardStream({
      cardId: "card_1",
      messageId: "om_1",
      chatId: "oc_x",
      as: "bot",
    });
    stream.update("hello");
    await stream.flushNow();
    const call = larkCliJson.mock.calls[0][0];
    expect(call[1]).toBe("PUT");
    expect(call[2]).toContain("/elements/body_md/content");
    expect(JSON.parse(call[call.indexOf("--data") + 1]).content).toBe("hello");
  });

  it("首次 footer 走整卡同步", async () => {
    larkCliJson.mockResolvedValue({ code: 0 });
    const stream = new CardStream({
      cardId: "card_1",
      messageId: "om_1",
      chatId: "oc_x",
      as: "bot",
    });
    stream.update("正文", { footer: "编码中" });
    await stream.flushNow();
    const putCard = larkCliJson.mock.calls.find((c) => c[0]?.[2]?.endsWith(`/cards/card_1`));
    expect(putCard).toBeTruthy();
    const payload = JSON.parse(putCard[0][putCard[0].indexOf("--data") + 1]);
    const card = JSON.parse(payload.card.data);
    expect(card.body.elements.some((e) => e.element_id === "footer_md")).toBe(true);
  });

  it("progress appendLine 按行累积", async () => {
    larkCliJson.mockResolvedValue({ code: 0 });
    const stream = new CardStream({
      cardId: "card_1",
      messageId: "om_1",
      chatId: "oc_x",
      as: "bot",
    });
    stream.text = "收到，开始处理…";
    stream.adoptProgressFromText();
    await stream.appendLine("step-1");
    expect(stream.lines).toEqual(["收到，开始处理…", "step-1"]);
    expect(stream.text).toContain("step-1");
  });

  it("append flush 失败向上抛", async () => {
    larkCliJson.mockRejectedValue(new Error("network down"));
    const stream = new CardStream({
      cardId: "card_1",
      messageId: "om_1",
      chatId: "oc_x",
      as: "bot",
    });
    const streamSessions = new StreamSessions();
    streamSessions.set(stream);
    const listener = { markSent: vi.fn() };

    await expect(handleStreamToolCall(
      { action: "append", stream_id: stream.streamId, text: "hello" },
      { runtime: { chatId: "oc_x", as: "bot" }, streamSessions, listener },
    )).rejects.toThrow("network down");
  });

});
