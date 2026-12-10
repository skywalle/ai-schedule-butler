'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* .env 存在才加载：不覆盖已有环境变量，process.loadEnvFile 需 Node 20.6+。 */
const envFile = path.resolve(__dirname, '../.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const Fastify = require('fastify');
const fastifyStatic = require('@fastify/static');
const fastifyCookie = require('@fastify/cookie');
const { getServerConfig, getAuthConfig } = require('./config');
const { initSchema } = require('./db');
const { migrateLegacyDeptEmp } = require('./repo/state');
const routeState = require('./route/state');
const routeStateEvent = require('./route/state-event');
const routeOpLog = require('./route/op-log');
const { stateHub } = require('./service/state-hub');
const routeAuth = require('./route/auth');
const routeUser = require('./route/user');

async function main() {
  const cfg = getServerConfig();
  const authCfg = getAuthConfig();
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });

  /* 数据库不可用就拒绝启动：持久化是全栈化的核心，静默降级会丢数据。 */
  await initSchema();
  /* 老库部门员工内嵌在 payload：启动时搬进独立表，幂等。 */
  await migrateLegacyDeptEmp();
  if (authCfg.enabled) {
    /* cookie 插件须在守卫之前注册，守卫里 req.cookies 才可用。 */
    await app.register(fastifyCookie);
    app.addHook('onRequest', routeAuth.guard);
    await app.register(routeAuth);
    await app.register(routeUser);
  }
  await app.register(routeState);
  await app.register(routeStateEvent);
  await app.register(routeOpLog);
  app.addHook('onClose', async () => { stateHub.close(); });

  /* 生产模式一个进程同时供 API 与页面：存在 dist 就托管前端产物。 */
  const dist = path.resolve(__dirname, '../../dist');
  if (fs.existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    app.setNotFoundHandler((req, reply) => {
      if (req.raw.url && req.raw.url.startsWith('/api/')) {
        return reply.code(404).send({ error: '接口不存在: ' + req.raw.url });
      }
      return reply.sendFile('index.html');
    });
  }

  await app.listen({ port: cfg.port, host: cfg.host });
}

main().catch((e) => {
  console.error('[server] 启动失败:', e.message);
  process.exit(1);
});
