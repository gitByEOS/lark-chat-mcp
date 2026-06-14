#!/usr/bin/env node
/** subagent MCP 联调：watch → reply → send */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const CHAT_ID = "oc_b9b25ce42cd6a6fc730a5dfd3f8c697b";
const MAX_ROUNDS = 3;
const WATCH_TIMEOUT_MS = 90_000;
const WATCH_CALL_TIMEOUT = WATCH_TIMEOUT_MS + 15_000;

function toolText(result) {
  return result.content?.[0]?.text ?? "";
}

function parseWatch(text) {
  const obj = JSON.parse(text);
  if (obj?.timeout) return { timeout: true, pendingRemaining: obj.pendingRemaining ?? 0 };
  const inbound = obj.message?.text || obj.prompt || "";
  return {
    timeout: false,
    inbound,
    messageId: obj.message?.id || null,
    continue: !!obj.continue,
    pendingRemaining: obj.pendingRemaining ?? 0,
  };
}

const env = { ...process.env, LARK_CHAT_ID: CHAT_ID, LARK_AS: "bot" };
const transport = new StdioClientTransport({
  command: "node",
  args: ["server.mjs"],
  env,
  cwd: process.cwd(),
  stderr: "inherit",
});

const client = new Client({ name: "subagent-mcp", version: "0.0.1" });
await client.connect(transport);

const init = JSON.parse(toolText(await client.callTool({
  name: "lark_chat_watch",
  arguments: { clear: true, timeout_ms: 1000 },
})));
const status = init.status || {};
if (!status.listening) {
  console.log(JSON.stringify({ error: "listening=false", status }, null, 2));
  process.exit(1);
}

const summary = {
  status: { listening: status.listening, chatId: status.chatId, inboxPending: status.inboxPending },
  rounds: [],
  messages: [],
};

for (let round = 1; round <= MAX_ROUNDS; round++) {
  const roundResult = { round, success: false, reason: null };
  process.stderr.write(`\n[subagent] round ${round}: watch ${WATCH_TIMEOUT_MS}ms\n`);

  const watchRaw = toolText(await client.callTool(
    { name: "lark_chat_watch", arguments: { timeout_ms: WATCH_TIMEOUT_MS } },
    undefined,
    { timeout: WATCH_CALL_TIMEOUT },
  ));

  const parsed = parseWatch(watchRaw);
  if (parsed.timeout) {
    roundResult.reason = "timeout";
    summary.rounds.push(roundResult);
    break;
  }

  const inbound = parsed.inbound;
  const reply = `[subagent] 已收到：${inbound.slice(0, 80)}`;

  const sendRaw = toolText(await client.callTool({
    name: "lark_chat_send",
    arguments: { text: reply, reply_to: parsed.messageId || undefined },
  }));

  let outboundMessageId = null;
  try {
    const sendResult = JSON.parse(sendRaw);
    outboundMessageId = sendResult.messageId || sendResult.result?.data?.message_id || null;
  } catch {
    roundResult.reason = "send_parse_error";
    summary.rounds.push(roundResult);
    summary.messages.push({ inbound, outbound_messageId: null, inbound_messageId: parsed.messageId });
    break;
  }

  roundResult.success = !!outboundMessageId;
  roundResult.reason = roundResult.success ? "ok" : "send_failed";
  summary.rounds.push(roundResult);
  summary.messages.push({
    inbound,
    inbound_messageId: parsed.messageId,
    outbound_messageId: outboundMessageId,
  });

  // 队列还有积压时不占满 3 轮 watch 配额
  if (parsed.continue && round < MAX_ROUNDS) {
    round--;
  }
}

summary.totalRounds = summary.rounds.length;
summary.successfulRounds = summary.rounds.filter((r) => r.success).length;
console.log(JSON.stringify(summary, null, 2));
await client.close();
