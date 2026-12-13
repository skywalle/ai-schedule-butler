import crypto from 'node:crypto';
import { getPool } from '../db.ts';
import { formatLocalDateTime } from '../common.ts';
import type { SessionRow } from '../types.ts';

/* 登录会话：浏览器持原始 token，库里只存 sha256 摘要，泄库不泄会话。 */

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(username: string, ttlHours: number): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expireAt = formatLocalDateTime(new Date(Date.now() + ttlHours * 3600 * 1000));
  await getPool().query(
    'INSERT INTO session (token, username, expire_at) VALUES (?, ?, ?)',
    [hashToken(token), username, expireAt],
  );
  return token;
}

export async function getSession(token: string | undefined): Promise<{ username: string } | null> {
  if (!token) return null;
  const now = formatLocalDateTime(new Date());
  const [rows] = await getPool().query<SessionRow[]>(
    'SELECT username FROM session WHERE token = ? AND expire_at > ?',
    [hashToken(token), now],
  );
  const row = rows[0];
  if (!row) return null;
  return { username: row.username };
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await getPool().query('DELETE FROM session WHERE token = ?', [hashToken(token)]);
}
