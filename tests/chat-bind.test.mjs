import { describe, it, expect, vi, beforeEach } from "vitest";

const larkCliJson = vi.fn();

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  larkCliJson: (...args) => larkCliJson(...args),
}));

import { resolveWatchChat } from "../lib/chat-bind.mjs";
import { bindChat } from "../lib/chat-bind.mjs";

describe("chat-bind resolveWatchChat", () => {
  const listener = {
    setChatId: vi.fn().mockResolvedValue(undefined),
  };
  const runtime = { chatId: "", as: "bot" };

  beforeEach(() => {
    vi.clearAllMocks();
    runtime.chatId = "";
  });

  it("已绑定群时 watch 可省略 chat_id", async () => {
    runtime.chatId = "oc_static";
    const id = await resolveWatchChat({ runtime, listener });
    expect(id).toBe("oc_static");
    expect(listener.setChatId).not.toHaveBeenCalled();
  });

  it("无群时抛错", async () => {
    await expect(resolveWatchChat({ runtime, listener })).rejects.toThrow("chat_id");
  });

  it("chat_id 绑定监听", async () => {
    const id = await resolveWatchChat({ chat_id: "oc_x", runtime, listener });
    expect(id).toBe("oc_x");
    expect(runtime.chatId).toBe("oc_x");
    expect(listener.setChatId).toHaveBeenCalledWith("oc_x");
  });
});

describe("chat-bind", () => {
  it("bindChat 写入 runtime、落盘 inbox 并启动 listener", async () => {
    const listener = { setChatId: vi.fn().mockResolvedValue(undefined) };
    const inbox = { bindPersist: vi.fn() };
    const runtime = { chatId: "" };
    await bindChat({ chatId: "oc_a", listener, runtime, inbox });
    expect(runtime.chatId).toBe("oc_a");
    expect(inbox.bindPersist).toHaveBeenCalledWith("oc_a");
    expect(listener.setChatId).toHaveBeenCalledWith("oc_a");
  });
});
