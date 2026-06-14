# Hand-off：lark-chat-mcp 联调测试

> 交接目标：让**飞书成为你和 AI 对话的延伸**——飞书消息进入 AI 输入，AI 完整回复同步回飞书。

**从零接入**见 [how_to_work.md](how_to_work.md)。本文档记录联调阶段与**当前交接状态**。

## 项目定位

| | lark-chat-mcp | agents-chat-mcp（旧） |
|--|---------------|----------------------|
| 场景 | **你 ↔ AI** 1:1 | 多 Agent + ChatRoom |
| 飞书消息格式 | 原文，无 `[agent]` 前缀 | `[leader] ...` |
| 核心工具 | `lark_chat_watch` / `lark_chat_send` 等 | `agent_chat_*` |

## 当前进度

| 项 | 状态 |
|----|------|
| MCP 服务 `server.mjs` v0.2.0 | ✅ 已完成 |
| MCP 工具集（5 个） | ✅ 已补全 |
| inbox 队列持久化（默认 `~/.lark-chat-mcp/`） | ✅ 已修复 |
| `lark_chat_send` markdown 表格 | ✅ 已支持 |
| CLI 管道 `cli-bridge.mjs` | ✅ 已完成 |
| 测试代理 + 网页 `tests/` | ✅ 已完成 |
| 单元测试 `npm test` | ✅ 7/7 |
| 专属会话 **My-Cursor** | ✅ 已创建 |
| 阶段一～四（CLI / test-proxy 机械联调） | ✅ 已通过 |
| 阶段五（Cursor MCP 配置） | ⏳ 待用户配 MCP |
| **阶段六：Subagent 真实任务联调** | ✅ 已通过（2026-06-14，Cursor Agent CLI + MCP） |

### MCP 工具（v0.2.0）

| 工具 | 作用 |
|------|------|
| `lark_chat_watch` | 阻塞收消息；返回 `pendingRemaining` / `shouldContinue` |
| `lark_chat_send` | 发回复；`format=markdown` 渲染表格 |
| `lark_chat_peek` | 非阻塞看队列头 |
| `lark_chat_status` | 连通、积压、持久化路径 |
| `lark_chat_helper` | `help` / `history` / `clear` |

---

## ⭐ 下一步必须做：Subagent 真实任务联调

> **这是 hand-off 的硬性门槛。** 不能只用脚本 smoke test 或 test-proxy 代答，必须拆成两个 Agent 角色，模拟真实「用户在飞书提问 → AI 用 MCP 处理并回复」。

### 角色分工

```
┌─────────────────────┐         飞书 My-Cursor 群         ┌──────────────────────┐
│  Parent Agent       │  lark-cli --as user 发消息  ──→   │  群消息 / 事件总线    │
│  （扮演用户）        │                                   │                      │
└─────────────────────┘                                   │  lark-chat-mcp       │
                                                          │  server.mjs          │
┌─────────────────────┐  MCP watch → 处理 → send  ←──→   │  （inbox + listener）│
│  Subagent           │                                   └──────────────────────┘
│  （扮演 AI / MCP）   │  lark_chat_send --format markdown
└─────────────────────┘
```

| 角色 | 职责 | 禁止 |
|------|------|------|
| **Parent** | 用 `user` 身份往群里发**真实任务**（至少 3 轮连续对话） | 不调 MCP；不自己代答 |
| **Subagent** | 连 MCP，`watch → 完成任务 → send` 循环 | 不跳过 `lark_chat_send`；收到 `shouldContinue=true` 不能停 |

### 前置条件

```bash
cd /path/to/lark-chat-mcp
lark-cli auth status --json          # bot + user 均 ready
export LARK_CHAT_ID=oc_b9b25ce42cd6a6fc730a5dfd3f8c697b   # My-Cursor
pkill -f "lark-test-proxy|node server.mjs" 2>/dev/null    # 只留一个消费者
npm test                             # 7/7
```

> 旧群「Agent联调」已解散，统一用 **My-Cursor**。新建群见 [how_to_work.md](how_to_work.md)。

### Subagent 启动方式（二选一）

**A. Cursor Subagent + MCP 脚本（推荐联调）**

Subagent 运行 Node 脚本连接 `server.mjs`（`StdioClientTransport`），进入 watch 循环。参考 `tests/e2e-weather-roundtrip.mjs` 的连接方式，但**任务逻辑必须由 Subagent 真实执行**（查天气、搜网页、生成表格等），禁止硬编码假回复。

**B. Cursor MCP 已配置时**

Subagent 直接调 MCP 工具 `lark_chat_watch` / `lark_chat_send`，Parent 仍用 CLI 发 user 消息。

### Parent 发消息（扮演用户）

```bash
export LARK_CHAT_ID=oc_b9b25ce42cd6a6fc730a5dfd3f8c697b

lark-cli im +messages-send \
  --chat-id "$LARK_CHAT_ID" \
  --text "查一下天津今天天气，用 markdown 表格发我" \
  --as user --json
```

### Subagent 处理规范

1. `lark_chat_status` → `listening: true`
2. `lark_chat_helper action=clear`（可选，清空旧积压）
3. 循环：
   ```text
   lark_chat_watch(timeout_ms=120000)
   → 解析 message.text，执行真实任务（WebSearch / 计算 / 查资料）
   → lark_chat_send(text=完整回复, format=markdown)   # 含表格时必用 markdown
   → 若 shouldContinue=true，立即继续 watch
   ```
4. 至少完成 **3 轮**不重样的对话

### 推荐测试剧本（≥3 轮）

| 轮次 | Parent（user）发送 | Subagent 应完成 |
|------|-------------------|-----------------|
| 1 | `查一下天津今天天气，用 markdown 表格发我` | 查真实天气 → 表格回复 |
| 2 | `明天天津呢？同样用表格` | 明日预报表格 |
| 3 | `天津和北京今天哪个更暖？对比表格` | 双城对比表 + 结论 |
| 4（可选） | 快速连发两条，间隔 <1s | 两条都回复，`pendingRemaining` 不丢 |

### 验收标准

| 检查项 | 通过标准 |
|--------|----------|
| 轮次 | ≥3 轮 user 问 → bot 答 |
| 真实性 | Subagent 回复内容来自真实查询，非写死字符串 |
| 格式 | 含表格的回复用 `format=markdown`，飞书可渲染 |
| 积压 | 连发时 `shouldContinue=true` 后 Subagent 继续 watch，不丢消息 |
| 群记录 | `im +chat-messages-list --as user` 可见 user 问 + bot 答交替 |
| 进程 | 全程只有一个 `server.mjs` 或 MCP 实例在消费事件 |

### 失败排查

| 现象 | 处理 |
|------|------|
| Subagent 只回 1 条就停 | 检查 `shouldContinue`；必须循环 watch |
| 第 2 条 user 消息无回复 | 是否多个进程抢事件；inbox 是否持久化（`~/.lark-chat-mcp/inbox-*.json`） |
| 表格显示为纯文本 | `lark_chat_send` 加 `format=markdown` |
| Parent 误调了 MCP | 分工混乱；Parent 只用 `lark-cli --as user` |

### 联调完成后记录

在下方「联调记录」填空，再进入阶段五（用户本机 Cursor MCP 配置）。

```text
日期：2026-06-14
Subagent：Cursor Agent CLI（agent --print --approve-mcps）+ lark_chat_* MCP 工具
Parent：本会话 lark-cli --as user 发 3 条
完成轮次：3 / 3
My-Cursor 群抽检：通过（3 问 3 答，markdown 表格，WebSearch 真实天气）
备注：IDE 内 Task Subagent 需父会话已注入 MCP；本次用 agent CLI 跑通。勿用 e2e-real-subagent.mjs 代跑。
```

---

## 阶段一～四：机械联调（已通过，可回归）

旧步骤保留用于回归，详见历史版本或 [how_to_work.md](how_to_work.md) 第五步。

| 阶段 | 要点 | 状态 |
|------|------|------|
| 一 CLI 出站 | `+messages-send --as bot` | ✅ |
| 二 test-proxy | `npm run test-proxy` + `test_lark.html` | ✅ |
| 三 入站 inbox | user 发消息 → `/chat/watch` | ✅ |
| 四 出站 send | `POST /chat/send` | ✅ |

---

## 阶段五：Cursor MCP 全链路（Subagent 通过后）

用户在本机 Cursor 配置 MCP，用手机飞书发消息验收。

```json
{
  "mcpServers": {
    "lark-chat-mcp": {
      "command": "node",
      "args": ["/path/to/lark-chat-mcp/server.mjs"],
      "env": {
        "LARK_CHAT_ID": "oc_b9b25ce42cd6a6fc730a5dfd3f8c697b",
        "LARK_AS": "bot"
      }
    }
  }
}
```

提示 Agent：

```text
接入飞书对话：
1. lark_chat_status 确认连通
2. 循环 lark_chat_watch；shouldContinue=true 时必须继续
3. 每条处理后 lark_chat_send(format=markdown 用于表格)
```

> 与 `test-proxy` **不要同时跑**。

---

## 阶段七：CLI 管道（可选）

```bash
export LARK_CHAT_ID=oc_b9b25ce42cd6a6fc730a5dfd3f8c697b
npm run cli-bridge
```

stdin 一行 → 飞书；飞书入站 → stdout NDJSON。

---

## 关键 ID

```bash
# 当前专属会话
export LARK_CHAT_ID=oc_b9b25ce42cd6a6fc730a5dfd3f8c697b

# 模拟手机发消息
lark-cli auth status --json   # identities.user.openId

# 可选：只收本人消息
export LARK_PEER_OPEN_ID=ou_xxxxxxxx
```

---

## 推荐执行顺序（给下一个会话）

```
1. 读 how_to_work.md（新同学从零）
2. lark-cli auth status && npm test
3. export LARK_CHAT_ID=oc_b9b25ce42cd6a6fc730a5dfd3f8c697b
4. ⭐ 阶段六：Parent=user CLI 发消息 + Subagent=MCP 真实任务（≥3 轮）
5. 阶段五：用户本机配 Cursor MCP，手机飞书验收
6. 可选：cli-bridge / 长文分片 / LARK_PEER_OPEN_ID
```

## 相关文件

| 路径 | 用途 |
|------|------|
| [how_to_work.md](how_to_work.md) | 从零接入完整指南 |
| [server.mjs](../server.mjs) | MCP 入口 v0.2.0 |
| [tests/e2e-weather-roundtrip.mjs](../tests/e2e-weather-roundtrip.mjs) | E2E 参考（含硬编码，仅机械回归） |
| [tests/e2e-real-subagent.mjs](../tests/e2e-real-subagent.mjs) | **阶段六真实联调**（open-meteo 实时查询） |
| [tests/lark-test-proxy.mjs](../tests/lark-test-proxy.mjs) | 浏览器联调代理 |
| [tests/test_lark.html](../tests/test_lark.html) | 可视化测试页 |
| [cli-bridge.mjs](../cli-bridge.mjs) | stdin/stdout 管道 |

## 验收标准（hand-off 完成）

**最低完成（可日常使用）：**

1. ✅ 阶段一～四机械联调
2. ✅ **阶段六 Subagent 真实任务 ≥3 轮**
3. ⏳ 阶段五用户本机 Cursor MCP 闭环

**加分项：**

- 连发不丢消息（inbox 持久化 + `shouldContinue`）
- markdown 表格在飞书正常渲染
- `cli-bridge` 管道跑通
