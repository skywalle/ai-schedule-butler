import mysql from 'mysql2/promise';
import type { Pool } from 'mysql2/promise';
import { getDbConfig } from './config.ts';

let pool: Pool | null = null;

/* 连接池做成模块级单例：路由与仓储共用，避免每请求新建连接拖垮库。 */
export function getPool(): Pool {
  if (!pool) {
    const cfg = getDbConfig();
    pool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      connectionLimit: cfg.connectionLimit,
      waitForConnections: true,
      charset: 'utf8mb4',
    });
  }
  return pool;
}

/* 建表幂等：首次启动或库被清空时都能自愈，不用手工执行 SQL。 */
export async function initSchema(): Promise<void> {
  const sql = `
    CREATE TABLE IF NOT EXISTS todo_state (
      id BIGINT PRIMARY KEY,
      payload JSON NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(sql);
  /* 会话表：token 只存 sha256 摘要，原值只在 Cookie 里流转。时间一律上海 wall-clock。 */
  const sessionSql = `
    CREATE TABLE IF NOT EXISTS session (
      token CHAR(64) PRIMARY KEY,
      username VARCHAR(128) NOT NULL,
      expire_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(sessionSql);
  /* 用户角色表：role 只有 admin/user，登录时自动登记，首个用户兜底成 admin。 */
  const userSql = `
    CREATE TABLE IF NOT EXISTS app_user (
      username VARCHAR(128) PRIMARY KEY,
      role VARCHAR(16) NOT NULL DEFAULT 'user',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(userSql);
  /* 部门与员工独立成表：id 由前端 nid 发号，不用自增；sso_user 唯一，NULL 为未绑定。 */
  const deptSql = `
    CREATE TABLE IF NOT EXISTS dept (
      id BIGINT PRIMARY KEY,
      n VARCHAR(255) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(deptSql);
  const empSql = `
    CREATE TABLE IF NOT EXISTS emp (
      id BIGINT PRIMARY KEY,
      n VARCHAR(255) NOT NULL,
      dept_id BIGINT NOT NULL,
      sso_user VARCHAR(128) NULL,
      UNIQUE KEY uk_emp_sso_user (sso_user),
      CONSTRAINT fk_emp_dept FOREIGN KEY (dept_id) REFERENCES dept (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(empSql);
  /* 操作日志：谁在何时对哪个任务做了什么。时间存上海 wall-clock，与全局约定一致。 */
  const opLogSql = `
    CREATE TABLE IF NOT EXISTS op_log (
      id BIGINT PRIMARY KEY AUTO_INCREMENT,
      at DATETIME NOT NULL,
      actor VARCHAR(128) NULL,
      action VARCHAR(32) NOT NULL,
      item_id BIGINT NULL,
      item_title VARCHAR(512) NOT NULL DEFAULT '',
      detail JSON NULL,
      KEY idx_op_log_at (at),
      KEY idx_op_log_item (item_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
  await getPool().query(opLogSql);
  await getPool().query(sql);
}

export async function ping(): Promise<void> {
  await getPool().query('SELECT 1');
}
