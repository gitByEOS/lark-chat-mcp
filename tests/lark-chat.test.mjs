import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseMessageText, splitText } from "../lib/lark-im.mjs";
import { buildWakePrompt, buildWatchResponse, buildHelperStatus } from "../lib/protocol.mjs";
import { LarkInbox } from "../lib/inbox.mjs";

describe("lark-im", () => {
  it("parseMessageText", () => {
    expect(parseMessageText('{"text":"hi"}', "text")).toBe("hi");
  });

  it("splitText chunks long messages", () => {
    const parts = splitText("a".repeat(9000), 4000);
    expect(parts.length).toBe(3);
    expect(parts.join("")).toBe("a".repeat(9000));
  });
});

describe("protocol", () => {
  it("buildWakePrompt includes user text", () => {
    const p = buildWakePrompt({ senderName: "me", id: "om_1", text: "你好" });
    expect(p).toContain("你好");
    expect(p).toContain("lark_chat_send");
  });

  it("buildWatchResponse reports pending backlog", () => {
    const r = buildWatchResponse({ id: "om_1", text: "a" }, { pendingRemaining: 2 });
    expect(r.continue).toBe(true);
    expect(r.pendingRemaining).toBe(2);
    expect(r.hint).toContain("2");
  });

  it("buildHelperStatus exposes inbox peek", () => {
    const inbox = new LarkInbox();
    inbox.push({ id: "om_5", eventId: "ev_5", text: "peek", senderName: "u" });
    const s = buildHelperStatus({ config: { chatId: "oc_x", as: "bot" }, inbox, listener: {} });
    expect(s.inboxPending).toBe(1);
    expect(s.inboxPeek?.text).toBe("peek");
  });

  it("help payload documents v0.3 loop", async () => {
    const { buildHelpPayload } = await import("../lib/help.mjs");
    const help = buildHelpPayload();
    expect(help.version).toBe("0.3.0");
    expect(help.tools.lark_chat_help).toBeTruthy();
    expect(help.loop.some((s) => s.includes("continue=true"))).toBe(true);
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
});
