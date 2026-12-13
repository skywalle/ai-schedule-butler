import { getPool } from '../db.ts';
import type { CountRow, UserRole, UserRow } from '../types.ts';

/* 用户角色：admin 管部门员工与用户角色，user 只管待办。
   角色每次请求从库里读，改角色立即生效，不缓存进会话。 */

export const ROLE_ADMIN: UserRole = 'admin';
export const ROLE_USER: UserRole = 'user';

/* 登录时登记：首个用户兜底成 admin，避免系统里没人能管角色。
   并发首登可能都看到 0 个 admin，后写覆盖先写，结果仍只有一个 admin。 */
export async function ensureUser(username: string): Promise<void> {
  const pool = getPool();
  const [rows] = await pool.query<UserRow[]>(
    'SELECT role FROM app_user WHERE username = ?', [username]
  );
  if (rows.length) return;
  const [admins] = await pool.query<CountRow[]>(
    'SELECT COUNT(*) AS c FROM app_user WHERE role = ?', [ROLE_ADMIN]
  );
  const role = admins[0].c === 0 ? ROLE_ADMIN : ROLE_USER;
  await pool.query(
    'INSERT IGNORE INTO app_user (username, role) VALUES (?, ?)', [username, role]
  );
}

export async function getInfoUser(username: string | undefined): Promise<{ username: string; role: UserRole } | null> {
  if (!username) return null;
  const [rows] = await getPool().query<UserRow[]>(
    'SELECT username, role FROM app_user WHERE username = ?', [username]
  );
  const row = rows[0];
  if (!row) return null;
  return { username: row.username, role: row.role };
}

export async function getListUser(): Promise<{ username: string; role: UserRole }[]> {
  const [rows] = await getPool().query<UserRow[]>(
    'SELECT username, role, created_at FROM app_user ORDER BY created_at, username'
  );
  return rows.map(r => ({ username: r.username, role: r.role }));
}

/* 角色值在这里收口校验：路由层不重复判断。 */
export function checkRole(role: unknown): role is UserRole {
  return role === ROLE_ADMIN || role === ROLE_USER;
}

export async function setRoleUser(username: string, role: UserRole): Promise<void> {
  await getPool().query(
    'UPDATE app_user SET role = ? WHERE username = ?', [role, username]
  );
}

export async function getCountAdmin(): Promise<number> {
  const [rows] = await getPool().query<CountRow[]>(
    'SELECT COUNT(*) AS c FROM app_user WHERE role = ?', [ROLE_ADMIN]
  );
  return rows[0].c;
}
