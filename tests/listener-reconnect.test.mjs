import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const consumers = [];

vi.mock("../lib/lark-cli-runner.mjs", () => ({
  spawnLarkCliStream: vi.fn((args, handlers) => {
    const consumer = {
      child: { stdin: { write: vi.fn() } },
      handlers,
      stop: vi.fn(),
      close(code) {
        handlers.onClose?.(code);
      },
    };
    consumers.push(consumer);
    return consumer;
  }),
}));

import { LarkListener } from "../lib/listener.mjs";
import { LarkInbox } from "../lib/inbox.mjs";
import { spawnLarkCliStream } from "../lib/lark-cli-runner.mjs";

describe("listener reconnect", () => {
  beforeEach(() => {
    consumers.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("onClose 进入 reconnecting，3s 后重连", async () => {
    const listener = new LarkListener({ chatId: "oc_x", inbox: new LarkInbox() });
    await listener.start();
    expect(listener.state).toBe("listening");
    expect(spawnLarkCliStream).toHaveBeenCalledTimes(1);

    consumers[0].close(1);
    expect(listener.state).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync(3000);
    expect(spawnLarkCliStream).toHaveBeenCalledTimes(2);
    expect(listener.state).toBe("listening");

    listener.stop();
    expect(listener.state).toBe("stopped");
  });

  it("stop 后 onClose 不再重连", async () => {
    const listener = new LarkListener({ chatId: "oc_x", inbox: new LarkInbox() });
    await listener.start();
    listener.stop();
    consumers[0].close(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(spawnLarkCliStream).toHaveBeenCalledTimes(1);
  });

  it("切换 chat_id 不因旧 onClose 多开 consumer", async () => {
    const listener = new LarkListener({ chatId: "oc_a", inbox: new LarkInbox() });
    await listener.start();
    expect(spawnLarkCliStream).toHaveBeenCalledTimes(1);

    const switchPromise = listener.setChatId("oc_b");
    consumers[0].close(1);
    await switchPromise;
    await vi.advanceTimersByTimeAsync(3000);

    expect(spawnLarkCliStream).toHaveBeenCalledTimes(2);
    listener.stop();
  });
});
