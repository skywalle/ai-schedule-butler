import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  buildContentDisposition,
  isValidAttachmentId,
  makeAttachmentId,
  parseAttachmentName,
} from '../src/service/attachment.ts';
import { createAttachmentStream, getInfoAttachment, saveAttachment } from '../src/repo/attachment.ts';
import { checkAttachmentList } from '../src/repo/check-state.ts';
import type { Attachment } from '../src/types.ts';

async function makeTempDir(): Promise<string> {
  return fs.promises.mkdtemp(path.join(os.tmpdir(), 'dgj-attachment-'));
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunkList: Buffer[] = [];
  for await (const chunk of stream) chunkList.push(Buffer.from(chunk));
  return Buffer.concat(chunkList);
}

test('文件名解析：放行图片与常用文档，剥掉路径与控制字符', () => {
  const png = parseAttachmentName('../../截图 01.PNG\x00');
  assert.deepEqual(png, { ok: true, name: '截图 01.PNG', ext: '.png', mime: 'image/png', image: true });
  const docx = parseAttachmentName('C:\\fakepath\\周报.docx');
  assert.equal(docx.ok, true);
  if (docx.ok) {
    assert.equal(docx.name, '周报.docx');
    assert.equal(docx.image, false);
  }
  assert.equal(parseAttachmentName('说明.md').ok, true);
  assert.equal(parseAttachmentName('报表.xlsx').ok, true);
});

test('文件名解析：拦截可执行文件、网页脚本与超长名', () => {
  for (const bad of ['a.exe', 'a.html', 'a.svg', '无扩展名', '', '../..']) {
    assert.equal(parseAttachmentName(bad).ok, false, bad);
  }
  assert.equal(parseAttachmentName('a'.repeat(256) + '.png').ok, false);
});

test('附件 id 校验与下载头：拦截目录穿越，中文名走 RFC 5987', () => {
  const id = makeAttachmentId('.pdf');
  assert.equal(isValidAttachmentId(id), true);
  assert.equal(isValidAttachmentId('../secret'), false);
  assert.equal(isValidAttachmentId('a/b.png'), false);
  assert.equal(isValidAttachmentId('..'), false);
  assert.equal(isValidAttachmentId('a..b.png'), false);

  const dispo = buildContentDisposition('需求文档 v1.pdf', true);
  assert.match(dispo, /^attachment; filename="____ v1\.pdf"; filename\*=UTF-8''/);
  assert.ok(dispo.includes(encodeURIComponent('需求文档 v1.pdf')));
});

test('磁盘存取：原子写入后可读回，目录不留 .tmp', async () => {
  const dir = await makeTempDir();
  try {
    const id = makeAttachmentId('.txt');
    const meta = await saveAttachment(
      Readable.from([Buffer.from('你好'), Buffer.from('附件')]),
      id,
      { name: '备注.txt', mime: 'text/plain; charset=utf-8', image: false },
      1024,
      dir,
    );
    assert.equal(meta.size, Buffer.byteLength('你好附件'));
    const found = await getInfoAttachment(id, dir);
    assert.ok(found);
    assert.equal(found.meta.name, '备注.txt');
    const buf = await readAll(createAttachmentStream(found.filePath));
    assert.equal(buf.toString('utf8'), '你好附件');
    const names = await fs.promises.readdir(dir);
    assert.equal(names.some(n => n.endsWith('.tmp')), false);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('超限中断：清理临时文件且不生成正式文件', async () => {
  const dir = await makeTempDir();
  try {
    const id = makeAttachmentId('.png');
    await assert.rejects(
      saveAttachment(
        Readable.from([Buffer.alloc(600), Buffer.alloc(600)]),
        id,
        { name: 'big.png', mime: 'image/png', image: true },
        1000,
        dir,
      ),
      /超过大小上限/,
    );
    const names = await fs.promises.readdir(dir);
    assert.deepEqual(names, []);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('读取守卫：非法 id 直接抛错，缺失文件返回 null', async () => {
  const dir = await makeTempDir();
  try {
    await assert.rejects(getInfoAttachment('../etc/passwd', dir), /附件 id 非法/);
    assert.equal(await getInfoAttachment(makeAttachmentId('.png'), dir), null);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('整包校验：attachmentList 校验 id、url、大小与数量', () => {
  const valid: Attachment = {
    id: makeAttachmentId('.pdf'),
    name: '需求.pdf',
    mime: 'application/pdf',
    size: 120,
    url: '',
  };
  valid.url = '/api/attachment/' + valid.id;
  assert.equal(checkAttachmentList([valid], 'att'), null);
  assert.equal(checkAttachmentList(undefined, 'att'), null);
  assert.match(checkAttachmentList([{ ...valid, url: '/api/attachment/other' }], 'att') || '', /url 与 id 不一致/);
  assert.match(checkAttachmentList([{ ...valid, id: '../x', url: '/api/attachment/../x' }], 'att') || '', /id 非法/);
  assert.match(checkAttachmentList([{ ...valid, size: -1 }], 'att') || '', /size 非法/);
  assert.match(checkAttachmentList(Array.from({ length: 21 }, () => valid), 'att') || '', /超出上限 20/);
});
