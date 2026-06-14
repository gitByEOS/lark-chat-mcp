/** 进程内流式卡片会话表（带 TTL 清理） */

import { randomUUID } from "node:crypto";
import { purgeStaleEntries } from "./ttl-map.mjs";

const SESSION_TTL_MS = 30 * 60 * 1000;

export class StreamSessions {
  constructor() {
    /** @type {Map<string, import('./card-stream.mjs').CardStream>} */
    this.streams = new Map();
    /** @type {Map<string, number>} */
    this.createdAt = new Map();
    /** 当前 progress 绑定的 stream_id */
    this.progressStreamId = null;
  }

  getProgressStream() {
    if (!this.progressStreamId) return null;
    return this.get(this.progressStreamId);
  }

  bindProgress(streamId) {
    this.progressStreamId = streamId;
  }

  unbindProgress(streamId) {
    if (this.progressStreamId === streamId) this.progressStreamId = null;
  }

  /** 测试 / 诊断快照 */
  readProgressSnapshot() {
    const stream = this.getProgressStream();
    if (!stream) return null;
    return {
      stream_id: stream.streamId,
      card_id: stream.cardId,
      messageId: stream.messageId,
      lines: [...stream.lines],
      sequence: stream.sequence,
    };
  }

  resetProgressForTest() {
    this.progressStreamId = null;
  }

  _purgeStale() {
    purgeStaleEntries(this.createdAt, SESSION_TTL_MS);
    for (const id of this.streams.keys()) {
      if (!this.createdAt.has(id)) this.streams.delete(id);
    }
  }

  /** 登记流会话，返回独立 stream_id（非 card_id） */
  set(stream) {
    this._purgeStale();
    const streamId = randomUUID();
    stream.streamId = streamId;
    this.streams.set(streamId, stream);
    this.createdAt.set(streamId, Date.now());
    return streamId;
  }

  get(streamId) {
    this._purgeStale();
    return this.streams.get(streamId) || null;
  }

  delete(streamId) {
    this.streams.delete(streamId);
    this.createdAt.delete(streamId);
    this.unbindProgress(streamId);
  }
}
