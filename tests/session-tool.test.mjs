import { describe, it, expect, vi, beforeEach } from "vitest";

const larkCliJson = vi.fn();

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  larkCliJson: (...args) => larkCliJson(...args),
}));

import { handleSessionToolCall } from "../lib/session-tool.mjs";

describe("session-tool", () => {
  const listener = { setChatId: vi.fn().mockResolvedValue(undefined) };
  const runtime = { chatId: "", as: "bot" };
  const inbox = { bindPersist: vi.fn() };
  const ctx = { listener, runtime, inbox };

  beforeEach(() => {
    vi.clearAllMocks();
    runtime.chatId = "";
  });

  it("list 调飞书 chat-list", async () => {
    larkCliJson.mockResolvedValue({
      data: { chats: [{ chat_id: "oc_1", name: "任务A" }] },
    });
    const r = await handleSessionToolCall({ action: "list" }, ctx);
    expect(r.count).toBe(1);
    expect(larkCliJson.mock.calls[0][0]).toContain("+chat-list");
    expect(larkCliJson.mock.calls[0][0]).toContain("--as");
    expect(larkCliJson.mock.calls[0][0]).toContain("bot");
  });

  it("find 调飞书 chat-search", async () => {
    larkCliJson.mockResolvedValue({
      data: { chats: [{ chat_id: "oc_2", name: "任务B" }] },
    });
    const r = await handleSessionToolCall({ action: "find", query: "任务" }, ctx);
    expect(r.chats[0].chatId).toBe("oc_2");
  });

  it("create 建群并绑定 chat_id", async () => {
    larkCliJson
      .mockResolvedValueOnce({
        appId: "cli_bot",
        identities: { user: { openId: "ou_user" } },
      })
      .mockResolvedValueOnce({ data: { chat_id: "oc_new" } })
      .mockResolvedValueOnce({ data: { items: [] } });
    const r = await handleSessionToolCall({
      action: "create",
      name: "我的任务",
    }, ctx);
    expect(r.chatId).toBe("oc_new");
    expect(r.botJoined).toBe(true);
    expect(runtime.chatId).toBe("oc_new");
    expect(listener.setChatId).toHaveBeenCalledWith("oc_new");
    expect(inbox.bindPersist).toHaveBeenCalledWith("oc_new");
  });
});
