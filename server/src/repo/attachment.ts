import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import { getAttachmentConfig } from '../config.ts';
import { formatLocalDateTime } from '../common.ts';
import { isValidAttachmentId } from '../service/attachment.ts';

export interface AttachmentMeta {
  id: string
  name: string
  mime: string
  size: number
  image: boolean
  at: string
}

export interface AttachmentFile {
  meta: AttachmentMeta
  filePath: string
}

function resolveFilePath(dir: string, id: string): string {
  if (!isValidAttachmentId(id)) throw new Error('附件 id 非法: ' + String(id));
  return path.join(dir, id);
}

/* 边下边计数：超过上限立即抛错，由 pipeline 销毁底层连接，不落完整大文件。 */
function makeLimitTransform(maxSize: number, onSize: (size: number) => void): Transform {
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.byteLength;
      if (size > maxSize) {
        cb(new Error(`附件超过大小上限 ${maxSize} 字节`));
        return;
      }
      onSize(size);
      cb(null, chunk);
    },
  });
}

async function writeJsonAtomic(filePath: string, data: AttachmentMeta): Promise<void> {
  const tmpPath = filePath + '.tmp';
  try {
    await fs.promises.writeFile(tmpPath, JSON.stringify(data), 'utf8');
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

/* 二进制与元数据都先写 .tmp 再 rename：进程中途崩溃不会留下半截可用文件。 */
export async function saveAttachment(
  payload: Readable,
  id: string,
  info: { name: string; mime: string; image: boolean },
  maxSize: number,
  dir = getAttachmentConfig().dir,
): Promise<AttachmentMeta> {
  const filePath = resolveFilePath(dir, id);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = filePath + '.tmp';
  let size = 0;
  try {
    await pipeline(
      payload,
      makeLimitTransform(maxSize, n => { size = n; }),
      fs.createWriteStream(tmpPath, { flags: 'wx' }),
    );
    await fs.promises.rename(tmpPath, filePath);
    const meta: AttachmentMeta = {
      id,
      name: info.name,
      mime: info.mime,
      size,
      image: info.image,
      at: formatLocalDateTime(new Date()),
    };
    await writeJsonAtomic(filePath + '.json', meta);
    return meta;
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(`保存附件失败(${info.name}): ${why}`);
  }
}

export async function getInfoAttachment(
  id: string,
  dir = getAttachmentConfig().dir,
): Promise<AttachmentFile | null> {
  const filePath = resolveFilePath(dir, id);
  try {
    const raw = await fs.promises.readFile(filePath + '.json', 'utf8');
    const meta = JSON.parse(raw) as AttachmentMeta;
    await fs.promises.access(filePath, fs.constants.R_OK);
    return { meta, filePath };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function createAttachmentStream(filePath: string): fs.ReadStream {
  return fs.createReadStream(filePath);
}
