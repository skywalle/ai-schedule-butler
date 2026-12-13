import { randomUUID } from 'node:crypto';

/* 位图可安全内联预览：不含脚本能力，配合 nosniff 防止浏览器嗅探成 HTML。 */
const IMAGE_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

/* 常用文档默认走下载：PDF/文本若内联可能被浏览器按主动内容渲染，统一附件 disposition。 */
const DOC_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.zip': 'application/zip',
};

const EXT_MIME_MAP: Record<string, string> = { ...IMAGE_MIME_MAP, ...DOC_MIME_MAP };
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const NAME_MAX_LEN = 255;

export type AttachmentNameResult =
  | { ok: true; name: string; ext: string; mime: string; image: boolean }
  | { ok: false; error: string };

/* 文件名只取最后一段并去控制字符：防路径穿越与响应头注入。 */
export function parseAttachmentName(raw: unknown): AttachmentNameResult {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: '缺少文件名 name' };
  const base = raw.split(/[\\/]/).pop() || '';
  const name = base.replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!name || name === '.' || name === '..') return { ok: false, error: '文件名无效' };
  if (name.length > NAME_MAX_LEN) return { ok: false, error: `文件名超出上限 ${NAME_MAX_LEN}` };
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : '';
  const mime = EXT_MIME_MAP[ext];
  if (!mime) return { ok: false, error: '不支持的文件类型: ' + (ext || '无扩展名') };
  return { ok: true, name, ext, mime, image: ext in IMAGE_MIME_MAP };
}

export function isValidAttachmentId(id: unknown): id is string {
  return typeof id === 'string' && ID_PATTERN.test(id) && !id.includes('..');
}

export function makeAttachmentId(ext: string): string {
  return randomUUID() + ext;
}

/* 中文名走 RFC 5987 filename*，同时给老客户端留 ASCII 兜底名。 */
export function buildContentDisposition(name: string, download: boolean): string {
  const kind = download ? 'attachment' : 'inline';
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'attachment';
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
