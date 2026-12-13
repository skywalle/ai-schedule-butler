import fs from 'node:fs';
import path from 'node:path';

/* .env 存在才加载：不覆盖已有环境变量，process.loadEnvFile 需 Node 20.6+。 */
const envFile = path.resolve(import.meta.dirname, '../.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { getServerConfig, getAuthConfig } from './config.ts';
import { initSchema } from './db.ts';
import { migrateLegacyDeptEmp } from './repo/state.ts';
import routeState from './route/state.ts';
import routeStateEvent from './route/state-event.ts';
import routeOpLog from './route/op-log.ts';
import routeAttachment from './route/attachment.ts';
import { stateHub } from './service/state-hub.ts';
import routeAuth, { guard } from './route/auth.ts';
import routeUser from './route/user.ts';

async function main(): Promise<void> {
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
    app.addHook('onRequest', guard);
    await app.register(routeAuth);
    await app.register(routeUser);
  }
  await app.register(routeState);
  await app.register(routeStateEvent);
  await app.register(routeOpLog);
  await app.register(routeAttachment);
  app.addHook('onClose', async () => { stateHub.close(); });

  /* 生产模式一个进程同时供 API 与页面：存在 dist 就托管前端产物。 */
  const dist = path.resolve(import.meta.dirname, '../../dist');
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

main().catch((e: unknown) => {
  console.error('[server] 启动失败:', e instanceof Error ? e.message : String(e));
  process.exit(1);
});
