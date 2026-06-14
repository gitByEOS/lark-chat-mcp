#!/usr/bin/env node
/**
 * lark-chat-mcp — 飞书 ↔ CLI/AI 1:1 对话同步
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getConfig, requireChatId } from "./lib/config.mjs";
import { LarkInbox } from "./lib/inbox.mjs";
import { LarkImClient } from "./lib/lark-im.mjs";
import { LarkListener } from "./lib/listener.mjs";
import { buildWatchResponse, buildHelperStatus } from "./lib/protocol.mjs";
import { buildHelpPayload } from "./lib/help.mjs";

const config = getConfig();
requireChatId(config);

const inbox = new LarkInbox({
  persistPath: config.inboxFile || undefined,
});

const im = new LarkImClient({ as: config.as, chatId: config.chatId });

const listener = new LarkListener({
  chatId: config.chatId,
  as: config.as,
  peerOpenId: config.peerOpenId,
  inbox,
  injectPath: config.injectPath,
});

await listener.start();

const server = new McpServer({
  name: "lark-chat-mcp",
  version: "0.3.0",
});

function buildStatus() {
  return buildHelperStatus({ config, inbox, listener });
}

function jsonResult(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

server.tool(
  "lark_chat_send",
  "将 AI/CLI 的完整回复同步到飞书。format=markdown 时渲染表格/标题/列表；长文自动分片。",
  {
    text: z.string().describe("要发送到飞书的完整正文"),
    format: z.enum(["text", "markdown"]).optional().describe("text=纯文本，markdown=飞书渲染（默认 text）"),
    reply_to: z.string().optional().describe("可选，回复指定 message_id (om_xxx)"),
  },
  async ({ text, format, reply_to }) => {
    const result = await im.sendText(text, {
      format: format || "text",
      replyToMessageId: reply_to,
    });
    const messageId = result?.data?.message_id;
    if (messageId) listener.markSent(messageId);
    return jsonResult({ ok: true, messageId, format: format || "text", result });
  },
);

server.tool(
  "lark_chat_watch",
  "阻塞等待飞书新消息。响应含 status（连通/积压/peek）；clear=true 清空旧积压；continue=true 须继续 watch。",
  {
    timeout_ms: z.number().optional().describe("最长等待毫秒，默认 300000 (5分钟)"),
    clear: z.boolean().optional().describe("等待前清空待处理队列"),
  },
  async ({ timeout_ms, clear }) => {
    if (clear) inbox.clearPending();
    const timeout = timeout_ms ?? 300_000;
    const message = await inbox.wait(timeout);
    const status = buildStatus();
    if (!message) {
      return jsonResult({ timeout: true, pendingRemaining: inbox.pendingCount(), status });
    }
    return jsonResult({
      ...buildWatchResponse(message, { pendingRemaining: inbox.pendingCount() }),
      status,
    });
  },
);

server.tool(
  "lark_chat_help",
  "飞书 MCP 使用说明：工具列表、推荐循环、参数说明。",
  {},
  async () => jsonResult(buildHelpPayload()),
);

const transport = new StdioServerTransport();
await server.connect(transport);

process.stderr.write(`lark-chat-mcp ready chat=${config.chatId} inbox=${config.inboxFile}\n`);

const shutdown = () => {
  listener.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
