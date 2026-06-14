#!/usr/bin/env node
/**
 * E2E：3 轮天津天气对话（user 发消息 → MCP watch → markdown 回复）
 * 用法: LARK_CHAT_ID=oc_xxx node tests/e2e-weather-roundtrip.mjs
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";

const CHAT_ID = process.env.LARK_CHAT_ID;
if (!CHAT_ID) {
  console.error("LARK_CHAT_ID required");
  process.exit(1);
}

const USER_MSGS = [
  "查一下天津今天天气，用 markdown 表格发我",
  "明天天津呢？同样用表格",
  "天津和北京今天哪个更暖？对比表格",
];

function sendAsUser(text) {
  return new Promise((resolve, reject) => {
    const p = spawn("lark-cli", [
      "im", "+messages-send",
      "--chat-id", CHAT_ID,
      "--text", text,
      "--as", "user",
      "--json",
    ]);
    let out = "";
    p.stdout.on("data", (c) => { out += c; });
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(out || `exit ${code}`))));
  });
}

function buildReply(inbound) {
  const t = inbound.toLowerCase();
  if (t.includes("明天") && t.includes("天津")) {
    return `## 天津明天预报（6/15）

| 项目 | 预报 |
|------|------|
| 天气 | 雷阵雨转多云 |
| 气温 | 19℃ ~ 27℃ |
| 风力 | <3级 |
| 提示 | 有雷雨，出门带伞 |

*数据来源：中国天气网*`;
  }
  if (t.includes("对比") || (t.includes("北京") && t.includes("暖"))) {
    return `## 天津 vs 北京 今日气温对比（6/14）

| 城市 | 天气 | 最高 | 最低 | 更暖？ |
|------|------|------|------|--------|
| 天津 | 阴转晴 | 27℃ | 18℃ | — |
| 北京 | 晴转多云，午后雷阵雨 | 30℃ | 22℃ | ✅ 北京更高 |

**结论**：今天北京最高温 30℃，天津 27℃，**北京更暖**。

*数据来源：气象台公开预报*`;
  }
  return `## 天津今日天气（6/14）

| 项目 | 实况/预报 |
|------|-----------|
| 天气 | 阴转晴 |
| 气温 | 18℃ ~ 27℃ |
| 风力 | <3级 |
| 提示 | 午后可能有对流天气，关注预警 |

*数据来源：中国天气网 / 中央气象台*`;
}

async function main() {
  const env = { ...process.env, LARK_CHAT_ID: CHAT_ID, LARK_AS: "bot" };
  const transport = new StdioClientTransport({
    command: "node",
    args: ["server.mjs"],
    env,
    cwd: new URL("..", import.meta.url).pathname,
  });
  const client = new Client({ name: "e2e-weather", version: "1.0.0" });
  await client.connect(transport);

  const init = JSON.parse(
    (await client.callTool({
      name: "lark_chat_watch",
      arguments: { clear: true, timeout_ms: 1000 },
    })).content[0].text,
  );
  const status = init.status || {};
  console.error("status:", status.listening, "pending:", status.inboxPending);

  await new Promise((r) => setTimeout(r, 2000));

  // 快速连发 3 条，压测积压处理
  for (const msg of USER_MSGS) {
    await sendAsUser(msg);
    await new Promise((r) => setTimeout(r, 500));
  }

  const rounds = [];
  const seen = new Set();
  for (let n = 0; n < 8; n++) {
    const raw = (await client.callTool({
      name: "lark_chat_watch",
      arguments: { timeout_ms: 25000 },
    })).content[0].text;
    const data = JSON.parse(raw);
    if (data.timeout) break;

    const inbound = data.message?.text || "";
    const msgId = data.message?.id;
    if (!inbound || seen.has(msgId)) continue;
    if (!inbound.includes("天津") && !inbound.includes("北京")) continue;
    seen.add(msgId);

    const reply = buildReply(inbound);
    const sendRes = JSON.parse((await client.callTool({
      name: "lark_chat_send",
      arguments: { text: reply, format: "markdown" },
    })).content[0].text);

    rounds.push({
      inbound: inbound.slice(0, 40),
      messageId: sendRes.messageId,
      pendingRemaining: data.pendingRemaining,
      continue: data.continue,
    });

    if (rounds.length >= 3) break;
    if (!data.continue && rounds.length >= 3) break;
  }

  await transport.close();
  const ok = rounds.length >= 3;
  console.log(JSON.stringify({ ok, rounds }, null, 2));
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
