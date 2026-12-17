/* 编辑 / 新建任务面板：同一套字段，新建时传入 preset 做默认值。
   面板居中显示，不走底部 sheet。 */
import Kit from './kit.ts';
import Tool, { type SheetAction } from './tool.ts';
import { QUADS, STATUSES, TODAY, fmtDate, fmtTime, midnight, quadOf, statusOf } from './todo.ts';
import { gcolor } from '../components/Sidebar.tsx';
import { attachmentPanel } from './attachment-panel.ts';
import { dateInput } from './date-input.ts';
import type { Dept, Emp, Item, Reply } from './types.ts';

const T = Tool, K = Kit;

export interface ItemPreset {
  status?: number
  quad?: number
  t?: string
  due?: number
  tagList?: string[]
  execEmpId?: number
  subEmpId?: number
}

interface TaskSheetOptions {
  title: string
  item?: Item
  preset?: ItemPreset
  deptList?: Dept[]
  empList?: Emp[]
  allTagList?: string[]
  onSave: (item: Item) => void
  onDelete?: (item: Item) => void
  onReply?: (item: Item, text: string) => Reply | undefined
}

/* 解析输入串里的日期/关键字/象限/状态标记，用作新任务的预填。 */
function scanInput(raw?: string) {
  const t = raw || '';
  const imp = !/不重要/.test(t) && /重要/.test(t);
  const urg = !/不紧急/.test(t) && /紧急/.test(t);
  const doing = /进行中|doing/i.test(t);
  const tagList = [...new Set((t.match(/#\S+/g) || []).map(x => x.slice(1).toUpperCase()))];
  return {
    quad: (imp && urg ? 1 : imp ? 2 : urg ? 3 : 4) as 1 | 2 | 3 | 4,
    status: (doing ? 1 : 0) as 0 | 1,
    tagList,
  };
}

/* 关键字录入框：# 开头，# 后文字匹配已有关键字给出建议；
   回车落成小圆片，点圆片删除，保存时取 getTagList()。 */
function tagInput({ initialTagList = [], allTagList = [] }: { initialTagList?: string[]; allTagList?: string[] }) {
  const tagSet: string[] = [...new Set(initialTagList)];
  const box = T.el('div', { class:'taginput' });
  const chips = T.el('div', { class:'tagchips' });
  const inp = T.el('input', { type:'text', placeholder:'# 开头，回车确认' });
  const sug = T.el('div', { class:'tagsug' });
  box.append(chips, sug);

  const hideSug = () => { sug.style.display = 'none'; sug.innerHTML = ''; };
  const paint = () => {
    chips.innerHTML = '';
    for (const kw of tagSet) {
      const c = T.el('button', { class:'tagchip', type:'button' });
      c.appendChild(document.createTextNode('#' + kw));
      const x = T.el('i', { text:'✕' });
      x.onmousedown = (e: MouseEvent) => e.preventDefault();
      x.onclick = (e: MouseEvent) => { e.stopPropagation(); remove(kw); };
      c.appendChild(x);
      chips.appendChild(c);
    }
    chips.appendChild(inp);
  };
  const remove = (kw: string) => {
    const k = tagSet.indexOf(kw);
    if (k >= 0) tagSet.splice(k, 1);
    paint();
  };
  const add = (raw: string) => {
    /* 关键字必须 # 开头：剥掉一个前导 #，再按空白拆成多个。
       英文一律转大写，与速加口径一致。 */
    const kwList = String(raw || '').replace(/^#/, '').trim().split(/\s+/).filter(Boolean).map(x => x.toUpperCase());
    for (const kw of kwList) if (!tagSet.includes(kw)) tagSet.push(kw);
    inp.value = '';
    hideSug();
    paint();
    inp.focus();
  };
  const paintSug = () => {
    const m = inp.value.match(/#(\S*)$/);
    if (!m) return hideSug();
    const q = m[1];
    const cand = allTagList.filter(kw => !tagSet.includes(kw) && (!q || kw.toUpperCase().includes(q.toUpperCase())));
    if (!cand.length) return hideSug();
    sug.innerHTML = '';
    for (const kw of cand.slice(0, 8)) {
      const b = T.el('button', { type:'button', text:'#' + kw });
      /* mousedown 拦截默认行为：点建议时输入框不失焦，blur 不会抢先落成关键字。 */
      b.onmousedown = (e: MouseEvent) => e.preventDefault();
      b.onclick = () => add(kw);
      sug.appendChild(b);
    }
    sug.style.display = 'block';
  };

  inp.oninput = paintSug;
  inp.onkeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim()) add(inp.value); }
    else if (e.key === 'Backspace' && !inp.value && tagSet.length) remove(tagSet[tagSet.length - 1]);
    else if (e.key === 'Escape') hideSug();
  };
  /* 失焦说明用户去点保存了：残留文本直接落成关键字，不丢。 */
  inp.addEventListener('blur', () => {
    if (inp.value.trim()) add(inp.value);
    setTimeout(hideSug, 120);
  });
  box.onmousedown = (e: MouseEvent) => { if (e.target === box || e.target === chips) { e.preventDefault(); inp.focus(); } };
  paint();
  return { el: box, getTagList: () => tagSet.slice() };
}

/* 留言时刻：当天只给 HH:mm，跨天带 mm-dd。与动态页同一个口径。 */
const fmtAt = (ts: number) => midnight(ts) === TODAY ? fmtTime(ts) : fmtDate(ts).slice(5) + ' ' + fmtTime(ts);

/* 回复问答区：与动态页同一个 replyList 数据源。
   面板打开后别人新留的言不会自动进来，重开面板可见。 */
function qaPanel({ item, empList, onReply }: { item: Item; empList: Emp[]; onReply: (item: Item, text: string) => Reply | undefined }) {
  const box = T.el('div', { class:'qa-side' });
  box.appendChild(T.el('div', { class:'qa-head', text:'回复问答' }));
  const thread = T.el('div', { class:'qa-thread' });
  const msgRow = (r: Reply) => {
    const who = (empList.find(e => e.id === r.empId) || {}).n || '成员';
    const ava = T.el('span', { class:'qa-ava', text:who.slice(0, 1) });
    ava.style.background = gcolor(who);
    return T.el('div', { class:'qa-msg' }, ava,
      T.el('span', { class:'who', text:who }),
      T.el('span', { class:'tx', text:r.text }),
      T.el('span', { class:'tm', text:fmtAt(r.at) }));
  };
  const paint = () => {
    thread.innerHTML = '';
    const list = item.replyList || [];
    if (!list.length) thread.appendChild(T.el('div', { class:'qa-none', text:'还没有留言。提问和答复都放在这里。' }));
    else list.forEach(r => thread.appendChild(msgRow(r)));
  };
  paint();
  box.appendChild(thread);

  const form = T.el('form', { class:'qa-input' });
  const inp = T.el('input', { type:'text', placeholder:'快速回复…', autocomplete:'off' });
  form.append(inp, T.el('button', { class:'chip', type:'submit', text:'发送' }));
  form.onsubmit = (e: SubmitEvent) => {
    e.preventDefault();
    const t = inp.value.trim();
    if (!t) return;
    const msg = onReply(item, t);
    if (!msg) return;
    const none = thread.querySelector('.qa-none');
    if (none) none.remove();
    thread.appendChild(msgRow(msg));
    thread.scrollTop = thread.scrollHeight;
    inp.value = '';
  };
  box.appendChild(form);
  return box;
}

/* 通用任务面板：编辑已有任务或新建任务共用。
   preset: { status?, quad?, t?, due?, execEmpId?, subEmpId? } — 新建时的默认值。
   onReply 存在时（编辑态），面板右侧带回复问答区。 */
export function taskSheet({ title, item, preset = {}, deptList = [], empList = [], allTagList = [], onSave, onDelete, onReply }: TaskSheetOptions) {
  const isNew = !item;
  const base: Item = item || {
    id: 0, t: preset.t || '', due: preset.due || 0,
    tagList: preset.tagList || [], quad: (preset.quad ?? 4) as Item['quad'], status: (preset.status ?? 0) as Item['status'], done: false,
    execEmpId: preset.execEmpId, subEmpId: preset.subEmpId,
  };

  const b = T.el('div');

  /* 内容 */
  const f1 = T.el('div', { class:'field span2' }, T.el('label', { text:'内容' }));
  const inp = T.el('input', { type:'text', value: base.t });
  f1.appendChild(inp);

  /* 日期：点击输入框直接弹出小月历，也可手动输入 yyyy-mm-dd。 */
  const f2 = T.el('div', { class:'field' }, T.el('label', { text:'日期' }));
  const dateIn = dateInput({ initialDue: base.due });
  f2.appendChild(dateIn.el);

  /* 关键字：# 开头，回车落成小圆片，是侧栏聚合和筛选的维度 */
  const f3 = T.el('div', { class:'field' }, T.el('label', { text:'关键字' }));
  const tagIn = tagInput({ initialTagList: base.tagList || [], allTagList });
  f3.appendChild(tagIn.el);

  /* 部门：0 表示未指派，仅作部门维度标记，不再与旧版「员工」字段级联。 */
  let deptId = base.deptId || 0;
  const fDept = T.el('div', { class:'field' }, T.el('label', { text:'部门' }));
  const drow = T.el('div', { class:'chiprow' });
  const paintDept = () => {
    drow.innerHTML = '';
    const mk = (v: number, label: string) => {
      const c = T.el('button', { class:'chip' + (deptId === v ? ' on' : ''), type:'button', text:label });
      c.onclick = () => { deptId = v; paintDept() };
      drow.appendChild(c);
    };
    mk(0, '无');
    deptList.forEach(d => mk(d.id, d.n));
  };
  paintDept();
  fDept.appendChild(drow);
  if (!deptList.length) {
    fDept.appendChild(T.el('div', { class:'whohint', text:'还没有部门，去「人员」页添加' }));
  }

  /* 执行员工 / 提交员工：不随部门级联。执行员工可留空（0 表示未设置）；
     提交员工去掉「无」，未指定时默认选中第一位员工。 */
  const mkEmpRow = (label: string, initialId?: number, allowEmpty = true) => {
    const hasInitial = empList.some(e => e.id === initialId);
    let id = hasInitial ? initialId! : (allowEmpty ? 0 : (empList[0]?.id || 0));
    const f = T.el('div', { class:'field' }, T.el('label', { text:label }));
    const row = T.el('div', { class:'chiprow' });
    const paint = () => {
      row.innerHTML = '';
      const mk = (v: number, name: string) => {
        const c = T.el('button', { class:'chip' + (id === v ? ' on' : ''), type:'button', text:name });
        c.onclick = () => { id = v; paint() };
        row.appendChild(c);
      };
      if (allowEmpty) mk(0, '无');
      empList.forEach(e => mk(e.id, e.n));
    };
    paint();
    f.appendChild(row);
    return { el: f, getId: () => id || undefined };
  };
  const execRow = mkEmpRow('执行员工', base.execEmpId);
  const subRow = mkEmpRow('提交员工', base.subEmpId, false);

  /* 状态 */
  const f4 = T.el('div', { class:'field' }, T.el('label', { text:'状态' }));
  const st = T.el('div', { class:'chiprow' });
  let status = statusOf(base);
  STATUSES.forEach(su => {
    const c = T.el('button', { class:'chip' + (status===su.k?' on':''), type:'button', text:su.n });
    c.onclick = () => { status = su.k; [...st.children].forEach(x => x.classList.toggle('on', x===c)) };
    st.appendChild(c);
  });
  f4.appendChild(st);

  /* 象限：2×2 网格，四个按钮等宽 */
  const f5 = T.el('div', { class:'field' }, T.el('label', { text:'象限' }));
  const qr = T.el('div', { class:'chiprow quadgrid' });
  let quad = quadOf(base);
  QUADS.forEach(qu => {
    const c = T.el('button', { class:'chip' + (quad===qu.k?' on':''), type:'button', text:qu.n });
    c.onclick = () => { quad = qu.k; [...qr.children].forEach(x => x.classList.toggle('on', x===c)) };
    qr.appendChild(c);
  });
  f5.appendChild(qr);

  /* 任务详情：富文本 + 附件面板（二进制存服务端，note 只留文字 HTML） */
  const f6 = T.el('div', { class:'field span2' }, T.el('label', { text:'任务详情' }));
  const editor = T.el('div', { class:'note-editor' });
  editor.contentEditable = 'true';
  editor.innerHTML = base.note || '';
  editor.dataset.placeholder = '补充说明、贴截图…';
  const attPanel = attachmentPanel({ initialList: base.attachmentList || [], editor });
  f6.append(editor, attPanel.el);
  /* 旧任务 note 里已有的 base64 图片仍从 HTML 自然渲染，点击可放大。 */

  /* 左右双栏：基础字段两两成对，内容/详情跨整行。
     编辑态有 onReply 时，右侧再挂一栏回复问答区。 */
  const form = T.el('div', { class:'taskform' });
  form.append(f1, f2, f3, fDept, execRow.el, subRow.el, f4, f5, f6);
  if (!isNew && onReply) {
    const wrap = T.el('div', { class:'taskwrap' });
    wrap.append(form, qaPanel({ item: base, empList, onReply }));
    b.appendChild(wrap);
  } else {
    b.appendChild(form);
  }

  /* 删除放在底部操作栏最左侧：不随表单滚动，onClick 返回非 false 时 sheet 自动关闭。 */
  const actionList: SheetAction[] = [];
  if (!isNew && onDelete) {
    actionList.push({
      label: '删除任务',
      danger: true,
      onClick() { onDelete(item!); K.toast('已删除'); },
    });
  }
  actionList.push(
    { label: '取消' },
    { label: isNew ? '添加' : '保存', primary: true, onClick(){
      const t = inp.value.trim();
      if (!t) return;
      const due = dateIn.getDue();
      if (due == null){ K.toast('日期格式应为 yyyy-mm-dd'); return false }
      onSave({
        ...base,
        id: base.id,
        t,
        due,
        tagList: tagIn.getTagList(),
        deptId: deptId || undefined,
        execEmpId: execRow.getId(),
        subEmpId: subRow.getId(),
        status, quad,
        done: status === 2,
        at: status === 2 ? (base.at || Date.now()) : 0,
        note: editor.innerHTML,
        attachmentList: attPanel.getAttachmentList(),
      });
      K.toast(isNew ? '已添加' : '已保存');
    } },
  );

  const sh = T.sheet({ title, body: b, actions: actionList });
  sh.el.classList.add('sheet-task');
  if (!isNew && onReply) sh.el.classList.add('has-qa');
  setTimeout(() => inp.focus(), 350);
  return sh;
}

/* 编辑入口：保持原有签名，外加部门/员工列表用于指派选择。 */
export function editItem(i: Item, { onSave, onDelete, deptList, empList, allTagList, onReply }: {
  onSave: (item: Item) => void
  onDelete?: (item: Item) => void
  deptList?: Dept[]
  empList?: Emp[]
  allTagList?: string[]
  onReply?: (item: Item, text: string) => Reply | undefined
}) {
  taskSheet({ title:'编辑任务', item:i, onSave, onDelete, deptList, empList, allTagList, onReply });
}

/* 新建入口：preset 指定默认状态/象限/执行员工/提交员工，raw 预填内容。
   opt 携带部门/员工主数据，用于面板里的指派选择。 */
export function newItem(preset: ItemPreset, onSave: (item: Item) => void, opt: {
  deptList?: Dept[]
  empList?: Emp[]
  allTagList?: string[]
} = {}) {
  const { deptList = [], empList = [], allTagList = [] } = opt;
  const scanned = scanInput(preset.t || '');
  taskSheet({
    title: '新建任务',
    preset: {
      ...preset,
      tagList: scanned.tagList.length ? scanned.tagList : (preset.tagList || []),
      quad: preset.quad ?? scanned.quad,
      status: preset.status ?? scanned.status,
      t: (preset.t || '').replace(/#(\S+)/g,'')
          .replace(/不重要|不紧急|重要|紧急|进行中|doing/ig,'').trim(),
    },
    deptList,
    empList,
    allTagList,
    onSave,
  });
}
