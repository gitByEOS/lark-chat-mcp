/**
 * 后台监听飞书 im.message.receive_v1 → 写入 inbox（单群）
 */

import { spawnLarkCliStream } from "./lark-cli-runner.mjs";
import { eventToUserMessage } from "./lark-im.mjs";
import { purgeStaleEntries } from "./ttl-map.mjs";

const OUTBOUND_ID_TTL_MS = 5 * 60 * 1000;
const RECONNECT_MS = 3000;

export class LarkListener {
  /**
   * @param {{
   *   chatId: string,
   *   as?: 'user'|'bot',
   *   peerOpenId?: string,
   *   inbox: import('./inbox.mjs').LarkInbox,
   * }} options
   */
  constructor(options) {
    this.chatId = (options.chatId || "").trim();
    this.as = options.as || "bot";
    this.peerOpenId = options.peerOpenId || "";
    this.inbox = options.inbox;
    this._state = "stopped";
    this._connGen = 0;
    this._reconnectTimer = null;
    this._consumer = null;
    this._ourMessageIds = new Map();
    this.lastEventAt = null;
  }

  get state() {
    return this._state;
  }

  isActive() {
    return this._state !== "stopped";
  }

  markSent(messageId) {
    if (!messageId) return;
    this._purgeStaleOutboundIds();
    this._ourMessageIds.set(messageId, Date.now());
  }

  _purgeStaleOutboundIds() {
    purgeStaleEntries(this._ourMessageIds, OUTBOUND_ID_TTL_MS);
  }

  _isOurMessage(messageId) {
    if (!messageId) return false;
    this._purgeStaleOutboundIds();
    return this._ourMessageIds.has(messageId);
  }

  _bumpConnGen() {
    this._connGen += 1;
    return this._connGen;
  }

  _clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _stopConsumer() {
    this._consumer?.stop();
    this._consumer = null;
  }

  async start() {
    if (this.isActive()) return;
    if (!this.chatId) return;
    this._state = "listening";
    await this._connect();
    process.stderr.write(`lark-chat: listening chat=${this.chatId} as=${this.as}\n`);
  }

  async ensureListening() {
    if (!this.chatId) return;
    await this.start();
  }

  /** 切换监听群（单会话） */
  async setChatId(chatId) {
    const id = (chatId || "").trim();
    if (!id) throw new Error("chat_id 不能为空");
    if (id === this.chatId && this.isActive()) return;

    this._bumpConnGen();
    this._clearReconnectTimer();
    this._stopConsumer();

    this.chatId = id;
    this._state = "listening";
    await this._connect();
    process.stderr.write(`lark-chat: bound chat=${id} as=${this.as}\n`);
  }

  _jqFilter() {
    if (!this.chatId) return ".";
    return `. | select(.chat_id == "${this.chatId}")`;
  }

  stop() {
    this._state = "stopped";
    this._bumpConnGen();
    this._clearReconnectTimer();
    this._stopConsumer();
  }

  async _connect() {
    if (!this.chatId || this._state === "stopped") return;

    this._clearReconnectTimer();
    this._stopConsumer();

    const gen = this._connGen;
    const args = [
      "event", "consume", "im.message.receive_v1",
      "--as", this.as,
      "--jq", this._jqFilter(),
    ];

    this._state = "listening";
    this._consumer = spawnLarkCliStream(args, {
      onLine: (event) => this._handleEvent(event).catch((err) => {
        process.stderr.write(`lark-chat inbound error: ${err.message}\n`);
      }),
      onClose: (code) => {
        if (this._consumer) this._consumer = null;
        if (this._state === "stopped" || gen !== this._connGen) return;

        this._state = "reconnecting";
        process.stderr.write(`lark-chat event consumer exited (${code}), retry ${RECONNECT_MS / 1000}s\n`);
        this._reconnectTimer = setTimeout(() => {
          this._reconnectTimer = null;
          if (this._state !== "stopped" && gen === this._connGen) this._connect();
        }, RECONNECT_MS);
      },
    });

    this._consumer.child.stdin.write("");
  }

  async _handleEvent(event) {
    const messageId = event.message_id || event.id;
    if (this._isOurMessage(messageId)) return;
    if (event.sender_type === "app" || event.sender_id?.startsWith("cli_")) return;
    if (this.peerOpenId && event.sender_id !== this.peerOpenId) return;

    const msg = eventToUserMessage(event);
    if (!msg.text?.trim()) return;

    const isNew = this.inbox.push(msg);
    if (!isNew) return;

    this.lastEventAt = new Date().toISOString();
    process.stderr.write(`lark-chat inbound: ${msg.senderName} → inbox (${msg.id})\n`);
  }
}
