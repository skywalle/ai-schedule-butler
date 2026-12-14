/* 日期录入框：文本框可手动输入，聚焦或点击直接在输入框下方弹出小月历。
   原生 date 输入显示格式跟随浏览器区域设置，所以保留文本框 + 内嵌图标。 */
import Tool from './tool.ts';
import { DAY, TODAY, WD, dayTs, fmtDate, fmtTime, parseDateText, parseDoneAt, shYmd, wdOf } from './todo.ts';
import { getInfoHoliday } from './holiday.ts';

const T = Tool;

const CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">'
  + '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

interface CalState {
  dt: HTMLInputElement
  y: number
  m: number
  pick: (ts: number) => void
}

function paintCal(pop: HTMLDivElement, st: CalState): void {
  pop.innerHTML = '';
  const head = T.el('div', { class: 'calpop-head' });
  const prev = T.el('button', { class: 'miniib', type: 'button', text: '‹' });
  const next = T.el('button', { class: 'miniib', type: 'button', text: '›' });
  prev.onclick = () => { st.m--; if (st.m < 0) { st.m = 11; st.y-- } paintCal(pop, st) };
  next.onclick = () => { st.m++; if (st.m > 11) { st.m = 0; st.y++ } paintCal(pop, st) };
  const todayBtn = T.el('button', { class: 'chip', type: 'button', text: '今天' });
  todayBtn.onclick = () => st.pick(TODAY);
  const clearBtn = T.el('button', { class: 'chip', type: 'button', text: '清除' });
  clearBtn.onclick = () => st.pick(0);
  head.append(prev, T.el('b', { text: st.y + '-' + String(st.m + 1).padStart(2, '0') }), next, todayBtn, clearBtn);
  const grid = T.el('div', { class: 'calpop-grid' });
  WD.forEach(w => grid.appendChild(T.el('span', { class: 'wd', text: w })));
  const first = dayTs(st.y, st.m, 1);
  const start = first - ((wdOf(first) + 6) % 7) * DAY;
  for (let k = 0; k < 42; k++) {
    const ts = start + k * DAY;
    const [, cm, cd] = shYmd(ts);
    const cell = T.el('button', { class: 'd', type: 'button', text: String(cd) });
    if (cm !== st.m) cell.classList.add('out');
    if (ts === TODAY) cell.classList.add('today');
    if (st.dt.value === fmtDate(ts)) cell.classList.add('on');
    const hol = getInfoHoliday(ts);
    if (hol) { cell.classList.add(hol.off ? 'hol' : 'work'); cell.title = hol.name + (hol.off ? '' : '（调休上班）') }
    cell.onclick = () => st.pick(ts);
    grid.appendChild(cell);
  }
  pop.append(head, grid);
}

export function dateInput({ initialDue = 0 }: { initialDue?: number } = {}) {
  const wrap = T.el('div', { class: 'datewrap' });
  const dt = T.el('input', {
    type: 'text', inputmode: 'numeric',
    value: initialDue ? fmtDate(initialDue) : '', placeholder: 'yyyy-mm-dd',
  }) as HTMLInputElement;
  wrap.append(dt, T.el('span', { class: 'dticon', html: CAL }));

  let pop: HTMLDivElement | null = null;
  const st: CalState = { dt, y: 0, m: 0, pick };
  const onDocDown = (e: PointerEvent) => {
    if (pop && e.target instanceof Node && !wrap.contains(e.target)) closeCal();
  };
  function closeCal() {
    pop?.remove();
    pop = null;
    document.removeEventListener('pointerdown', onDocDown);
  }
  function openCal() {
    if (pop) return;
    [st.y, st.m] = shYmd(parseDateText(dt.value) ?? TODAY);
    pop = T.el('div', { class: 'calpop' }) as HTMLDivElement;
    /* 点弹层内部不抢输入框焦点，否则 blur 会先把弹层收掉。 */
    pop.onpointerdown = e => e.preventDefault();
    paintCal(pop, st);
    wrap.appendChild(pop);
    document.addEventListener('pointerdown', onDocDown);
  }
  function pick(ts: number) {
    dt.value = ts ? fmtDate(ts) : '';
    closeCal();
  }
  dt.addEventListener('focus', openCal);
  dt.addEventListener('click', openCal);
  dt.addEventListener('input', () => {
    const ts = parseDateText(dt.value);
    if (ts != null && pop) { [st.y, st.m] = shYmd(ts); paintCal(pop, st) }
  });
  dt.addEventListener('keydown', e => { if (e.key === 'Escape') closeCal() });
  dt.addEventListener('blur', closeCal);

  return {
    el: wrap,
    getDue(): number | null {
      return dt.value.trim() ? parseDateText(dt.value) : 0;
    },
    setDue: pick,
    destroy: closeCal,
  };
}

/* 日期 + 时刻组合录入：给动态页内嵌补记条用。
   日期复用 dateInput 的小月历，时刻用原生 time 输入，读值时合成上海时间戳。 */
export function dateTimeInput({ initialAt = Date.now() }: { initialAt?: number } = {}) {
  const wrap = T.el('div', { class: 'datetime-wrap' });
  const dayIn = dateInput({ initialDue: initialAt });
  const timeIn = T.el('input', {
    type: 'time', value: fmtTime(initialAt), 'aria-label': '完成时刻',
  }) as HTMLInputElement;
  wrap.append(dayIn.el, timeIn);

  return {
    el: wrap,
    getAt(): number | null {
      const day = dayIn.getDue();
      if (!day) return null;
      return parseDoneAt(fmtDate(day), timeIn.value);
    },
    destroy() {
      dayIn.destroy();
    },
  };
}
