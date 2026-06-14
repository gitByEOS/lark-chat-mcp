#!/usr/bin/env node
/**
 * 纯 CLI 管道桥接（不依赖 MCP）
 *
 * 飞书入站 → stdout（NDJSON 一行一条）
 * stdin 每行 → 发送到飞书
 *
 * Env: LARK_CHAT_ID, LARK_AS (默认 bot), LARK_PEER_OPEN_ID (可选)
 *
 * 用法:
 *   node cli-bridge.mjs
 *   echo "hello from cli" | node cli-bridge.mjs
 */

import readline from "node:readline";
import { getConfig, requireChatId } from "./lib/config.mjs";
import { LarkInbox } from "./lib/inbox.mjs";
import { LarkImClient } from "./lib/lark-im.mjs";
import { LarkListener } from "./lib/listener.mjs";

const config = getConfig();
requireChatId(config);

const inbox = new LarkInbox();
const im = new LarkImClient({ as: config.as, chatId: config.chatId });
const listener = new LarkListener({
  chatId: config.chatId,
  as: config.as,
  peerOpenId: config.peerOpenId,
  inbox,
});

await listener.start();

process.stderr.write(`lark-chat-cli: chat=${config.chatId} stdin→飞书 stdout←飞书\n`);

// 飞书 → stdout（阻塞等待，无超时）
(async () => {
  for (;;) {
    const msg = await inbox.wait(0);
    if (!msg) continue;
    const line = JSON.stringify({
      direction: "inbound",
      text: msg.text,
      sender: msg.senderName,
      senderId: msg.senderId,
      messageId: msg.id,
      at: msg.receivedAt,
    });
    process.stdout.write(line + "\n");
  }
})().catch((err) => {
  process.stderr.write(`lark-chat-cli inbound loop error: ${err.message}\n`);
  process.exit(1);
});

// stdin → 飞书
const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", async (line) => {
  const text = line.trim();
  if (!text) return;
  try {
    const result = await im.sendText(text);
    const messageId = result?.data?.message_id;
    if (messageId) listener.markSent(messageId);
    process.stderr.write(`lark-chat-cli outbound: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}\n`);
  } catch (err) {
    process.stderr.write(`lark-chat-cli send error: ${err.message}\n`);
  }
});

const shutdown = () => {
  listener.stop();
  rl.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
