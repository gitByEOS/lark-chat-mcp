/** CardKit 2.0 流式 markdown 卡片 */

export const BODY_ELEMENT_ID = "body_md";
export const FOOTER_ELEMENT_ID = "footer_md";
/** CardKit 流式 content 上限 */
export const TEXT_MAX = 100_000;

const IMG_KEY_RE = /^img_[a-zA-Z0-9_]+$/;

const STREAMING_CONFIG = {
  print_frequency_ms: { default: 70, android: 70, ios: 70, pc: 70 },
  print_step: { default: 1, android: 1, ios: 1, pc: 1 },
  print_strategy: "delay",
};

function truncate(text, max) {
  if (!text || text.length <= max) return text || "";
  return `${text.slice(0, max - 1)}…`;
}

/** 摘要预览：去掉 markdown 标记，避免聊天栏出现 raw 语法 */
export function stripMarkdownForSummary(text) {
  if (!text) return "";
  return text
    .replace(/```[\s\S]*?```/g, "[代码]")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 非 image_key 的图片语法降级为纯文本（飞书仅支持 image_key） */
export function normalizeCardImages(text) {
  if (!text) return text;
  return text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (full, alt, target) => {
    if (IMG_KEY_RE.test(target.trim())) return full;
    const label = (alt || "").trim();
    return label ? `${label}（图片需 image_key，不支持 URL）` : "（图片需 image_key，不支持 URL）";
  });
}

/** 围栏代码块：开闭标记行首、去掉围栏前后多余空白（官方流式更新要求） */
export function normalizeCodeBlocks(text) {
  if (!text) return text;
  let out = text;
  out = out.replace(/^[ \t]+(```)/gm, "$1");
  out = out.replace(/(```)[ \t]*$/gm, "$1");
  out = out.replace(/\n[ \t]+\n(?=```)/g, "\n\n");
  out = out.replace(/(```[a-zA-Z0-9_-]*)\n[ \t]+/g, "$1\n");
  out = out.replace(/[ \t]+\n(```\s*$)/gm, "\n$1");
  return out;
}

/** 出站前统一规范化 */
export function prepareCardContent(text) {
  const raw = truncate(text, TEXT_MAX) || "✍️ 生成中…";
  return normalizeCodeBlocks(normalizeCardImages(raw));
}

function buildFooterElement(footer) {
  const text = (footer || "").trim();
  if (!text) return null;
  return {
    tag: "markdown",
    content: text,
    element_id: FOOTER_ELEMENT_ID,
    text_size: "notation",
  };
}

/**
 * @param {string} text 正文（累积全文）
 * @param {{ streaming?: boolean, footer?: string | null, summary?: string }} [opts]
 */
export function buildStreamingCard(text, { streaming = true, footer = null, summary } = {}) {
  const body = prepareCardContent(text);
  const elements = [{ tag: "markdown", content: body, element_id: BODY_ELEMENT_ID }];
  const footerEl = buildFooterElement(footer);
  if (footerEl) elements.push(footerEl);

  const preview = summary || stripMarkdownForSummary(body) || "生成中";
  return {
    schema: "2.0",
    config: {
      streaming_mode: streaming,
      ...(streaming ? { streaming_config: STREAMING_CONFIG } : {}),
      summary: { content: truncate(preview, 80) },
    },
    body: { elements },
  };
}
