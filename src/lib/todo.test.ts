import test from 'node:test';
import assert from 'node:assert/strict';
import { WD, assigneeIdOf, dayTs, matchTitle, parseDateText, parseDoneAt, parseDoneTitle, parseInput, visible, wdOf } from './todo.ts';
import type { Item } from './types.ts';

/* 2026-12-07 至 2026-12-13 是周一到周日，用已知日期钉死 wdOf 的口径。
   caseList 每项：[日期, 月内日序偏移, getDay 风格的 wdOf, 中文标签]。 */
const caseList: [string, string, number][] = [
  ['2026-12-07', '一', 1],
  ['2026-12-08', '二', 2],
  ['2026-12-09', '三', 3],
  ['2026-12-10', '四', 4],
  ['2026-12-11', '五', 5],
  ['2026-12-12', '六', 6],
  ['2026-12-13', '日', 0],
];

const tsOf = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return dayTs(y, m - 1, d);
};

test('wdOf 返回 getDay 风格：周日=0 … 周六=6', () => {
  for (const [date, , wd] of caseList) assert.equal(wdOf(tsOf(date)), wd, date);
});

test('周几标签按 wdOf 口径取「日一二三四五六」', () => {
  for (const [date, label] of caseList) assert.equal('日一二三四五六'[wdOf(tsOf(date))], label, date);
});

test('WD 数组是周一开头，不能按 wdOf 口径直接索引', () => {
  const thursday = tsOf('2026-12-10');
  assert.notEqual(WD[wdOf(thursday)], '四');
  assert.equal(WD[(wdOf(thursday) + 6) % 7], '四');
});

test('assigneeIdOf 优先取执行员工，旧任务回退到 empId', () => {
  assert.equal(assigneeIdOf({ id: 1, t: '新任务', due: 0, tagList: [], done: false, execEmpId: 8, empId: 3 }), 8);
  assert.equal(assigneeIdOf({ id: 2, t: '旧任务', due: 0, tagList: [], done: false, empId: 3 }), 3);
  assert.equal(assigneeIdOf({ id: 3, t: '未指派', due: 0, tagList: [], done: false }), undefined);
});

const itemOf = (id: number, t: string): Item => ({ id, t, due: 0, tagList: [], done: false });

test('matchTitle 支持中文子串与英文忽略大小写，并去掉首尾空格', () => {
  assert.equal(matchTitle(itemOf(1, '写本周工作周报'), '周报'), true);
  assert.equal(matchTitle(itemOf(2, 'Review API Design'), 'api'), true);
  assert.equal(matchTitle(itemOf(3, 'Review API Design'), '  DESIGN  '), true);
  assert.equal(matchTitle(itemOf(4, '写本周工作周报'), '月报'), false);
});

test('matchTitle 空关键字或纯空格视为不过滤', () => {
  assert.equal(matchTitle(itemOf(1, '任意标题'), ''), true);
  assert.equal(matchTitle(itemOf(2, '任意标题'), '   '), true);
});

test('matchTitle 过滤后再走 visible 时保留状态筛选与排序', () => {
  const itemList = [
    { ...itemOf(1, '写周报'), status: 0 as const },
    { ...itemOf(2, '周报复盘'), status: 2 as const, done: true },
    { ...itemOf(3, '买牛奶'), status: 0 as const },
  ];
  const byTitle = (query: string) => itemList.filter(i => matchTitle(i, query));
  assert.deepEqual(visible(byTitle('周报'), 'all', 'manual').map(i => i.id), [1, 2]);
  assert.deepEqual(visible(byTitle('周报'), 'open', 'manual').map(i => i.id), [1]);
  assert.deepEqual(visible(byTitle('周报'), 'done', 'manual').map(i => i.id), [2]);
  assert.deepEqual(visible(byTitle('不存在'), 'all', 'manual').map(i => i.id), []);
  assert.deepEqual(visible(byTitle('  '), 'all', 'manual').map(i => i.id), [1, 2, 3]);
});

test('parseDateText 支持横杠、斜杠、点号与紧凑格式', () => {
  const want = dayTs(2026, 11, 25);
  for (const s of ['2026-12-25', '2026/12/25', '2026.12.25', '20261225', ' 2026-12-25 ']) {
    assert.equal(parseDateText(s), want, s);
  }
});

test('parseDateText 拒绝不存在的日期与非法文本', () => {
  for (const s of ['2026-02-30', '2026-13-01', '2026-00-10', '', '明天', '26-12-25']) {
    assert.equal(parseDateText(s), null, s);
  }
});

test('parseDoneTitle 提取关键字与象限，保留「完成」等正常动词与日期词', () => {
  assert.deepEqual(parseDoneTitle('昨天 完成周报 #工作 重要'),
    { t: '昨天 完成周报', q: 2, tagList: ['工作'] });
  assert.deepEqual(parseDoneTitle('修 bug #工作 #紧急 紧急 重要'),
    { t: '修 bug', q: 1, tagList: ['工作', '紧急'] });
  assert.deepEqual(parseDoneTitle('#工作'), { t: '', q: 4, tagList: ['工作'] });
});

test('parseDoneAt 组合上海日期与时刻，拒绝非法日期和越界时刻', () => {
  const base = dayTs(2026, 11, 13);
  assert.equal(parseDoneAt('2026-12-13', '00:00'), base);
  assert.equal(parseDoneAt('2026-12-13', '9:00'), base + 9 * 3600e3);
  assert.equal(parseDoneAt('2026-12-13', '09:30'), base + 9.5 * 3600e3);
  assert.equal(parseDoneAt('2026-12-13', '23:59'), base + (24 * 60 - 1) * 60e3);
  const badList: [string, string][] = [
    ['2026-02-30', '09:00'], ['', '09:00'], ['2026-12-13', ''],
    ['2026-12-13', '24:00'], ['2026-12-13', '9:60'], ['2026-12-13', '九点'],
  ];
  for (const [d, tm] of badList) assert.equal(parseDoneAt(d, tm), null, d + ' ' + tm);
});

test('parseInput 英文关键字统一转大写，中文与混排不受影响', () => {
  const r1 = parseInput('写周报 #work');
  assert.deepEqual(r1.tagList, ['WORK']);
  const r2 = parseInput('买牛奶 #生活');
  assert.deepEqual(r2.tagList, ['生活']);
  const r3 = parseInput('修 bug #bug-fix #工作 重要');
  assert.deepEqual(r3.tagList, ['BUG-FIX', '工作']);
});

test('parseDoneTitle 英文关键字统一转大写，中文不受影响', () => {
  const r = parseDoneTitle('修 bug #bug #工作');
  assert.deepEqual(r.tagList, ['BUG', '工作']);
});
