#!/usr/bin/env node
/**
 * lark-chat-mcp 联调测试代理
 * 浏览器 → lark-cli + 模拟 MCP 收件箱（inbox/send/watch）
 *
 * 用法: npm run test-proxy
 * 打开: tests/test_lark.html
 */

import http from "node:http";
import { larkCliJson, spawnLarkCliStream } from "../lib/lark-cli-runner.mjs";
import { getConfig, resolveInboxFile } from "../lib/config.mjs";
import { LarkInbox } from "../lib/inbox.mjs";
import { LarkImClient } from "../lib/lark-im.mjs";
import { LarkListener } from "../lib/listener.mjs";
import { buildWatchResponse, buildHelperStatus } from "../lib/protocol.mjs";
import { buildHelpPayload } from "../lib/help.mjs";

const PORT = Number(process.env.LARK_TEST_PROXY_PORT || 11669);
const LARK_BIN = process.env.LARK_CLI_BIN || "lark-cli";

const runtime = getConfig();
let inbox = null;
let listener = null;
let im = null;
let bridgeReady = false;

/** @type {ReturnType<typeof spawnLarkCliStream> | null} */
let activeEventStream = null;

/** @type {Set<import('node:http').ServerResponse>} */
const inboxSseClients = new Set();

function stopBridge() {
  listener?.stop();
  listener = null;
  inbox = null;
  im = null;
  bridgeReady = false;
}

async function bindBridge(chatId, as) {
  const id = (chatId || "").trim();
  if (!id) throw new Error("chat_id is required (oc_xxx)");

  stopBridge();

  runtime.chatId = id;
  if (as === "user" || as === "bot") runtime.as = as;
  runtime.inboxFile = resolveInboxFile(id);

  inbox = new LarkInbox({ persistPath: runtime.inboxFile || undefined });
  im = new LarkImClient({ as: runtime.as, chatId: runtime.chatId });
  listener = new LarkListener({
    chatId: runtime.chatId,
    as: runtime.as,
    peerOpenId: runtime.peerOpenId,
    inbox: wrapInbox(inbox),
    injectPath: runtime.injectPath,
  });
  await listener.start();
  bridgeReady = true;
  process.stderr.write(`lark-test-proxy: inbox bridge chat=${runtime.chatId}\n`);
  return buildHelperStatus({ config: runtime, inbox, listener });
}

async function startBridge() {
  if (!runtime.chatId) {
    process.stderr.write("lark-test-proxy: 未设 LARK_CHAT_ID — 可在网页选群后 POST /chat/bind\n");
    return;
  }
  await bindBridge(runtime.chatId, runtime.as);
}

function wrapInbox(base) {
  return {
    push(msg) {
      const isNew = base.push(msg);
      if (isNew) broadcastInbox("message", msg);
      return isNew;
    },
    wait: (...args) => base.wait(...args),
    peek: () => base.peek(),
    pendingCount: () => base.pendingCount(),
    getHistory: (...args) => base.getHistory(...args),
    clearPending: () => base.clearPending(),
  };
}

function broadcastInbox(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of inboxSseClients) {
    try { res.write(payload); } catch { inboxSseClients.delete(res); }
  }
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function buildLarkArgs(command, params = {}, { withAs = true, withJson = true } = {}) {
  const args = [...command];
  const as = params.as || params._as;
  delete params.as;
  delete params._as;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    const flag = key.startsWith("--") ? key : `--${key}`;
    if (typeof value === "boolean") { if (value) args.push(flag); }
    else args.push(flag, String(value));
  }
  if (withAs && as) args.push("--as", String(as));
  if (withJson) args.push("--json");
  return args;
}

const OPS = {
  "auth.status": () => buildLarkArgs(["auth", "status"], {}, { withAs: false }),
  "auth.scopes": () => buildLarkArgs(["auth", "scopes"], {}, { withAs: false }),
  "im.chat-list": (p) => buildLarkArgs(["im", "+chat-list"], { ...p, as: p.as || "bot" }),
  "im.chat-search": (p) => buildLarkArgs(["im", "+chat-search"], { ...p, as: p.as || "bot" }),
  "im.messages-send": (p) => buildLarkArgs(["im", "+messages-send"], { ...p, as: p.as || "bot" }),
  "im.chat-messages-list": (p) => buildLarkArgs(["im", "+chat-messages-list"], { ...p, as: p.as || "user" }),
  "im.messages-reply": (p) => buildLarkArgs(["im", "+messages-reply"], { ...p, as: p.as || "bot" }),
  "event.status": () => buildLarkArgs(["event", "status"], {}, { withAs: false }),
  "event.list": () => buildLarkArgs(["event", "list"], {}, { withAs: false }),
  "event.stop": () => buildLarkArgs(["event", "stop"], { force: true }, { withAs: false }),
};

function startRawEventSse(res, { chatId, as = "bot" }) {
  if (activeEventStream) {
    activeEventStream.stop();
    activeEventStream = null;
  }
  cors(res);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  send("ready", { chatId: chatId || null, as });
  const args = ["event", "consume", "im.message.receive_v1", "--as", as];
  if (chatId) args.push("--jq", `. | select(.chat_id == "${chatId}")`);
  activeEventStream = spawnLarkCliStream(args, {
    onLine: (event) => send("message", event),
    onError: (err) => send("error", { message: err.message }),
    onClose: (code) => {
      send("close", { code });
      activeEventStream = null;
      res.end();
    },
  });
  activeEventStream.child.stdin.write("");
  res.on("close", () => {
    activeEventStream?.stop();
    activeEventStream = null;
  });
}

function startInboxSse(res) {
  cors(res);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(`event: ready\ndata: ${JSON.stringify({ bridgeReady, chatId: runtime.chatId })}\n\n`);
  inboxSseClients.add(res);
  res.on("close", () => inboxSseClients.delete(res));
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      port: PORT,
      bridgeReady,
      chatId: runtime.chatId || null,
      inboxPending: inbox?.pendingCount() ?? 0,
    }));
    return;
  }

  if (req.method === "POST" && url.pathname === "/lark/call") {
    try {
      const { op, params = {} } = JSON.parse(await readBody(req));
      const builder = OPS[op];
      if (!builder) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: `unknown op: ${op}` }));
        return;
      }
      const args = builder(params);
      console.error(`lark-test-proxy: ${LARK_BIN} ${args.join(" ")}`);
      const data = await larkCliJson(args, { bin: LARK_BIN });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data, null, 2));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/events/stream") {
    return startRawEventSse(res, {
      chatId: url.searchParams.get("chatId") || runtime.chatId || "",
      as: url.searchParams.get("as") || runtime.as || "bot",
    });
  }

  if (req.method === "GET" && url.pathname === "/inbox/stream") {
    if (!bridgeReady) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "bridge not ready, pick chat in UI or POST /chat/bind" }));
      return;
    }
    return startInboxSse(res);
  }

  // --- lark-chat MCP 模拟 API ---

  if (url.pathname === "/chat/bind") {
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        bridgeReady,
        chatId: runtime.chatId || null,
        as: runtime.as,
        inboxPending: inbox?.pendingCount() ?? 0,
      }));
      return;
    }
    if (req.method === "POST") {
      try {
        const { chat_id, chatId, as } = JSON.parse(await readBody(req));
        const status = await bindBridge(chat_id || chatId, as);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, ...status }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }
  }

  if (url.pathname === "/chat/help" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(buildHelpPayload(), null, 2));
    return;
  }

  if (url.pathname === "/chat/status" && req.method === "GET") {
    if (!bridgeReady) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "bridge not ready, pick chat in UI or POST /chat/bind" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(buildHelperStatus({ config: runtime, inbox, listener })));
    return;
  }

  if (url.pathname === "/chat/history" && req.method === "GET") {
    const limit = Number(url.searchParams.get("limit") || 10);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(inbox?.getHistory(limit) ?? []));
    return;
  }

  if (url.pathname === "/chat/peek" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(inbox?.peek() ?? { empty: true }));
    return;
  }

  if (url.pathname === "/chat/clear" && req.method === "POST") {
    inbox?.clearPending();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ cleared: true }));
    return;
  }

  if (url.pathname === "/chat/send" && req.method === "POST") {
    try {
      if (!bridgeReady) throw new Error("bridge not ready");
      const { text, reply_to, format } = JSON.parse(await readBody(req));
      if (!text?.trim()) throw new Error("text is required");
      const result = await im.sendText(text, {
        replyToMessageId: reply_to,
        format: format === "markdown" ? "markdown" : "text",
      });
      const messageId = result?.data?.message_id;
      if (messageId) listener.markSent(messageId);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, messageId, result }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (url.pathname === "/chat/watch" && req.method === "GET") {
    if (!bridgeReady) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "bridge not ready" }));
      return;
    }
    if (url.searchParams.get("clear") === "true") inbox.clearPending();
    const timeoutMs = Number(url.searchParams.get("timeout_ms") || 30000);
    const message = await inbox.wait(timeoutMs);
    const status = buildHelperStatus({ config: runtime, inbox, listener });
    res.writeHead(200, { "Content-Type": "application/json" });
    if (!message) {
      res.end(JSON.stringify({
        timeout: true,
        pendingRemaining: inbox.pendingCount(),
        status,
      }));
      return;
    }
    res.end(JSON.stringify({
      ...buildWatchResponse(message, { pendingRemaining: inbox.pendingCount() }),
      status,
    }));
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});

await startBridge();

server.on("error", async (err) => {
  if (err.code === "EADDRINUSE") {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) {
        const h = await res.json();
        process.stderr.write(
          `lark-test-proxy: 已在运行 http://127.0.0.1:${PORT}`
          + ` (bridge=${h.bridgeReady ? h.chatId || "ready" : "未绑定"})\n`,
        );
        process.exit(0);
      }
    } catch { /* 非本代理占用 */ }
    process.stderr.write(
      `lark-test-proxy: 端口 ${PORT} 被其他进程占用\n`
      + `  停掉: pkill -f lark-test-proxy\n`
      + `  或换端口: LARK_TEST_PROXY_PORT=11670 npm run test-proxy\n`,
    );
  } else {
    process.stderr.write(`lark-test-proxy: ${err.message}\n`);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.error(`Lark chat test proxy: http://127.0.0.1:${PORT}`);
  console.error("Open tests/test_lark.html in browser");
  console.error("Endpoints:");
  console.error("  POST /lark/call");
  console.error("  GET  /events/stream     raw lark events");
  console.error("  GET  /inbox/stream      inbox SSE (after bridge ingest)");
  console.error("  POST /chat/bind          网页选群后绑定 inbox 桥接");
  console.error("  GET  /chat/help          lark_chat_help");
  console.error("  GET  /chat/watch        lark_chat_watch (clear, timeout_ms, status)");
  console.error("  POST /chat/send         lark_chat_send (format=markdown)");
  console.error("  GET  /chat/status|history|peek  (调试遗留)");
});

process.on("SIGINT", () => {
  activeEventStream?.stop();
  listener?.stop();
  process.exit(0);
});
