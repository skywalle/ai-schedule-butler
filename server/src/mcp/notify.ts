import { getServerConfig } from '../config.ts';

/* MCP 直写数据库后通知同机 Fastify 广播 SSE。
   Web 服务可能没启动：连接失败不影响写库结果，网页有 20 秒轮询兜底。 */
export async function notifyWebServer(): Promise<void> {
  const { port } = getServerConfig();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/state/notify`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) {
      console.error(`[mcp] 状态推送通知被拒: HTTP ${res.status}`);
    }
  } catch (e) {
    const err = e as { name?: string; message?: string; cause?: { code?: string } };
    if (err.name !== 'AbortError' && err.cause?.code !== 'ECONNREFUSED') {
      console.error('[mcp] 状态推送通知异常:', err.message);
    }
  }
}
