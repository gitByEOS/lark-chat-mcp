/**
 * CardKit 2.0 流式卡片：create 一次、元素级流式更新、close 整卡终态
 */

import { larkCliJson } from "./lark-cli-runner.mjs";
import {
  BODY_ELEMENT_ID,
  FOOTER_ELEMENT_ID,
  buildStreamingCard,
  prepareCardContent,
} from "./card-render.mjs";

const THROTTLE_MS = Number(process.env.LARK_STREAM_THROTTLE_MS || 400);
const MAX_UPDATE_RETRIES = 2;

function assertApiOk(data, label) {
  if (data?.ok === false) {
    throw new Error(data.error?.message || data.error || `${label} failed`);
  }
  if (data?.code !== undefined && data.code !== 0) {
    throw new Error(data.msg || `${label} code=${data.code}`);
  }
}

function buildProgressText(lines) {
  return lines.join("\n\n");
}

export class CardStream {
  constructor({ cardId, messageId, chatId, as }) {
    this.cardId = cardId;
    this.messageId = messageId;
    this.chatId = chatId;
    this.as = as;
    this.sequence = 1;
    this.text = "";
    this.footer = null;
    this.hasFooterElement = false;
    this.lines = [];
    this.pendingText = null;
    this.pendingFooter = undefined;
    this.pendingTimer = null;
    this.inFlight = null;
    this.closed = false;
  }

  adoptProgressFromText() {
    if (this.lines.length > 0) return;
    if (this.text?.trim()) this.lines = [this.text.trim()];
  }

  async appendLine(line, { footer } = {}) {
    this.lines.push(line);
    this.text = buildProgressText(this.lines);
    this.update(this.text, { footer });
    await this.flushNow();
    return this.text;
  }

  async closeProgress({ step, footer } = {}) {
    if (step?.trim()) this.lines.push(step.trim());
    const text = buildProgressText(this.lines);
    await this.close(text, { footer });
    return text;
  }

  static async open({ chatId, as = "bot", replyToMessageId, initialText = "✍️ 生成中…" }) {
    const cardJson = buildStreamingCard(initialText, { streaming: true });
    const created = await larkCliJson([
      "api", "POST", "/open-apis/cardkit/v1/cards",
      "--data", JSON.stringify({ type: "card_json", data: JSON.stringify(cardJson) }),
      "--as", as, "--json",
    ]);
    assertApiOk(created, "cardkit.card.create");
    const cardId = created.data?.card_id;
    if (!cardId) throw new Error("cardkit.card.create 未返回 card_id");

    const content = JSON.stringify({ type: "card", data: { card_id: cardId } });
    let sent;
    if (replyToMessageId) {
      sent = await larkCliJson([
        "im", "+messages-reply", "--message-id", replyToMessageId,
        "--msg-type", "interactive", "--content", content,
        "--as", as, "--json",
      ]);
    } else {
      sent = await larkCliJson([
        "im", "+messages-send", "--chat-id", chatId,
        "--msg-type", "interactive", "--content", content,
        "--as", as, "--json",
      ]);
    }
    assertApiOk(sent, "im.send.card");
    const messageId = sent.data?.message_id;
    if (!messageId) throw new Error("发送卡片未返回 message_id");

    const stream = new CardStream({ cardId, messageId, chatId, as });
    stream.text = prepareCardContent(initialText);
    return stream;
  }

  /** 排队更新（累积全文） */
  update(text, { footer } = {}) {
    if (this.closed) return;
    this.text = prepareCardContent(text);
    this.pendingText = this.text;
    if (footer !== undefined) this.pendingFooter = footer;
    this.scheduleFlush();
  }

  async flushNow() {
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    await this.drain();
  }

  async close(text, { footer } = {}) {
    if (this.closed) return;
    this.closed = true;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.inFlight) await this.inFlight.catch(() => {});

    const finalText = prepareCardContent(text || this.text);
    const finalFooter = footer !== undefined ? footer : this.footer;
    this.text = finalText;
    this.footer = finalFooter;
    this.pendingText = null;
    this.pendingFooter = undefined;

    const seq = ++this.sequence;
    await this.sendCardUpdate(
      buildStreamingCard(finalText, { streaming: false, footer: finalFooter }),
      seq,
    );
  }

  scheduleFlush() {
    if (this.pendingTimer || this.inFlight || this.closed) return;
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      void this.drain();
    }, THROTTLE_MS);
  }

  needsStructureSync(nextFooter) {
    const wantsFooter = Boolean((nextFooter || "").trim());
    return wantsFooter && !this.hasFooterElement;
  }

  async drain() {
    if (this.inFlight) await this.inFlight.catch(() => {});
    if (this.pendingText == null) return;

    const text = this.pendingText;
    const footer = this.pendingFooter !== undefined ? this.pendingFooter : this.footer;
    this.pendingText = null;
    this.pendingFooter = undefined;

    this.inFlight = this.flushContent(text, footer).finally(() => {
      this.inFlight = null;
      if (this.pendingText != null && !this.closed) this.scheduleFlush();
    });
    await this.inFlight;
  }

  async flushContent(text, footer) {
    if (this.needsStructureSync(footer)) {
      const seq = ++this.sequence;
      await this.sendCardUpdate(buildStreamingCard(text, { streaming: true, footer }), seq);
      this.hasFooterElement = Boolean((footer || "").trim());
      this.footer = footer;
      return;
    }

    const seq = ++this.sequence;
    await this.sendElementContent(BODY_ELEMENT_ID, text, seq);
    this.footer = footer;

    const footerText = (footer || "").trim();
    if (footerText && this.hasFooterElement) {
      const footerSeq = ++this.sequence;
      await this.sendElementContent(FOOTER_ELEMENT_ID, footerText, footerSeq);
    }
  }

  async sendElementContent(elementId, content, sequence) {
    let attempt = 0;
    while (true) {
      try {
        const res = await larkCliJson([
          "api", "PUT",
          `/open-apis/cardkit/v1/cards/${this.cardId}/elements/${elementId}/content`,
          "--data", JSON.stringify({ content, sequence }),
          "--as", this.as, "--json",
        ]);
        assertApiOk(res, "cardkit.element.content");
        return;
      } catch (err) {
        attempt++;
        if (attempt > MAX_UPDATE_RETRIES) {
          process.stderr.write(
            `lark-chat element update failed card=${this.cardId} el=${elementId} seq=${sequence}: ${err.message}\n`,
          );
          throw err;
        }
        await new Promise((r) => setTimeout(r, 200 * attempt));
      }
    }
  }

  /** 整卡更新：开卡结构同步、终态 close */
  async sendCardUpdate(card, sequence) {
    let attempt = 0;
    while (true) {
      try {
        const res = await larkCliJson([
          "api", "PUT", `/open-apis/cardkit/v1/cards/${this.cardId}`,
          "--data", JSON.stringify({
            card: { type: "card_json", data: JSON.stringify(card) },
            sequence,
          }),
          "--as", this.as, "--json",
        ]);
        assertApiOk(res, "cardkit.card.update");
        return;
      } catch (err) {
        attempt++;
        if (attempt > MAX_UPDATE_RETRIES) {
          process.stderr.write(`lark-chat card update failed card=${this.cardId} seq=${sequence}: ${err.message}\n`);
          throw err;
        }
        await new Promise((r) => setTimeout(r, 200 * attempt));
      }
    }
  }
}
