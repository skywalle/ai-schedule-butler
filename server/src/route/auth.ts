import { Issuer, generators } from 'openid-client';
import type { Client } from 'openid-client';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getAuthConfig } from '../config.ts';
import type { AuthConfig } from '../config.ts';
import { createSession, getSession, deleteSession } from '../repo/session.ts';
import { ensureUser, getInfoUser } from '../repo/user.ts';
import { bindEmpSso } from '../repo/state.ts';
import { stateHub, isLocalNotify } from '../service/state-hub.ts';

const SESSION_COOKIE = 'sid';
/* 登录事务临时态（state → nonce/PKCE）只放内存：进程重启只会让登录到一半的人重试一次。 */
interface PendingLogin {
  nonce: string
  codeVerifier: string
  expireAt: number
}

const pendingMap = new Map<string, PendingLogin>();
const PENDING_TTL_MS = 10 * 60 * 1000;

let clientPromise: Promise<Client> | null = null;

/* OIDC client 进程内缓存：discover 每个进程只做一次，失败不缓存结果。 */
function getClient(cfg: AuthConfig): Promise<Client> {
  if (!clientPromise) {
    clientPromise = Issuer.discover(cfg.issuerUrl).then((issuer) => new issuer.Client({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uris: [cfg.redirectUri],
      response_types: ['code'],
    }));
    clientPromise.catch(() => { clientPromise = null; });
  }
  return clientPromise;
}

function cookieOpts(cfg: AuthConfig) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: cfg.cookieSecure,
    maxAge: cfg.sessionTtlHours * 3600,
  };
}

function sweepPending() {
  const now = Date.now();
  for (const [k, v] of pendingMap) {
    if (v.expireAt <= now) pendingMap.delete(k);
  }
}

export default async function routeAuth(app: FastifyInstance): Promise<void> {
  const cfg = getAuthConfig();
  /* 未开认证：不注册路由与守卫，行为与加功能前完全一致。 */
  if (!cfg.enabled) return;

  const timer = setInterval(sweepPending, 60 * 1000);
  timer.unref();

  app.get('/api/auth/login', async (req, reply) => {
    const client = await getClient(cfg);
    const state = generators.state();
    const nonce = generators.nonce();
    const codeVerifier = generators.codeVerifier();
    pendingMap.set(state, { nonce, codeVerifier, expireAt: Date.now() + PENDING_TTL_MS });
    const url = client.authorizationUrl({
      scope: 'openid profile',
      state,
      nonce,
      code_challenge: generators.codeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
    return reply.redirect(url);
  });

  app.get<{ Querystring: { code?: string; state?: string } }>('/api/auth/callback', async (req, reply) => {
    const { code, state } = req.query;
    const pending = state ? pendingMap.get(state) : null;
    if (!code || !state || !pending) {
      return reply.code(400).send({ error: '登录回调无效，请从应用重新发起登录' });
    }
    pendingMap.delete(state);
    if (pending.expireAt <= Date.now()) {
      return reply.code(400).send({ error: '登录请求已过期，请重新登录' });
    }
    const client = await getClient(cfg);
    let tokenSet;
    try {
      tokenSet = await client.callback(cfg.redirectUri, { code, state }, {
        code_verifier: pending.codeVerifier,
        nonce: pending.nonce,
        state,
      });
    } catch (e) {
      /* OPError 带 error_description 等字段，全量打出便于对照群晖侧日志定位。 */
      const err = e as { message?: string; error_description?: string };
      req.log.warn({ err: e, desc: err.error_description || '' }, 'OIDC 回调换 token 失败');
      return reply.code(502).send({ error: '群晖登录校验失败: ' + (err.message || String(e)) });
    }
    const claims = tokenSet.claims();
    /* 群晖 SSO 的用户名在 username claim，其余 claim 做兜底。 */
    const username = claims.username || claims.preferred_username || claims.name || claims.sub;
    if (!username) {
      return reply.code(502).send({ error: '群晖未返回用户名' });
    }
    await ensureUser(String(username));
    const token = await createSession(String(username), cfg.sessionTtlHours);
    reply.setCookie(SESSION_COOKIE, token, cookieOpts(cfg));
    return reply.redirect('/');
  });

  app.get('/api/auth/logout', async (req, reply) => {
    await deleteSession(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    /* 只删本地会话不够：群晖 SSO 会话还在，守卫会把人自动登录回去。
       所以再跳群晖登出端点，把 SSO 会话一起杀掉。 */
    try {
      const client = await getClient(cfg);
      return reply.redirect(getLogoutTarget(client, cfg.redirectUri));
    } catch (e) {
      req.log.warn({ err: e }, '群晖登出端点不可用，仅退出本地会话');
      return reply.redirect('/api/auth/logged-out');
    }
  });

  /* 退出后的落地页：明确告诉用户已退出，避免立刻被守卫带去登录框。 */
  app.get('/api/auth/logged-out', async (req, reply) => {
    reply.type('text/html; charset=utf-8');
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>已退出登录</title></head>'
      + '<body style="margin:0;min-height:100vh;display:grid;place-items:center;'
      + 'font-family:system-ui,sans-serif;background:#f5f5f4;color:#1c1917">'
      + '<div style="text-align:center">'
      + '<p style="font-size:18px;margin:0 0 16px">已退出登录</p>'
      + '<a href="/api/auth/login" style="color:#b3402c">重新登录</a>'
      + '</div></body></html>';
  });

  app.get('/api/auth/me', async (req, reply) => {
    const session = await getSession(req.cookies[SESSION_COOKIE]);
    if (!session) return reply.code(401).send({ error: '未登录' });
    const user = await getInfoUser(session.username);
    return { username: session.username, role: user ? user.role : 'user' };
  });

  /* 自助绑定员工：登录人认领一位未绑定员工。guard 已保证登录，req.authUser 即本人。 */
  app.post<{ Body: { empId?: number } }>('/api/auth/bind', async (req, reply) => {
    const { empId } = req.body || {};
    if (!Number.isSafeInteger(empId)) {
      return reply.code(400).send({ error: 'empId 必须是安全整数' });
    }
    const result = await bindEmpSso({ empId: empId!, ssoUser: req.authUser! });
    if (result.code === 'ok') {
      stateHub.notifyChange('');
      return { ok: true, empName: result.empName };
    }
    if (result.code === 'emp-taken') {
      return reply.code(409).send({ error: '该员工已被其他账号绑定' });
    }
    if (result.code === 'user-bound') {
      return reply.code(400).send({ error: '当前账号已绑定员工「' + result.empName + '」，换绑请联系管理员' });
    }
    return reply.code(400).send({ error: '员工不存在或已被删除' });
  });

}

/* 登出回跳地址由回调地址推导：同源，不用再加环境变量。 */
export function getLogoutTarget(client: Pick<Client, 'endSessionUrl'>, redirectUri: string): string {
  return client.endSessionUrl({
    post_logout_redirect_uri: new URL(redirectUri).origin + '/api/auth/logged-out',
  });
}

/* 全局守卫须在根作用域 addHook：插件内注册只对本插件路由生效，罩不到别的路由。
   由 server.ts 在注册 cookie 插件后挂到根作用域。 */
export async function guard(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const url = req.raw.url || '';
  /* 登录、回调、退出、退出落地页都不拦：拦了退出流程会拿到 401 JSON。 */
  if (url.startsWith('/api/auth/login') || url.startsWith('/api/auth/callback')
      || url.startsWith('/api/auth/logout') || url.startsWith('/api/auth/logged-out')) {
    return;
  }
  /* MCP 进程直连本机回环通知状态变更：不带会话，也不经反代。 */
  if (url.startsWith('/api/state/notify') && isLocalNotify(req.ip, req.headers['x-forwarded-for'])) {
    return;
  }
  const session = await getSession(req.cookies[SESSION_COOKIE]);
  if (session) {
    /* 角色每次请求现读：管理员改了角色立即生效，不用等会话过期。 */
    const user = await getInfoUser(session.username);
    req.authUser = session.username;
    req.authRole = user ? user.role : 'user';
    return;
  }
  if (url.startsWith('/api/')) {
    return reply.code(401).send({ error: '未登录' });
  }
  return reply.redirect('/api/auth/login');
}
