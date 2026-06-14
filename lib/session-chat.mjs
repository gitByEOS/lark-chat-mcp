/**
 * 飞书建群（user 建群 + 拉入当前用户与 bot）
 */

import { larkCliJson } from "./lark-cli-runner.mjs";

const BOT_OUT_OF_CHAT = /230002|out of the chat/i;

/** 建群所需：当前用户 open_id + 机器人 app_id */
export async function readSessionIdentity() {
  const res = await larkCliJson(["auth", "status", "--json"]);
  const openId = (res.identities?.user?.openId || "").trim();
  const appId = (res.appId || "").trim();
  if (!openId) throw new Error("user 身份未就绪：先 lark-cli auth login");
  if (!appId) throw new Error("bot appId 缺失：检查 lark-cli config");
  return { openId, appId };
}

/** bot 能否读群（在群内） */
export async function isBotInChat(chatId) {
  try {
    await larkCliJson([
      "im", "+chat-messages-list",
      "--chat-id", chatId,
      "--as", "bot",
      "--json",
    ]);
    return true;
  } catch (err) {
    if (BOT_OUT_OF_CHAT.test(err.message)) return false;
    throw err;
  }
}

/** user 身份把 bot 拉进群 */
export async function inviteBotToChat(chatId, appId) {
  const res = await larkCliJson([
    "im", "chat.members", "create",
    "--params", JSON.stringify({
      chat_id: chatId,
      member_id_type: "app_id",
      succeed_type: 1,
    }),
    "--data", JSON.stringify({ id_list: [appId] }),
    "--as", "user",
    "--json",
  ]);
  const invalid = res.data?.invalid_id_list || [];
  if (invalid.includes(appId)) {
    throw new Error("机器人无法入群（invalid_id_list），请检查应用可见范围");
  }
}

/** 确保 bot 在群内，否则 watch 收不到事件 */
export async function ensureBotInChat(chatId, appId) {
  if (await isBotInChat(chatId)) return;
  await inviteBotToChat(chatId, appId);
  if (await isBotInChat(chatId)) return;
  throw new Error(
    "建群后机器人仍未入群，bot 收不到 im.message.receive_v1；请手动把机器人拉进群后再 watch",
  );
}

export async function createSessionChat({ name }) {
  const groupName = (name || "").trim();
  if (!groupName) throw new Error("群名不能为空");

  const { openId, appId } = await readSessionIdentity();

  const res = await larkCliJson([
    "im", "+chat-create",
    "--name", groupName,
    "--users", openId,
    "--bots", appId,
    "--as", "user",
    "--json",
  ]);

  const chatId = res.data?.chat_id;
  if (!chatId) throw new Error("建群成功但未返回 chat_id");

  await ensureBotInChat(chatId, appId);

  return { chatId, name: groupName, botJoined: true };
}
