#!/usr/bin/env node
/**
 * 阶段六真实联调：Subagent 连 MCP，真实查天气后 markdown 回复
 * Parent 另开终端用 lark-cli --as user 发消息
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const CHAT_ID = process.env.LARK_CHAT_ID || "oc_b9b25ce42cd6a6fc730a5dfd3f8c697b";
const TARGET_ROUNDS = Number(process.env.E2E_ROUNDS || 3);
const WATCH_TIMEOUT_MS = 120_000;

const CITIES = {
  天津: { lat: 39.3434, lon: 117.3616 },
  北京: { lat: 39.9042, lon: 116.4074 },
};

const WMO = {
  0: "晴", 1: "大部晴朗", 2: "局部多云", 3: "多云",
  45: "雾", 48: "雾凇", 51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨", 71: "小雪", 73: "中雪", 75: "大雪",
  80: "阵雨", 81: "强阵雨", 82: "暴雨", 95: "雷暴", 96: "雷暴伴小冰雹", 99: "雷暴伴大冰雹",
};

function wmoLabel(code) {
  return WMO[code] ?? `代码${code}`;
}

async function fetchWeather(city, { tomorrow = false } = {}) {
  const { lat, lon } = CITIES[city];
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", lat);
  url.searchParams.set("longitude", lon);
  url.searchParams.set("current", "temperature_2m,weather_code,wind_speed_10m");
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min,weather_code");
  url.searchParams.set("timezone", "Asia/Shanghai");
  url.searchParams.set("forecast_days", "2");

  const res = await fetch(url);
  if (!res.ok) throw new Error(`天气 API ${res.status}`);
  const data = await res.json();
  const idx = tomorrow ? 1 : 0;

  if (tomorrow) {
    return {
      city,
      day: data.daily.time[idx],
      weather: wmoLabel(data.daily.weather_code[idx]),
      tempMax: data.daily.temperature_2m_max[idx],
      tempMin: data.daily.temperature_2m_min[idx],
      source: "open-meteo.com",
    };
  }

  return {
    city,
    day: data.daily.time[0],
    weather: wmoLabel(data.current.weather_code),
    tempNow: data.current.temperature_2m,
    tempMax: data.daily.temperature_2m_max[0],
    tempMin: data.daily.temperature_2m_min[0],
    wind: data.current.wind_speed_10m,
    source: "open-meteo.com",
  };
}

function toolText(result) {
  return result.content?.[0]?.text ?? "";
}

function parseWatch(text) {
  const obj = JSON.parse(text);
  if (obj?.timeout) return { timeout: true, pendingRemaining: obj.pendingRemaining ?? 0 };
  return {
    timeout: false,
    inbound: obj.message?.text || obj.prompt || "",
    messageId: obj.message?.id || null,
    continue: !!obj.continue,
    pendingRemaining: obj.pendingRemaining ?? 0,
  };
}

async function buildReply(inbound) {
  const text = inbound.trim();

  if (text.includes("对比") || (text.includes("北京") && text.includes("暖"))) {
    const [tj, bj] = await Promise.all([
      fetchWeather("天津"),
      fetchWeather("北京"),
    ]);
    const warmer = tj.tempMax >= bj.tempMax ? "天津" : "北京";
    return `## 天津 vs 北京 今日气温对比（${tj.day}）

| 城市 | 天气 | 最高 | 最低 | 当前/实况 |
|------|------|------|------|-----------|
| 天津 | ${tj.weather} | ${tj.tempMax}℃ | ${tj.tempMin}℃ | ${tj.tempNow}℃ |
| 北京 | ${bj.weather} | ${bj.tempMax}℃ | ${bj.tempMin}℃ | ${bj.tempNow}℃ |

**结论**：今天${warmer}最高温更高（天津 ${tj.tempMax}℃ vs 北京 ${bj.tempMax}℃）

*数据来源：${tj.source}，查询于 ${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}*`;
  }

  if (text.includes("明天") && text.includes("天津")) {
    const w = await fetchWeather("天津", { tomorrow: true });
    return `## 天津明天预报（${w.day}）

| 项目 | 预报 |
|------|------|
| 天气 | ${w.weather} |
| 最高温 | ${w.tempMax}℃ |
| 最低温 | ${w.tempMin}℃ |

*数据来源：${w.source}*`;
  }

  if (text.includes("天津") && (text.includes("天气") || text.includes("表格"))) {
    const w = await fetchWeather("天津");
    return `## 天津今日天气（${w.day}）

| 项目 | 实况/预报 |
|------|-----------|
| 天气 | ${w.weather} |
| 当前气温 | ${w.tempNow}℃ |
| 最高/最低 | ${w.tempMax}℃ / ${w.tempMin}℃ |
| 风速 | ${w.wind} km/h |

*数据来源：${w.source}*`;
  }

  return `收到：${text.slice(0, 100)}\n\n暂不支持该问题，请发送天津/北京天气相关指令。`;
}

async function main() {
  const root = new URL("..", import.meta.url).pathname;
  const env = { ...process.env, LARK_CHAT_ID: CHAT_ID, LARK_AS: "bot" };
  const transport = new StdioClientTransport({
    command: "node",
    args: ["server.mjs"],
    env,
    cwd: root,
    stderr: "inherit",
  });

  const client = new Client({ name: "real-subagent", version: "1.0.0" });
  await client.connect(transport);

  const init = JSON.parse(toolText(await client.callTool({
    name: "lark_chat_watch",
    arguments: { clear: true, timeout_ms: 1000 },
  })));
  const status = init.status || {};
  process.stderr.write(`[subagent] listening=${status.listening} pending=${status.inboxPending}\n`);
  if (!status.listening) {
    console.log(JSON.stringify({ ok: false, error: "listening=false", status }, null, 2));
    process.exit(1);
  }
  process.stderr.write("[subagent] inbox cleared, waiting for Parent messages...\n");

  const rounds = [];
  let round = 0;

  while (rounds.length < TARGET_ROUNDS) {
    round++;
    process.stderr.write(`\n[subagent] watch round ${round} (${WATCH_TIMEOUT_MS}ms)\n`);

    const watchRaw = toolText(await client.callTool(
      { name: "lark_chat_watch", arguments: { timeout_ms: WATCH_TIMEOUT_MS } },
      undefined,
      { timeout: WATCH_TIMEOUT_MS + 20_000 },
    ));
    const parsed = parseWatch(watchRaw);

    if (parsed.timeout) {
      process.stderr.write("[subagent] watch timeout\n");
      break;
    }

    process.stderr.write(`[subagent] inbound: ${parsed.inbound.slice(0, 60)}...\n`);
    const reply = await buildReply(parsed.inbound);

    const sendRaw = toolText(await client.callTool({
      name: "lark_chat_send",
      arguments: { text: reply, format: "markdown", reply_to: parsed.messageId || undefined },
    }));

    let messageId = null;
    try {
      const sendResult = JSON.parse(sendRaw);
      messageId = sendResult.messageId || sendResult.result?.data?.message_id || null;
    } catch {
      rounds.push({ inbound: parsed.inbound.slice(0, 40), ok: false, reason: "send_parse_error" });
      break;
    }

    rounds.push({
      inbound: parsed.inbound.slice(0, 40),
      ok: !!messageId,
      messageId,
      pendingRemaining: parsed.pendingRemaining,
      continue: parsed.continue,
    });

    process.stderr.write(`[subagent] sent messageId=${messageId} continue=${parsed.continue}\n`);

    if (parsed.continue && rounds.length < TARGET_ROUNDS) {
      round--;
    }
  }

  await client.close();
  const ok = rounds.filter((r) => r.ok).length >= TARGET_ROUNDS;
  console.log(JSON.stringify({ ok, targetRounds: TARGET_ROUNDS, rounds }, null, 2));
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
