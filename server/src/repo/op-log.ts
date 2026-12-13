import { getPool } from '../db.ts';
import { formatLocalDateTime } from '../common.ts';
import type { OpLogEntry, OpLogItem, OpLogQuery, OpLogRow } from '../types.ts';

/* 操作动作白名单：路由层与 MCP 共用，防止脏 action 写进库。 */
export const ACTION_SET: Set<string> = new Set([
  'add', 'quick-add', 'edit', 'delete', 'status', 'due', 'quad', 'assign', 'pomo', 'reply', 'bind',
  'mcp-add', 'mcp-batch-add', 'mcp-patch', 'mcp-status', 'mcp-assign', 'mcp-delete',
  'mcp-reply', 'mcp-bind',
]);

/* 日志时间锁死上海 wall-clock，与 formatLocalDateTime 的全局约定一致。 */
export async function addOpLog(entry: OpLogEntry): Promise<void> {
  if (!ACTION_SET.has(entry.action)) {
    throw new Error('未知操作类型: ' + entry.action);
  }
  const pool = getPool();
  const detail = entry.detail === undefined || entry.detail === null
    ? null
    : JSON.stringify(entry.detail);
  await pool.query(
    'INSERT INTO op_log (at, actor, action, item_id, item_title, detail) VALUES (?, ?, ?, ?, ?, ?)',
    [
      formatLocalDateTime(new Date()),
      entry.actor || null,
      entry.action,
      entry.itemId === undefined ? null : entry.itemId,
      entry.itemTitle || '',
      detail,
    ]
  );
}

/* mysql2 对 JSON 列多数驱动版本已返回对象，字符串兜底解析。 */
function parseDetail(detail: string | Record<string, unknown> | null): Record<string, unknown> | null {
  return typeof detail === 'string' ? JSON.parse(detail) as Record<string, unknown> : detail;
}

/* 按时间倒序分页：at 相同用 id 倒序兜底，保证翻页顺序稳定。 */
export async function getListOpLog(query: OpLogQuery): Promise<OpLogItem[]> {
  const condList: string[] = [];
  const paramList: (string | number)[] = [];
  if (query.action === 'mcp') {
    /* 筛选 chip 的「MCP」是伪动作：匹配所有 mcp- 前缀。 */
    condList.push("action LIKE 'mcp-%'");
  } else if (query.action) {
    condList.push('action = ?');
    paramList.push(query.action);
  }
  if (query.itemId !== undefined) {
    condList.push('item_id = ?');
    paramList.push(query.itemId);
  }
  const where = condList.length ? ' WHERE ' + condList.join(' AND ') : '';
  const limit = query.limit;
  const offset = query.offset;
  const pool = getPool();
  const [rowList] = await pool.query<OpLogRow[]>(
    `SELECT id, at, actor, action, item_id, item_title, detail FROM op_log${where} ` +
    'ORDER BY at DESC, id DESC LIMIT ? OFFSET ?',
    [...paramList, limit, offset]
  );
  return rowList.map(r => ({
    id: r.id,
    at: formatLocalDateTime(r.at),
    actor: r.actor,
    action: r.action,
    itemId: r.item_id,
    itemTitle: r.item_title,
    detail: parseDetail(r.detail),
  }));
}
