/** Map 条目按时间戳 TTL 清理 */

export function purgeStaleEntries(map, ttlMs, now = Date.now()) {
  const cutoff = now - ttlMs;
  for (const [key, at] of map) {
    if (at < cutoff) map.delete(key);
  }
}
