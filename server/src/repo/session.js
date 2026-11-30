'use strict';

const crypto = require('node:crypto');
const { getPool } = require('../db');
const { formatLocalDateTime } = require('../common');

/* 登录会话：浏览器持原始 token，库里只存 sha256 摘要，泄库不泄会话。 */

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createSession(username, ttlHours) {
  const token = crypto.randomBytes(32).toString('hex');
  const expireAt = formatLocalDateTime(new Date(Date.now() + ttlHours * 3600 * 1000));
  await getPool().query(
    'INSERT INTO session (token, username, expire_at) VALUES (?, ?, ?)',
    [hashToken(token), username, expireAt],
  );
  return token;
}

async function getSession(token) {
  if (!token) return null;
  const now = formatLocalDateTime(new Date());
  const [rows] = await getPool().query(
    'SELECT username FROM session WHERE token = ? AND expire_at > ?',
    [hashToken(token), now],
  );
  const row = rows[0];
  if (!row) return null;
  return { username: row.username };
}

async function deleteSession(token) {
  if (!token) return;
  await getPool().query('DELETE FROM session WHERE token = ?', [hashToken(token)]);
}

module.exports = { createSession, getSession, deleteSession };
