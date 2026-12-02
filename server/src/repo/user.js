'use strict';

const { getPool } = require('../db');

/* 用户角色：admin 管部门员工与用户角色，user 只管待办。
   角色每次请求从库里读，改角色立即生效，不缓存进会话。 */

const ROLE_ADMIN = 'admin';
const ROLE_USER = 'user';

/* 登录时登记：首个用户兜底成 admin，避免系统里没人能管角色。
   并发首登可能都看到 0 个 admin，后写覆盖先写，结果仍只有一个 admin。 */
async function ensureUser(username) {
  const pool = getPool();
  const [rows] = await pool.query(
    'SELECT role FROM app_user WHERE username = ?', [username]
  );
  if (rows.length) return;
  const [admins] = await pool.query(
    "SELECT COUNT(*) AS c FROM app_user WHERE role = ?", [ROLE_ADMIN]
  );
  const role = admins[0].c === 0 ? ROLE_ADMIN : ROLE_USER;
  await pool.query(
    'INSERT IGNORE INTO app_user (username, role) VALUES (?, ?)', [username, role]
  );
}

async function getInfoUser(username) {
  if (!username) return null;
  const [rows] = await getPool().query(
    'SELECT username, role FROM app_user WHERE username = ?', [username]
  );
  const row = rows[0];
  if (!row) return null;
  return { username: row.username, role: row.role };
}

async function getListUser() {
  const [rows] = await getPool().query(
    'SELECT username, role, created_at FROM app_user ORDER BY created_at, username'
  );
  return rows.map(r => ({ username: r.username, role: r.role }));
}

/* 角色值在这里收口校验：路由层不重复判断。 */
function checkRole(role) {
  return role === ROLE_ADMIN || role === ROLE_USER;
}

async function setRoleUser(username, role) {
  await getPool().query(
    'UPDATE app_user SET role = ? WHERE username = ?', [role, username]
  );
}

async function getCountAdmin() {
  const [rows] = await getPool().query(
    "SELECT COUNT(*) AS c FROM app_user WHERE role = ?", [ROLE_ADMIN]
  );
  return rows[0].c;
}

module.exports = {
  ROLE_ADMIN,
  ROLE_USER,
  ensureUser,
  getInfoUser,
  getListUser,
  setRoleUser,
  getCountAdmin,
  checkRole,
};
