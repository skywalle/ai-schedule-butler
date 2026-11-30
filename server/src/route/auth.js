'use strict';

const { Issuer, generators } = require('openid-client');
const { getAuthConfig } = require('../config');
const { createSession, getSession, deleteSession } = require('../repo/session');

const SESSION_COOKIE = 'sid';
/* 登录事务临时态（state → nonce/PKCE）只放内存：进程重启只会让登录到一半的人重试一次。 */
const pendingMap = new Map();
const PENDING_TTL_MS = 10 * 60 * 1000;

let clientPromise = null;

/* OIDC client 进程内缓存：discover 每个进程只做一次，失败不缓存结果。 */
function getClient(cfg) {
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

function cookieOpts(cfg) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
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

module.exports = async function routeAuth(app) {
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

  app.get('/api/auth/callback', async (req, reply) => {
    const { code, state } = req.query;
    const pending = state ? pendingMap.get(state) : null;
    if (!code || !pending) {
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
      req.log.warn({ err: e, desc: e.error_description || '' }, 'OIDC 回调换 token 失败');
      return reply.code(502).send({ error: '群晖登录校验失败: ' + e.message });
    }
    const claims = tokenSet.claims();
    /* 群晖 SSO 的用户名在 username claim，其余 claim 做兜底。 */
    const username = claims.username || claims.preferred_username || claims.name || claims.sub;
    if (!username) {
      return reply.code(502).send({ error: '群晖未返回用户名' });
    }
    const token = await createSession(String(username), cfg.sessionTtlHours);
    reply.setCookie(SESSION_COOKIE, token, cookieOpts(cfg));
    return reply.redirect('/');
  });

  app.get('/api/auth/logout', async (req, reply) => {
    await deleteSession(req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.redirect('/');
  });

  app.get('/api/auth/me', async (req, reply) => {
    const session = await getSession(req.cookies[SESSION_COOKIE]);
    if (!session) return reply.code(401).send({ error: '未登录' });
    return { username: session.username };
  });

};

/* 全局守卫须在根作用域 addHook：插件内注册只对本插件路由生效，罩不到别的路由。
   由 server.js 在注册 cookie 插件后挂到根作用域。 */
async function guard(req, reply) {
  const url = req.raw.url || '';
  if (url.startsWith('/api/auth/login') || url.startsWith('/api/auth/callback')) return;
  const session = await getSession(req.cookies[SESSION_COOKIE]);
  if (session) {
    req.authUser = session.username;
    return;
  }
  if (url.startsWith('/api/')) {
    return reply.code(401).send({ error: '未登录' });
  }
  return reply.redirect('/api/auth/login');
}

module.exports.guard = guard;
