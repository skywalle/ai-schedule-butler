import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_MAX_SIZE,
  checkAttachmentFile,
  extBadge,
  extOf,
  fmtSize,
  isImageAttachment,
  isImageMime,
} from './attachment.ts';
import type { Attachment } from './types.ts';

test('文件大小格式化：B / KB / MB 与异常值兜底', () => {
  assert.equal(fmtSize(0), '0 B');
  assert.equal(fmtSize(512), '512 B');
  assert.equal(fmtSize(2048), '2.0 KB');
  assert.equal(fmtSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(fmtSize(-1), '0 B');
  assert.equal(fmtSize(NaN), '0 B');
});

test('图片识别：仅放行安全位图 MIME，不内联 SVG', () => {
  assert.equal(isImageMime('image/png'), true);
  assert.equal(isImageMime('image/jpeg'), true);
  assert.equal(isImageMime('image/svg+xml'), false);
  assert.equal(isImageMime('application/pdf'), false);
  assert.equal(isImageMime(undefined), false);
  const att: Attachment = { id: 'a.jpg', name: '照片.JPG', mime: '', size: 10, url: '/api/attachment/a.jpg' };
  assert.equal(isImageAttachment(att), true);
});

test('上传前校验：放行图片与常用文档，拦截超限、空文件与危险扩展名', () => {
  assert.equal(checkAttachmentFile({ name: '截图.png', size: 1024 }), null);
  assert.equal(checkAttachmentFile({ name: '需求 v2.PDF', size: ATTACHMENT_MAX_SIZE }), null);
  assert.equal(checkAttachmentFile({ name: '周报.docx', size: 3000 }), null);
  assert.match(checkAttachmentFile({ name: '空.txt', size: 0 }) || '', /空文件/);
  assert.match(checkAttachmentFile({ name: '大.zip', size: ATTACHMENT_MAX_SIZE + 1 }) || '', /超过 20MB/);
  assert.match(checkAttachmentFile({ name: '病毒.exe', size: 10 }) || '', /类型不支持/);
  assert.match(checkAttachmentFile({ name: '页面.html', size: 10 }) || '', /类型不支持/);
});

test('扩展名与选择器：大小写归一，accept 覆盖图片与文档', () => {
  assert.equal(extOf('报告.Final.DOCX'), '.docx');
  assert.equal(extOf('无扩展名'), '');
  assert.equal(extBadge('报告.Pdf'), 'PDF');
  assert.equal(extBadge('无扩展名'), 'FILE');
  for (const token of ['image/png', '.pdf', '.docx', '.xlsx', '.pptx', '.txt', '.zip']) {
    assert.ok(ATTACHMENT_ACCEPT.includes(token), token);
  }
});
