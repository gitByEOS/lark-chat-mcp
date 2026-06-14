/**
 * 飞书入站消息队列：供 lark_chat_watch 消费
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_WATCH_TIMEOUT_MS, resolveInboxFile } from "./config.mjs";
import { purgeStaleEntries } from "./ttl-map.mjs";

const SEEN_ID_TTL_MS = 24 * 60 * 60 * 1000;

export class LarkInbox {
  /**
   * @param {{ persistPath?: string, maxHistory?: number }} [options]
   */
  constructor(options = {}) {
    this.persistPath = options.persistPath || "";
    this.maxHistory = options.maxHistory || 200;
    this.queue = [];
    this.history = [];
    this.seenIds = new Map();
    this.waiters = [];
    this._loadPersist();
  }

  _loadPersist() {
    if (!this.persistPath) return;
    try {
      if (fs.existsSync(this.persistPath)) {
        const data = JSON.parse(fs.readFileSync(this.persistPath, "utf8"));
        for (const id of data.seenIds || []) this.seenIds.set(id, Date.now());
        this.history = (data.history || []).slice(-this.maxHistory);
        this.queue = (data.pending || []).slice();
        if (this.queue.length > 0) {
          process.stderr.write(`lark-chat: restored ${this.queue.length} pending inbox message(s)\n`);
        }
        this._notify();
      }
    } catch {
      // ignore corrupt file
    }
  }

  _purgeStaleSeenIds() {
    purgeStaleEntries(this.seenIds, SEEN_ID_TTL_MS);
  }

  _persist() {
    if (!this.persistPath) return;
    try {
      this._purgeStaleSeenIds();
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify({
        seenIds: [...this.seenIds.keys()].slice(-500),
        history: this.history.slice(-this.maxHistory),
        pending: this.queue,
      }));
    } catch (err) {
      process.stderr.write(`lark-chat: persist failed: ${err.message}\n`);
    }
  }

  /**
   * @param {object} msg
   * @returns {boolean} 是否为新消息
   */
  push(msg) {
    this._purgeStaleSeenIds();
    const dedupeKey = msg.eventId || msg.id;
    if (dedupeKey && this.seenIds.has(dedupeKey)) return false;
    if (dedupeKey) this.seenIds.set(dedupeKey, Date.now());

    const entry = { ...msg, receivedAt: new Date().toISOString() };
    this.history.push(entry);
    if (this.history.length > this.maxHistory) {
      this.history = this.history.slice(-this.maxHistory);
    }
    this.queue.push(entry);
    this._persist();
    this._notify();
    return true;
  }

  _notify() {
    while (this.queue.length > 0 && this.waiters.length > 0) {
      const msg = this.queue.shift();
      const waiter = this.waiters.shift();
      if (waiter.timer) clearTimeout(waiter.timer);
      waiter.resolve(msg);
      this._persist();
    }
  }

  /**
   * @param {number} timeoutMs 0 = 永不超时
   * @returns {Promise<object|null>}
   */
  wait(timeoutMs = DEFAULT_WATCH_TIMEOUT_MS) {
    if (this.queue.length > 0) {
      const msg = this.queue.shift();
      this._persist();
      return Promise.resolve(msg);
    }
    return new Promise((resolve) => {
      const waiter = {
        resolve: (msg) => {
          this._persist();
          resolve(msg);
        },
        timer: timeoutMs > 0
          ? setTimeout(() => {
              const idx = this.waiters.indexOf(waiter);
              if (idx >= 0) this.waiters.splice(idx, 1);
              resolve(null);
            }, timeoutMs)
          : null,
      };
      this.waiters.push(waiter);
    });
  }

  peek() {
    return this.queue[0] || null;
  }

  /** 绑群后切换 inbox 落盘路径并恢复队列 */
  bindPersist(chatId) {
    const file = resolveInboxFile(chatId);
    if (!file) return;
    this.persistPath = file;
    this.queue = [];
    this._loadPersist();
  }

  pendingCount() {
    return this.queue.length;
  }

  getHistory(limit = 20) {
    return this.history.slice(-limit);
  }

  clearPending() {
    this.queue = [];
    this._persist();
  }
}
