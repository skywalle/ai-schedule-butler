'use strict';

const LOOPBACK_SET = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/* 进程内 SSE 广播中心：网页保存与 MCP 写库后通知其他页面拉取最新状态。
   不依赖 Fastify 与数据库，方便用 node:test 直接验证防抖与回显抑制。 */
function createStateHub({ debounceMs = 150, heartbeatMs = 25000 } = {}) {
  const clientMap = new Map();
  const sourceSet = new Set();
  let timer = null;
  let heartbeatTimer = null;

  function stopHeartbeatIfIdle() {
    if (clientMap.size > 0 || !heartbeatTimer) return;
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  function removeClient(id) {
    clientMap.delete(id);
    stopHeartbeatIfIdle();
  }

  function sendPing() {
    for (const [id, client] of clientMap) {
      try {
        client.write(': ping\n\n');
      } catch {
        removeClient(id);
      }
    }
  }

  function ensureHeartbeat() {
    if (heartbeatTimer || clientMap.size === 0) return;
    heartbeatTimer = setInterval(sendPing, heartbeatMs);
    heartbeatTimer.unref?.();
  }

  function addClient(id, write, end) {
    if (!id) return;
    /* 同一标签页重连时先结束旧连接，避免重复推送。 */
    clientMap.get(id)?.end();
    clientMap.set(id, { write, end });
    write('retry: 3000\n\n');
    ensureHeartbeat();
  }

  function flush() {
    timer = null;
    /* 窗口内只有自己保存过才跳过自己；若还有别人的保存，自己也必须拉取。 */
    const onlySelf = sourceSet.size === 1;
    const sourceId = onlySelf ? [...sourceSet][0] : '';
    sourceSet.clear();
    for (const [id, client] of clientMap) {
      if (onlySelf && id === sourceId) continue;
      try {
        client.write('event: state-changed\ndata: {}\n\n');
      } catch {
        removeClient(id);
      }
    }
  }

  function notifyChange(sourceId = '') {
    if (sourceId) sourceSet.add(sourceId);
    if (timer) return;
    timer = setTimeout(flush, debounceMs);
    timer.unref?.();
  }

  function hasTimer() {
    return heartbeatTimer !== null;
  }

  function close() {
    if (timer) clearTimeout(timer);
    timer = null;
    sourceSet.clear();
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    for (const client of clientMap.values()) client.end();
    clientMap.clear();
  }

  return { addClient, removeClient, notifyChange, hasTimer, close };
}

/* 反代会带 X-Forwarded-For；本机进程直连 127.0.0.1 时没有该头。
   未开 trustProxy 时 req.ip 是真实 TCP 对端，局域网请求无法伪造回环地址。 */
function isLocalNotify(ip, forwardedFor) {
  return LOOPBACK_SET.has(ip) && !forwardedFor;
}

const stateHub = createStateHub();

module.exports = { stateHub, createStateHub, isLocalNotify };
