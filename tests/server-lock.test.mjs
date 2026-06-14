import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  acquireServerLock,
  releaseServerLock,
  isProcessAlive,
  readServerLock,
} from "../lib/server-lock.mjs";

describe("server-lock", () => {
  let lockPath;

  beforeEach(() => {
    lockPath = path.join(os.tmpdir(), `lark-lock-${process.pid}-${Date.now()}.json`);
    process.env.LARK_SERVER_LOCK = lockPath;
  });

  afterEach(() => {
    releaseServerLock(lockPath);
    delete process.env.LARK_SERVER_LOCK;
    try { fs.unlinkSync(lockPath); } catch { /* */ }
  });

  it("首次 acquire 成功", () => {
    const r = acquireServerLock({ server: "test" });
    expect(r.ok).toBe(true);
    expect(readServerLock(lockPath).pid).toBe(process.pid);
  });

  it("同机第二实例被拒绝", () => {
    acquireServerLock();
    const r = acquireServerLock();
    expect(r.ok).toBe(false);
    expect(r.holder.pid).toBe(process.pid);
  });

  it("release 后可再 acquire", () => {
    acquireServerLock();
    releaseServerLock(lockPath);
    expect(acquireServerLock().ok).toBe(true);
  });

  it("死进程锁会被清理", () => {
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999999 }));
    expect(isProcessAlive(999999999)).toBe(false);
    expect(acquireServerLock().ok).toBe(true);
  });
});
