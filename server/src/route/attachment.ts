import type { FastifyInstance } from 'fastify';
import type { Readable } from 'node:stream';
import { getAttachmentConfig } from '../config.ts';
import {
  buildContentDisposition,
  isValidAttachmentId,
  makeAttachmentId,
  parseAttachmentName,
} from '../service/attachment.ts';
import { createAttachmentStream, getInfoAttachment, saveAttachment } from '../repo/attachment.ts';
import type { Attachment } from '../types.ts';

function toAttachment(meta: { id: string; name: string; mime: string; size: number }): Attachment {
  return {
    id: meta.id,
    name: meta.name,
    mime: meta.mime,
    size: meta.size,
    url: '/api/attachment/' + meta.id,
  };
}

export default async function routeAttachment(app: FastifyInstance): Promise<void> {
  const cfg = getAttachmentConfig();

  /* 独立封装作用域：只让附件路由接管原始二进制流，不影响其他接口的 JSON 解析。
     直接透传流给 handler，免引 multipart 依赖，也不受 Fastify 默认 1MB bodyLimit 约束。 */
  await app.register(async (scope) => {
    scope.addContentTypeParser('*', (_req, payload, done) => { done(null, payload); });

    scope.post<{ Querystring: { name?: string } }>('/api/attachment', async (req, reply) => {
      const parsed = parseAttachmentName(req.query?.name);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      const declared = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(declared) && declared > cfg.maxSize) {
        return reply.code(413).send({ error: `附件超过大小上限 ${cfg.maxSize} 字节` });
      }
      try {
        const id = makeAttachmentId(parsed.ext);
        const meta = await saveAttachment(req.body as Readable, id, parsed, cfg.maxSize, cfg.dir);
        return toAttachment(meta);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        req.log.warn({ err }, '附件上传失败');
        const over = msg.includes('超过大小上限');
        return reply.code(over ? 413 : 500).send({ error: over ? msg : '附件保存失败，请重试' });
      }
    });
  });

  app.get<{ Params: { id: string }; Querystring: { download?: string } }>(
    '/api/attachment/:id',
    async (req, reply) => {
      if (!isValidAttachmentId(req.params.id)) {
        return reply.code(400).send({ error: '附件 id 非法' });
      }
      const found = await getInfoAttachment(req.params.id, cfg.dir);
      if (!found) return reply.code(404).send({ error: '附件不存在' });
      const download = req.query?.download === '1' || !found.meta.image;
      return reply
        .header('Content-Type', found.meta.mime)
        .header('Content-Length', String(found.meta.size))
        .header('Content-Disposition', buildContentDisposition(found.meta.name, download))
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, max-age=31536000, immutable')
        .send(createAttachmentStream(found.filePath));
    },
  );
}
