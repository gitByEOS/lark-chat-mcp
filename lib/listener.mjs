/**
 * 后台监听飞书 im.message.receive_v1 → 写入 inbox
 */

import fs from "node:fs";
import path from "node:path";
import { spawnLarkCliStream } from "./lark-cli-runner.mjs";
import { LarkImClient } from "./lark-im.mjs";

export class LarkListener {
  /**
   * @param {{
   *   chatId: string,
   *   as?: 'user'|'bot',
   *   peerOpenId?: string,
   *   inbox: import('./inbox.mjs').LarkInbox,
   *   injectPath?: string,
   * }} options
   */
  constructor(options) {
    this.chatId = options.chatId;
    this.as = options.as || "bot";
    this.peerOpenId = options.peerOpenId || "";
    this.inbox = options.inbox;
    this.injectPath = options.injectPath || "";
    this.im = new LarkImClient({ as: this.as, chatId: this.chatId });
    this._consumer = null;
    this._running = false;
    this._ourMessageIds = new Set();
  }

  markSent(messageId) {
    if (messageId) this._ourMessageIds.add(messageId);
  }

  async start() {
    if (this._running) return;
    this._running = true;
    await this._connect();
    process.stderr.write(`lark-chat: listening chat=${this.chatId} as=${this.as}\n`);
  }

  stop() {
    this._running = false;
    this._consumer?.stop();
    this._consumer = null;
  }

  async _connect() {
    const args = [
      "event", "consume", "im.message.receive_v1",
      "--as", this.as,
      "--jq", `. | select(.chat_id == "${this.chatId}")`,
    ];

    this._consumer = spawnLarkCliStream(args, {
      onLine: (event) => this._handleEvent(event).catch((err) => {
        process.stderr.write(`lark-chat inbound error: ${err.message}\n`);
      }),
      onClose: (code) => {
        if (this._running) {
          process.stderr.write(`lark-chat event consumer exited (${code}), retry 3s\n`);
          setTimeout(() => { if (this._running) this._connect(); }, 3000);
        }
      },
    });

    this._consumer.child.stdin.write("");
  }

  async _handleEvent(event) {
    const messageId = event.message_id || event.id;
    if (messageId && this._ourMessageIds.has(messageId)) return;
    if (event.sender_type === "app" || event.sender_id?.startsWith("cli_")) return;
    if (this.peerOpenId && event.sender_id !== this.peerOpenId) return;

    const msg = this.im.eventToUserMessage(event);
    if (!msg.text?.trim()) return;

    const isNew = this.inbox.push(msg);
    if (!isNew) return;

    process.stderr.write(`lark-chat inbound: ${msg.senderName} → inbox (${msg.id})\n`);
    if (this.injectPath) this._writeInject(msg);
  }

  _writeInject(msg) {
    const payload = {
      source: "lark",
      text: msg.text,
      sender: msg.senderName,
      senderId: msg.senderId,
      messageId: msg.id,
      at: new Date().toISOString(),
    };
    try {
      fs.mkdirSync(path.dirname(this.injectPath), { recursive: true });
      fs.writeFileSync(this.injectPath, JSON.stringify(payload, null, 2));
      process.stderr.write(`lark-chat: CLI inject → ${this.injectPath}\n`);
    } catch (err) {
      process.stderr.write(`lark-chat inject failed: ${err.message}\n`);
    }
  }
}
