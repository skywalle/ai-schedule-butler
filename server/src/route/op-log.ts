import type { FastifyInstance } from 'fastify';
import { addOpLog, getListOpLog, ACTION_SET } from '../repo/op-log.ts';
import { toSafeInt } from '../common.ts';

/* 前端操作上报只收白名单动作；MCP 动作由 MCP 进程内部直写 repo，不走这个接口。 */
const POST_ACTION_SET = new Set([
  'add', 'quick-add', 'edit', 'delete', 'status', 'due', 'quad', 'assign', 'pomo', 'reply', 'bind',
]);

interface LogBody {
  action?: string
  itemId?: number | null
  itemTitle?: string
  detail?: Record<string, unknown> | null
}

/* 校验失败返回文案而不是抛异常：与 route/state.ts 的约定一致。 */
function checkLogBody(body: unknown): string | null {
  if (!body || typeof body !== 'object') return '请求体必须是对象';
  const b = body as LogBody;
  if (!b.action || !POST_ACTION_SET.has(b.action)) return '未知操作类型: ' + String(b.action);
  if (b.itemId !== undefined && b.itemId !== null &&
      !Number.isSafeInteger(b.itemId)) {
    return 'itemId 不是安全整数: ' + String(b.itemId);
  }
  if (b.itemTitle !== undefined && typeof b.itemTitle !== 'string') {
    return 'itemTitle 必须是字符串';
  }
  if (b.itemTitle && b.itemTitle.length > 500) {
    return 'itemTitle 超长（500）';
  }
  if (b.detail !== undefined && b.detail !== null) {
    if (typeof b.detail !== 'object') return 'detail 必须是对象';
    if (JSON.stringify(b.detail).length > 2000) return 'detail 超长（2000）';
  }
  return null;
}

export default async function routeOpLog(app: FastifyInstance): Promise<void> {
  app.post<{ Body: LogBody }>('/api/log', async (req, reply) => {
    const err = checkLogBody(req.body);
    if (err) return reply.code(400).send({ error: err });
    const { action, itemId, itemTitle, detail } = req.body;
    /* actor 取自会话：未开登录时保持 NULL，日志照样能记。 */
    await addOpLog({
      action: action!,
      actor: req.authUser || null,
      itemId: itemId === undefined ? null : itemId,
      itemTitle: itemTitle || '',
      detail,
    });
    return { ok: true };
  });

  app.get<{ Querystring: Record<string, string | undefined> }>('/api/log', async (req, reply) => {
    const q = req.query || {};
    const action = q.action || '';
    if (action && action !== 'mcp' && !ACTION_SET.has(action)) {
      return reply.code(400).send({ error: '未知操作类型: ' + action });
    }
    let itemId: number | undefined;
    try {
      itemId = q.itemId === undefined ? undefined : toSafeInt(q.itemId, undefined, 'itemId');
    } catch (e) {
      return reply.code(400).send({ error: e instanceof Error ? e.message : String(e) });
    }
    const limit = Math.min(toSafeInt(q.limit, 100, 'limit'), 500);
    const offset = toSafeInt(q.offset, 0, 'offset');
    const logList = await getListOpLog({ action, itemId, limit, offset });
    return { logList };
  });
}
