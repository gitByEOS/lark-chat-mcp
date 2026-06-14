#!/usr/bin/env node
/**
 * lark-chat-mcp — 飞书 ↔ CLI/AI 单会话对话
 */

import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getConfig } from "./lib/config.mjs";
import { LarkInbox } from "./lib/inbox.mjs";
import { LarkListener } from "./lib/listener.mjs";
import { buildHelperStatus, VERSION } from "./lib/protocol.mjs";
import { handleStreamToolCall } from "./lib/stream-tool.mjs";
import { handleProgressToolCall } from "./lib/progress-tool.mjs";
import { StreamSessions } from "./lib/stream-sessions.mjs";
import { handleSessionToolCall } from "./lib/session-tool.mjs";
import { handleWatchToolCall } from "./lib/watch-tool.mjs";
import { acquireServerLock, releaseServerLock } from "./lib/server-lock.mjs";

const serverLock = acquireServerLock({ server: fileURLToPath(import.meta.url) });
if (!serverLock.ok) {
  const h = serverLock.holder;
  process.stderr.write(
    `lark-chat-mcp: 已有实例运行 pid=${h.pid}（${h.startedAt || "?"}），全机只能一个 server.mjs\n`,
  );
  process.stderr.write("lark-chat-mcp: 请 Cursor 重载 MCP 或 kill 旧进程后再启\n");
  process.exit(1);
}

const config = getConfig();
const runtime = { ...config };
const streamSessions = new StreamSessions();
const inbox = new LarkInbox();
const listener = new LarkListener({
  chatId: "",
  as: config.as,
  peerOpenId: config.peerOpenId,
  inbox,
});

const server = new McpServer({
  name: "lark-chat-mcp",
  version: VERSION,
});

function sessionCtx() {
  return { runtime, listener, inbox };
}

function buildStatus() {
  return buildHelperStatus({ runtime, inbox, listener });
}

function jsonResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function runTool(label, fn, formatError) {
  return async (...args) => {
    try {
      return jsonResult(await fn(...args));
    } catch (err) {
      process.stderr.write(`lark-chat ${label} failed: ${err.message}\n`);
      return jsonResult(formatError(err, ...args));
    }
  };
}

server.tool(
  "lark_chat_session",
  "飞书单会话：list 列群 · find 按名搜 · create 自定义群名建群并绑定。",
  {
    action: z.enum(["list", "find", "create"]).describe("list|find|create"),
    name: z.string().optional().describe("create 必填：自定义群名"),
    query: z.string().optional().describe("find 必填：群名关键词"),
  },
  runTool("session", async ({ action, name, query }) => {
    return handleSessionToolCall({ action, name, query }, sessionCtx());
  }, (err, { action }) => ({ ok: false, action, error: err.message })),
);

server.tool(
  "lark_chat_watch",
  [
    "阻塞等待飞书用户新消息（单群）。",
    "先 session(create/find) 拿 chat_id，或 watch(chat_id=oc_xxx) 绑定。",
    "收到后自动开流式卡，timeout 时立即再 watch（单次最长 30s poll）。",
    "探活：clear=true, timeout_ms=1000，响应额外含 guide。",
  ].join(" "),
  {
    timeout_ms: z.number().optional().describe("期望总等待毫秒，单次调用最长 30s"),
    clear: z.boolean().optional().describe("等待前清空待处理队列"),
    chat_id: z.string().optional().describe("目标群 oc_xxx；create/find 后可省略"),
  },
  runTool("watch", async ({ timeout_ms, clear, chat_id }) => {
    return handleWatchToolCall(
      { timeout_ms, clear, chat_id },
      { runtime, listener, inbox, streamSessions },
    );
  }, (err) => ({ ok: false, error: err.message, status: buildStatus() })),
);

server.tool(
  "lark_chat_stream",
  "飞书 CardKit 流式卡片：append 累积更新 → close 终态。watch 已开卡时用返回的 stream_id。",
  {
    action: z.enum(["open", "append", "close"]).describe("open=开流式卡；append=更新全文；close=结束流式"),
    text: z.string().optional().describe("累积全文（append/close 必填）"),
    stream_id: z.string().optional().describe("open 返回的 stream_id（append/close 必填）"),
    reply_to: z.string().optional().describe("open 时可选，回复指定 message_id"),
    footer: z.string().optional().describe("底部状态，如「思考中」「输出中」"),
  },
  runTool("stream", async ({ action, text, stream_id, reply_to, footer }) => {
    return handleStreamToolCall(
      { action, text, stream_id, reply_to, footer },
      { runtime, streamSessions, listener },
    );
  }, (err, { action }) => ({
    ok: false,
    action,
    error: err.message,
    fallback: "请重试 append 或重新 watch",
  })),
);

server.tool(
  "lark_chat_progress",
  "改代码时逐步汇报进度：首步 open 流式卡，后续 step 自动 append，done=true 关闭。",
  {
    step: z.string().optional().describe("本步进度（增量行，累积显示）"),
    done: z.boolean().optional().describe("true=结束 progress 并 close 卡片"),
    stream_id: z.string().optional().describe("沿用 watch 返回的 stream_id，避免重复开卡"),
    reply_to: z.string().optional().describe("无 stream_id 时首步可选，回复指定 message_id"),
    footer: z.string().optional().describe("底部状态，如「编码中」"),
    reset: z.boolean().optional().describe("true=先关闭旧 progress 再开新的"),
  },
  runTool("progress", async ({ step, done, reply_to, footer, reset, stream_id }) => {
    return handleProgressToolCall(
      { step, done, reply_to, footer, reset, stream_id },
      { runtime, streamSessions, listener },
    );
  }, (err) => ({
    ok: false,
    error: err.message,
    fallback: "请重试 progress 或 lark_chat_stream",
  })),
);

const transport = new StdioServerTransport();
await server.connect(transport);

process.stderr.write(`lark-chat-mcp ready v${VERSION} (session 模式，身份=bot)\n`);

const shutdown = () => {
  listener.stop();
  releaseServerLock();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => releaseServerLock());
