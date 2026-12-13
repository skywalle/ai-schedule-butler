import type { FastifyInstance } from 'fastify';
import { stateHub, isLocalNotify } from '../service/state-hub.ts';

let anonSeq = 0;

export default async function routeStateEvent(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { clientId?: string } }>('/api/state/event', async (req, reply) => {
    const raw = reply.raw;
    /* hijack 阻止 Fastify 自动收尾；setTimeout(0) 防 Node 请求超时杀掉长连接。 */
    reply.hijack();
    raw.setTimeout(0);
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      /* 群晖/nginx 反代会缓冲代理响应，关掉才能即时下发事件。 */
      'X-Accel-Buffering': 'no',
    });
    const queryId = typeof req.query?.clientId === 'string' ? req.query.clientId.trim() : '';
    const clientId = queryId || 'anon-' + (++anonSeq);
    stateHub.addClient(clientId, chunk => raw.write(chunk), () => raw.end());
    raw.on('close', () => stateHub.removeClient(clientId));
  });

  /* MCP 与网页服务是两个进程：MCP 直写数据库后打本机回环通知，触发网页即时拉取。 */
  app.post('/api/state/notify', async (req, reply) => {
    if (!isLocalNotify(req.ip, req.headers['x-forwarded-for'])) {
      return reply.code(403).send({ error: '仅允许本机直连通知' });
    }
    stateHub.notifyChange('');
    return { ok: true };
  });
}
