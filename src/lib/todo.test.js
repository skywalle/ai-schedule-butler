import test from 'node:test';
import assert from 'node:assert/strict';
import { WD, dayTs, wdOf } from './todo.js';

/* 2026-12-07 至 2026-12-13 是周一到周日，用已知日期钉死 wdOf 的口径。
   caseList 每项：[日期, 月内日序偏移, getDay 风格的 wdOf, 中文标签]。 */
const caseList = [
  ['2026-12-07', '一', 1],
  ['2026-12-08', '二', 2],
  ['2026-12-09', '三', 3],
  ['2026-12-10', '四', 4],
  ['2026-12-11', '五', 5],
  ['2026-12-12', '六', 6],
  ['2026-12-13', '日', 0],
];

const tsOf = date => {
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
