/* 任务附件面板：上传图片/文档、缩略图预览、文档下载与粘贴截图。
   拆出独立文件，避免继续膨胀 edit.ts。 */
import Kit from './kit.ts';
import Tool from './tool.ts';
import { uploadAttachment } from './api.ts';
import {
  ATTACHMENT_ACCEPT,
  checkAttachmentFile,
  extBadge,
  fmtSize,
  isImageAttachment,
} from './attachment.ts';
import type { Attachment } from './types.ts';

const T = Tool, K = Kit;

interface AttachmentPanelOptions {
  initialList?: Attachment[]
  /** 任务详情富文本框：接管粘贴截图与旧 base64 图片点击预览。 */
  editor: HTMLElement
}

/* data: 旧图先转 Blob 再下载：部分浏览器忽略 data URL 上的 download 属性。 */
function triggerDownload(url: string, name: string): void {
  if (url.startsWith('data:')) {
    fetch(url)
      .then(r => r.blob())
      .then(blob => {
        const objUrl = URL.createObjectURL(blob);
        triggerDownload(objUrl, name);
        setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
      })
      .catch(() => K.toast('图片读取失败，无法下载'));
    return;
  }
  const a = T.el('a', { href: url, download: name }) as HTMLAnchorElement;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* 大图预览浮层：层级高于任务面板（z-index 101），支持 Esc / 点遮罩关闭并还原焦点。 */
export function previewImage({ src, name, downloadUrl }: { src: string; name: string; downloadUrl: string }): void {
  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const scrim = T.el('div', { class: 'attview-scrim', role: 'dialog', 'aria-modal': 'true', 'aria-label': '图片预览' });
  const img = T.el('img', { src, alt: name });
  const dlBtn = T.el('button', { class: 'btn primary', type: 'button', text: '下载图片' });
  const closeBtn = T.el('button', { class: 'btn', type: 'button', text: '关闭' });
  const acts = T.el('div', { class: 'acts' }, dlBtn, closeBtn);
  const tip = T.el('p', { class: 'tip', text: name + ' · 点击遮罩或按 Esc 关闭' });
  const close = () => {
    document.removeEventListener('keydown', onKey);
    scrim.classList.remove('in');
    setTimeout(() => scrim.remove(), 240);
    prevFocus?.focus();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() };
  dlBtn.onclick = () => triggerDownload(downloadUrl, name);
  closeBtn.onclick = close;
  scrim.onclick = e => { if (e.target === scrim) close() };
  scrim.append(img, acts, tip);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(scrim);
  requestAnimationFrame(() => scrim.classList.add('in'));
  closeBtn.focus();
}

/* 截图工具给出的文件名常叫 image.png：改成时间戳名，列表里才好区分。 */
function normalizePastedFile(file: File): File {
  if (file.name && file.name !== 'image.png') return file;
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  return new File([file], `截图-${stamp}.${ext}`, { type: file.type });
}

function buildAttachmentItem(att: Attachment, onRemove: (att: Attachment) => void): HTMLElement {
  const image = isImageAttachment(att);
  const delBtn = T.el('button', { class: 'miniib att-del', type: 'button', text: '✕', title: '移除附件', 'aria-label': '移除 ' + att.name });
  delBtn.onclick = () => onRemove(att);
  const dlBtn = T.el('button', { class: 'chip', type: 'button', text: '下载' });
  dlBtn.onclick = () => triggerDownload(att.url + '?download=1', att.name);
  const meta = T.el('div', { class: 'att-meta' },
    T.el('span', { class: 'att-name', text: att.name, title: att.name }),
    T.el('span', { class: 'att-size', text: fmtSize(att.size) }));

  if (image) {
    const thumbBtn = T.el('button', { class: 'att-thumb-btn', type: 'button', title: '点击预览' },
      T.el('img', { class: 'att-thumb', src: att.url, alt: att.name, loading: 'lazy' }));
    thumbBtn.onclick = () => previewImage({ src: att.url, name: att.name, downloadUrl: att.url + '?download=1' });
    return T.el('div', { class: 'att-item' }, thumbBtn, meta, T.el('div', { class: 'att-acts' }, dlBtn, delBtn));
  }
  const mainBtn = T.el('button', { class: 'att-doc-main', type: 'button', title: '点击下载' },
    T.el('span', { class: 'att-badge', text: extBadge(att.name) }), meta);
  mainBtn.onclick = () => triggerDownload(att.url + '?download=1', att.name);
  return T.el('div', { class: 'att-item' }, mainBtn, T.el('div', { class: 'att-acts' }, dlBtn, delBtn));
}

export function attachmentPanel({ initialList = [], editor }: AttachmentPanelOptions) {
  const list: Attachment[] = initialList.slice();
  const uploadBtn = T.el('button', { class: 'btn', type: 'button', text: '上传附件' }) as HTMLButtonElement;
  const input = T.el('input', {
    type: 'file', multiple: true, accept: ATTACHMENT_ACCEPT, class: 'visually-hidden', 'aria-label': '选择附件',
  }) as HTMLInputElement;
  const box = T.el('div', { class: 'note-attachments' });
  const bar = T.el('div', { class: 'note-bar' },
    uploadBtn, input, T.el('span', { class: 'att-hint', text: '支持图片、PDF、Office、文本、压缩包，单个 ≤ 20MB' }));
  const panel = T.el('div', { class: 'att-panel' }, bar, box);
  let uploading = false;

  const paint = () => {
    box.innerHTML = '';
    for (const att of list) {
      box.appendChild(buildAttachmentItem(att, a => {
        const idx = list.findIndex(x => x.id === a.id);
        if (idx >= 0) list.splice(idx, 1);
        paint();
      }));
    }
  };

  const uploadFiles = async (rawList: File[]) => {
    if (uploading || !rawList.length) return;
    const fileList = rawList.map(normalizePastedFile);
    const validList: File[] = [];
    for (const file of fileList) {
      const err = checkAttachmentFile(file);
      if (err) K.toast(err);
      else validList.push(file);
    }
    if (!validList.length) return;
    uploading = true;
    uploadBtn.disabled = true;
    uploadBtn.textContent = '上传中…';
    try {
      for (const file of validList) {
        try {
          const att = await uploadAttachment(file);
          list.push(att);
          paint();
        } catch (e) {
          K.toast(e instanceof Error ? e.message : String(e));
        }
      }
    } finally {
      uploading = false;
      uploadBtn.disabled = false;
      uploadBtn.textContent = '上传附件';
      input.value = '';
    }
  };

  uploadBtn.onclick = () => input.click();
  input.onchange = () => { uploadFiles(Array.from(input.files || [])); };
  /* 粘贴截图直接转附件：避免浏览器默认把 base64 塞进 note HTML 撑爆整包状态。 */
  editor.addEventListener('paste', (e: ClipboardEvent) => {
    const imgFileList = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));
    if (!imgFileList.length) return;
    e.preventDefault();
    uploadFiles(imgFileList);
  });
  /* 旧任务 note 里内嵌的 base64 图片也能点击放大。 */
  editor.addEventListener('click', (e: MouseEvent) => {
    if (!(e.target instanceof HTMLImageElement)) return;
    e.preventDefault();
    previewImage({ src: e.target.src, name: e.target.alt || '任务图片', downloadUrl: e.target.src });
  });

  paint();
  return { el: panel, getAttachmentList: () => list.slice() };
}
