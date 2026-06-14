import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseMessageText, eventToUserMessage } from "../lib/lark-im.mjs";
import { buildWakePrompt, buildWatchResponse, buildHelperStatus, buildHelpPayload, VERSION } from "../lib/protocol.mjs";
import { buildStreamingCard } from "../lib/card-render.mjs";
import { LarkInbox } from "../lib/inbox.mjs";
import { LarkListener } from "../lib/listener.mjs";

describe("config", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    vi.resetModules();
  });

  it("resolveChatId 读取 runtime.chatId", async () => {
    const { resolveChatId } = await import("../lib/config.mjs");
    expect(resolveChatId({ chatId: "oc_default", as: "bot" })).toBe("oc_default");
  });

  it("resolveChatId 未绑定时抛错", async () => {
    const { resolveChatId } = await import("../lib/config.mjs");
    expect(() => resolveChatId({ chatId: "" })).toThrow("尚未绑定群");
  });

  it("getConfig 固定 as=bot", async () => {
    const orig = process.env.LARK_AS;
    process.env.LARK_AS = "user";
    vi.resetModules();
    const { getConfig, LARK_AS } = await import("../lib/config.mjs");
    expect(getConfig().as).toBe("bot");
    expect(LARK_AS).toBe("bot");
    process.env.LARK_AS = orig;
    vi.resetModules();
  });
});

describe("lark-im", () => {
  it("parseMessageText", () => {
    expect(parseMessageText('{"text":"hi"}', "text")).toBe("hi");
  });

  it("eventToUserMessage", () => {
    const msg = eventToUserMessage({
      message_id: "om_1",
      event_id: "ev_1",
      chat_id: "oc_x",
      sender_id: "ou_x",
      content: '{"text":"hi"}',
      message_type: "text",
    });
    expect(msg.text).toBe("hi");
    expect(msg.id).toBe("om_1");
  });
});

describe("protocol", () => {
  it("buildWakePrompt 引导流式回复", () => {
    const p = buildWakePrompt(
      { senderName: "me", id: "om_1", text: "你好" },
      { ackStream: { stream_id: "sid_1" } },
    );
    expect(p).toContain("你好");
    expect(p).toContain("lark_chat_stream");
    expect(p).toContain("sid_1");
    expect(p).not.toContain("lark_chat_send");
  });

  it("buildWakePrompt 无 ackStream 时抛错", () => {
    expect(() => buildWakePrompt({ senderName: "me", id: "om_1", text: "你好" }))
      .toThrow("ackStream.stream_id");
  });

  it("buildWatchResponse reports pending backlog", () => {
    const r = buildWatchResponse(
      { id: "om_1", text: "a" },
      { pendingRemaining: 2, ackStream: { stream_id: "sid_1" } },
    );
    expect(r.continue).toBe(true);
    expect(r.pendingRemaining).toBe(2);
    expect(r.hint).toContain("2");
  });

  it("buildHelperStatus exposes inbox peek", () => {
    const inbox = new LarkInbox();
    inbox.push({ id: "om_5", eventId: "ev_5", text: "peek", senderName: "u" });
    const listener = { state: "listening", lastEventAt: "2026-01-01T00:00:00.000Z" };
    const s = buildHelperStatus({ runtime: { chatId: "oc_x", as: "bot" }, inbox, listener });
    expect(s.inboxPending).toBe(1);
    expect(s.inboxPeek?.text).toBe("peek");
    expect(s.listening).toBe(true);
    expect(s.listenerState).toBe("listening");
    expect(s.lastEventAt).toBe("2026-01-01T00:00:00.000Z");
    expect(s.replyMode).toBeUndefined();
  });

  it("buildHelperStatus listening=false when reconnecting", () => {
    const s = buildHelperStatus({
      runtime: { chatId: "oc_x", as: "bot" },
      inbox: new LarkInbox(),
      listener: { state: "reconnecting" },
    });
    expect(s.listening).toBe(false);
    expect(s.listenerState).toBe("reconnecting");
  });
});

describe("listener", () => {
  it("state is stopped before start", () => {
    const listener = new LarkListener({ chatId: "oc_x", inbox: new LarkInbox() });
    expect(listener.state).toBe("stopped");
  });

  it("markSent expires outbound ids", () => {
    const listener = new LarkListener({ chatId: "oc_x", inbox: new LarkInbox() });
    const now = Date.now();
    listener._ourMessageIds.set("om_old", now - 6 * 60 * 1000);
    listener.markSent("om_new");
    expect(listener._ourMessageIds.has("om_old")).toBe(false);
    expect(listener._ourMessageIds.has("om_new")).toBe(true);
  });
});

describe("card-render", () => {
  it("buildStreamingCard sets streaming_mode", () => {
    const card = buildStreamingCard("hello", { streaming: true });
    expect(card.schema).toBe("2.0");
    expect(card.config.streaming_mode).toBe(true);
    expect(card.config.streaming_config?.print_strategy).toBe("delay");
    expect(card.body.elements[0].element_id).toBe("body_md");
  });

  it("close 保留 footer 元素", () => {
    const card = buildStreamingCard("done", { streaming: false, footer: "完成" });
    expect(card.config.streaming_mode).toBe(false);
    expect(card.body.elements).toHaveLength(2);
    expect(card.body.elements[1].element_id).toBe("footer_md");
    expect(card.body.elements[1].content).toBe("完成");
    expect(card.body.elements[1].text_size).toBe("notation");
  });

  it("prepareCardContent 规范化代码块", async () => {
    const { prepareCardContent } = await import("../lib/card-render.mjs");
    const raw = "说明\n   ```js\nconst x = 1\n```  \n";
    expect(prepareCardContent(raw)).toBe("说明\n```js\nconst x = 1\n```\n");
  });

  it("normalizeCardImages 降级 URL 图片", async () => {
    const { normalizeCardImages } = await import("../lib/card-render.mjs");
    expect(normalizeCardImages("![图](https://x.com/a.png)"))
      .toBe("图（图片需 image_key，不支持 URL）");
    expect(normalizeCardImages("![x](img_v3_abc)")).toBe("![x](img_v3_abc)");
  });

  it("stripMarkdownForSummary 去掉标记", async () => {
    const { stripMarkdownForSummary } = await import("../lib/card-render.mjs");
    expect(stripMarkdownForSummary("## 标题\n**粗体**")).toBe("标题 粗体");
  });
});

describe("help", () => {
  it("guide payload documents session mode", () => {
    const guide = buildHelpPayload();
    expect(guide.version).toBe(VERSION);
    expect(guide.mode).toBe("single-session");
    expect(guide.tools.lark_chat_session).toBeTruthy();
    expect(guide.tools.lark_chat_stream).toBeTruthy();
    expect(guide.session.identity).toContain("bot");
    expect(guide.loop.some((s) => s.includes("session"))).toBe(true);
  });
});

describe("inbox", () => {
  it("dedupes by event id", () => {
    const inbox = new LarkInbox();
    const msg = { id: "om_1", eventId: "ev_1", text: "a", senderName: "u" };
    expect(inbox.push(msg)).toBe(true);
    expect(inbox.push(msg)).toBe(false);
    expect(inbox.pendingCount()).toBe(1);
  });

  it("wait returns queued message immediately", async () => {
    const inbox = new LarkInbox();
    inbox.push({ id: "om_2", eventId: "ev_2", text: "b", senderName: "u" });
    const got = await inbox.wait(100);
    expect(got.text).toBe("b");
  });

  it("persists and restores pending queue", () => {
    const file = path.join(os.tmpdir(), `lark-inbox-test-${Date.now()}.json`);
    const inbox1 = new LarkInbox({ persistPath: file });
    inbox1.push({ id: "om_3", eventId: "ev_3", text: "c", senderName: "u" });
    inbox1.push({ id: "om_4", eventId: "ev_4", text: "d", senderName: "u" });
    expect(inbox1.pendingCount()).toBe(2);

    const inbox2 = new LarkInbox({ persistPath: file });
    expect(inbox2.pendingCount()).toBe(2);
    expect(inbox2.peek().text).toBe("c");
    fs.unlinkSync(file);
  });

  it("bindPersist 切换群时恢复落盘队列", () => {
    const chatId = "oc_testbind";
    const file = path.join(os.homedir(), ".lark-chat-mcp", "inbox-oc_testbind.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      seenIds: ["ev_bind"],
      history: [],
      pending: [{ id: "om_bind", eventId: "ev_bind", text: "restored", senderName: "u" }],
    }));

    const inbox = new LarkInbox();
    inbox.bindPersist(chatId);
    expect(inbox.pendingCount()).toBe(1);
    expect(inbox.peek().text).toBe("restored");
    fs.unlinkSync(file);
  });
});
