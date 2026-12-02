'use strict';

const { addOpLog, getListOpLog, ACTION_SET } = require('../repo/op-log');
const { toSafeInt } = require('../common');

/* 前端操作上报只收白名单动作；MCP 动作由 MCP 进程内部直写 repo，不走这个接口。 */
const POST_ACTION_SET = new Set([
  'add', 'quick-add', 'edit', 'delete', 'status', 'due', 'quad', 'assign', 'pomo', 'reply', 'bind',
]);

/* 校验失败返回文案而不是抛异常：与 route/state.js 的约定一致。 */
function checkLogBody(body) {
  if (!body || typeof body !== 'object') return '请求体必须是对象';
  if (!POST_ACTION_SET.has(body.action)) return '未知操作类型: ' + body.action;
  if (body.itemId !== undefined && body.itemId !== null &&
      !Number.isSafeInteger(body.itemId)) {
    return 'itemId 不是安全整数: ' + body.itemId;
  }
  if (body.itemTitle !== undefined && typeof body.itemTitle !== 'string') {
    return 'itemTitle 必须是字符串';
  }
  if (body.itemTitle && body.itemTitle.length > 500) {
    return 'itemTitle 超长（500）';
  }
  if (body.detail !== undefined && body.detail !== null) {
    if (typeof body.detail !== 'object') return 'detail 必须是对象';
    if (JSON.stringify(body.detail).length > 2000) return 'detail 超长（2000）';
  }
  return null;
}

module.exports = async function routeOpLog(app) {
  app.post('/api/log', async (req, reply) => {
    const err = checkLogBody(req.body);
    if (err) return reply.code(400).send({ error: err });
    const { action, itemId, itemTitle, detail } = req.body;
    /* actor 取自会话：未开登录时保持 NULL，日志照样能记。 */
    await addOpLog({
      action,
      actor: req.authUser || null,
      itemId: itemId === undefined ? null : itemId,
      itemTitle: itemTitle || '',
      detail,
    });
    return { ok: true };
  });

  app.get('/api/log', async (req, reply) => {
    const q = req.query || {};
    const action = q.action || '';
    if (action && action !== 'mcp' && !ACTION_SET.has(action)) {
      return reply.code(400).send({ error: '未知操作类型: ' + action });
    }
    let itemId;
    try {
      itemId = q.itemId === undefined ? undefined : toSafeInt(q.itemId, undefined, 'itemId');
    } catch (e) {
      return reply.code(400).send({ error: e.message });
    }
    const limit = Math.min(toSafeInt(q.limit, 100, 'limit'), 500);
    const offset = toSafeInt(q.offset, 0, 'offset');
    const logList = await getListOpLog({ action, itemId, limit, offset });
    return { logList };
  });
};
