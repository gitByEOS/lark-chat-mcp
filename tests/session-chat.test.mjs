import { describe, it, expect, vi, beforeEach } from "vitest";

const larkCliJson = vi.fn();

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  larkCliJson: (...args) => larkCliJson(...args),
}));

import {
  readSessionIdentity,
  isBotInChat,
  inviteBotToChat,
  ensureBotInChat,
  createSessionChat,
} from "../lib/session-chat.mjs";

describe("session-chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("readSessionIdentity 读 openId 与 appId", async () => {
    larkCliJson.mockResolvedValue({
      appId: "cli_bot",
      identities: { user: { openId: "ou_user" } },
    });
    await expect(readSessionIdentity()).resolves.toEqual({
      openId: "ou_user",
      appId: "cli_bot",
    });
  });

  it("isBotInChat 230002 返回 false", async () => {
    larkCliJson.mockRejectedValue(new Error("230002: Bot can NOT be out of the chat"));
    await expect(isBotInChat("oc_x")).resolves.toBe(false);
  });

  it("ensureBotInChat 不在群时拉 bot", async () => {
    larkCliJson
      .mockRejectedValueOnce(new Error("230002: Bot can NOT be out of the chat"))
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ data: { items: [] } });
    await ensureBotInChat("oc_x", "cli_bot");
    expect(larkCliJson.mock.calls[1][0]).toContain("chat.members");
    expect(larkCliJson.mock.calls[1][0]).toContain("create");
  });

  it("createSessionChat 建群带 users/bots 并校验入群", async () => {
    larkCliJson
      .mockResolvedValueOnce({
        appId: "cli_bot",
        identities: { user: { openId: "ou_user" } },
      })
      .mockResolvedValueOnce({ data: { chat_id: "oc_new" } })
      .mockResolvedValueOnce({ data: { items: [] } });

    const r = await createSessionChat({ name: "测试群" });
    expect(r).toEqual({ chatId: "oc_new", name: "测试群", botJoined: true });

    const createArgs = larkCliJson.mock.calls[1][0];
    expect(createArgs).toContain("+chat-create");
    expect(createArgs).toContain("--users");
    expect(createArgs).toContain("ou_user");
    expect(createArgs).toContain("--bots");
    expect(createArgs).toContain("cli_bot");
  });
});
