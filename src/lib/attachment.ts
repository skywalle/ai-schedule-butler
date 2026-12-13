/* 附件纯逻辑：不碰 DOM，供面板与 node:test 共用。 */
import type { Attachment } from './types.ts';

export const ATTACHMENT_MAX_SIZE = 20 * 1024 * 1024;

const IMAGE_MIME_SET = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif',
]);

const IMAGE_EXT_SET = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif']);
const DOC_EXT_SET = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.zip',
]);

/* 与 server/src/service/attachment.ts 白名单保持一致。 */
export const ATTACHMENT_ACCEPT = [
  ...IMAGE_MIME_SET,
  ...IMAGE_EXT_SET,
  ...DOC_EXT_SET,
].join(',');

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export function isImageMime(mime: string | undefined): boolean {
  return !!mime && IMAGE_MIME_SET.has(mime.toLowerCase());
}

export function isImageAttachment(att: Attachment): boolean {
  return isImageMime(att.mime) || IMAGE_EXT_SET.has(extOf(att.name));
}

export function checkAttachmentFile(file: { name: string; size: number }): string | null {
  if (!file.name.trim()) return '文件名不能为空';
  if (file.size <= 0) return `「${file.name}」是空文件`;
  if (file.size > ATTACHMENT_MAX_SIZE) return `「${file.name}」超过 20MB 上限`;
  const ext = extOf(file.name);
  if (!IMAGE_EXT_SET.has(ext) && !DOC_EXT_SET.has(ext)) {
    return `「${file.name}」类型不支持，仅限图片与常用文档`;
  }
  return null;
}

export function fmtSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function extBadge(name: string): string {
  const ext = extOf(name).slice(1).toUpperCase();
  return ext || 'FILE';
}
