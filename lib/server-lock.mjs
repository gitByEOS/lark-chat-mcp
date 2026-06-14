/**
 * 全机单 MCP 进程锁（防止多 server.mjs 抢飞书事件）
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function resolveServerLockPath() {
  const custom = (process.env.LARK_SERVER_LOCK || "").trim();
  if (custom) return custom;
  return path.join(os.homedir(), ".lark-chat-mcp", "server.lock");
}

export function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch {
    return false;
  }
}

export function readServerLock(lockPath = resolveServerLockPath()) {
  try {
    return JSON.parse(fs.readFileSync(lockPath, "utf8"));
  } catch {
    return null;
  }
}

function writeLock(lockPath, payload) {
  fs.writeFileSync(lockPath, `${JSON.stringify(payload)}\n`, { flag: "wx" });
}

function removeStaleLock(lockPath) {
  const holder = readServerLock(lockPath);
  if (!holder) {
    try { fs.unlinkSync(lockPath); } catch { /* 无锁 */ }
    return;
  }
  if (!isProcessAlive(holder.pid)) {
    try { fs.unlinkSync(lockPath); } catch { /* 竞态 */ }
  }
}

/** @returns {{ ok: true, lockPath } | { ok: false, lockPath, holder }} */
export function acquireServerLock(meta = {}) {
  const lockPath = resolveServerLockPath();
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  removeStaleLock(lockPath);

  const payload = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    ...meta,
  };

  try {
    writeLock(lockPath, payload);
    return { ok: true, lockPath };
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
  }

  const holder = readServerLock(lockPath);
  if (holder && isProcessAlive(holder.pid)) {
    return { ok: false, lockPath, holder };
  }

  removeStaleLock(lockPath);
  try {
    writeLock(lockPath, payload);
    return { ok: true, lockPath };
  } catch (err) {
    if (err.code === "EEXIST") {
      const retryHolder = readServerLock(lockPath);
      if (retryHolder && isProcessAlive(retryHolder.pid)) {
        return { ok: false, lockPath, holder: retryHolder };
      }
    }
    throw err;
  }
}

export function releaseServerLock(lockPath = resolveServerLockPath()) {
  const holder = readServerLock(lockPath);
  if (holder?.pid === process.pid) {
    try { fs.unlinkSync(lockPath); } catch { /* 已删 */ }
  }
}
