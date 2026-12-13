import path from 'node:path';
import { toSafeInt } from './common.ts';

export interface ServerConfig {
  host: string
  port: number
}

export interface AttachmentConfig {
  dir: string
  maxSize: number
}

export interface AuthConfig {
  enabled: boolean
  issuerUrl: string
  clientId: string
  clientSecret: string
  redirectUri: string
  sessionTtlHours: number
  cookieSecure: boolean
}

export interface DbConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
  connectionLimit: number
}

/* 配置统一走环境变量：本地默认值保证开箱即用，部署时按需覆盖。 */
export function getServerConfig(): ServerConfig {
  return {
    host: process.env.SERVER_HOST || '0.0.0.0',
    port: toSafeInt(process.env.SERVER_PORT, 8787, 'SERVER_PORT'),
  };
}

/* 认证配置：AUTH_ENABLED 打开时 OIDC 四项必填，缺了启动即抛错，避免静默裸奔。 */
export function getAuthConfig(): AuthConfig {
  let issuerUrl = (process.env.OIDC_ISSUER_URL || '').trim();
  /* 群晖页面直接展示完整 well-known 地址，剥掉后缀统一成 issuer 基础地址。 */
  const wellKnownSuffix = '/.well-known/openid-configuration';
  if (issuerUrl.endsWith(wellKnownSuffix)) issuerUrl = issuerUrl.slice(0, -wellKnownSuffix.length);
  issuerUrl = issuerUrl.replace(/\/+$/, '');
  const cfg: AuthConfig = {
    enabled: process.env.AUTH_ENABLED === 'true',
    issuerUrl,
    clientId: process.env.OIDC_CLIENT_ID || '',
    clientSecret: process.env.OIDC_CLIENT_SECRET || '',
    redirectUri: process.env.OIDC_REDIRECT_URI || '',
    sessionTtlHours: toSafeInt(process.env.SESSION_TTL_HOURS, 168, 'SESSION_TTL_HOURS'),
    /* Secure Cookie 只在 HTTPS 站点下能写入，交给部署方按实际协议显式打开。 */
    cookieSecure: process.env.AUTH_COOKIE_SECURE === 'true',
  };
  if (cfg.enabled) {
    const missing: string[] = [];
    if (!cfg.issuerUrl) missing.push('OIDC_ISSUER_URL');
    if (!cfg.clientId) missing.push('OIDC_CLIENT_ID');
    if (!cfg.clientSecret) missing.push('OIDC_CLIENT_SECRET');
    if (!cfg.redirectUri) missing.push('OIDC_REDIRECT_URI');
    if (missing.length) {
      throw new Error('AUTH_ENABLED=true 但缺少配置: ' + missing.join(', '));
    }
  }
  return cfg;
}

/* 附件存本地磁盘：二进制不进整包 JSON，避免撑爆 localStorage 与数据库行。 */
export function getAttachmentConfig(): AttachmentConfig {
  return {
    dir: process.env.ATTACHMENT_DIR || path.resolve(import.meta.dirname, '../data/attachment'),
    maxSize: toSafeInt(process.env.ATTACHMENT_MAX_SIZE, 20 * 1024 * 1024, 'ATTACHMENT_MAX_SIZE'),
  };
}

export function getDbConfig(): DbConfig {
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: toSafeInt(process.env.MYSQL_PORT, 3306, 'MYSQL_PORT'),
    user: process.env.MYSQL_USER || 'todo',
    password: process.env.MYSQL_PASSWORD || 'todo_day',
    database: process.env.MYSQL_DATABASE || 'ai-schedule-butler',
    connectionLimit: toSafeInt(process.env.MYSQL_CONNECTION_LIMIT, 5, 'MYSQL_CONNECTION_LIMIT'),
  };
}
