import { describe, it, expect, beforeEach } from "vitest";
import {
  acquireWatch,
  releaseWatch,
  peekWatchHolder,
  resetWatchLock,
} from "../lib/watch-lock.mjs";

describe("watch-lock", () => {
  beforeEach(() => {
    resetWatchLock();
  });

  it("首次 acquire 成功", () => {
    const lock = acquireWatch("oc_a");
    expect(lock.ok).toBe(true);
    expect(peekWatchHolder()?.chatId).toBe("oc_a");
  });

  it("同进程第二次 acquire 返回 busy", () => {
    acquireWatch("oc_a");
    const lock = acquireWatch("oc_b");
    expect(lock.ok).toBe(false);
    expect(lock.busy?.chatId).toBe("oc_a");
  });

  it("release 后可再次 acquire", () => {
    acquireWatch("oc_a");
    releaseWatch("oc_a");
    expect(peekWatchHolder()).toBeNull();
    expect(acquireWatch("oc_b").ok).toBe(true);
  });
});
