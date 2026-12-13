import test from 'node:test';
import assert from 'node:assert/strict';
import { canPullState, isSameState } from './state-sync.ts';
import { isNewAssign } from './todo.ts';
import type { Item, State } from './types.ts';

test('无本地改动且不在推送中时才允许拉取', () => {
  assert.equal(canPullState({ dirty: false, pushing: false }), true);
  assert.equal(canPullState({ dirty: true, pushing: false }), false);
  assert.equal(canPullState({ dirty: false, pushing: true }), false);
  assert.equal(canPullState({ dirty: true, pushing: true }), false);
});

test('状态比对识别指派变化', () => {
  const base: State = { sort: 'manual', nid: 2, items: [{ id: 1, t: '交周报', due: 0, done: false, execEmpId: 204, tagList: [] }] };
  const same: State = { sort: 'manual', nid: 2, items: [{ id: 1, t: '交周报', due: 0, done: false, execEmpId: 204, tagList: [] }] };
  const reassigned: State = { sort: 'manual', nid: 2, items: [{ id: 1, t: '交周报', due: 0, done: false, execEmpId: 203, tagList: [] }] };
  assert.equal(isSameState(base, same), true);
  assert.equal(isSameState(base, reassigned), false);
  assert.equal(isSameState(null, base), false);
});

test('运行中的番茄钟忽略派生剩余毫秒，暂停时比对剩余毫秒', () => {
  const runningA: State = { sort: 'manual', nid: 1, items: [], pomoRun: { itemId: 1, kind: 'focus', endAt: 1000, leftMs: 900, cycle: 0, paused: false } };
  const runningB: State = { sort: 'manual', nid: 1, items: [], pomoRun: { itemId: 1, kind: 'focus', endAt: 1000, leftMs: 500, cycle: 0, paused: false } };
  const pausedA: State = { ...runningA, pomoRun: { ...runningA.pomoRun!, paused: true } };
  const pausedB: State = { ...pausedA, pomoRun: { ...pausedA.pomoRun!, leftMs: 100 } };
  assert.equal(isSameState(runningA, runningB), true);
  assert.equal(isSameState(pausedA, pausedB), false);
});

test('别人新建或改派给我的未完成任务算新指派', () => {
  const readAt = 1000;
  const created: Item = { id: 1, t: '新任务', due: 0, tagList: [], done: false, status: 0, execEmpId: 203, subEmpId: 204, createdAt: 1500 };
  const reassigned: Item = { id: 2, t: '旧任务', due: 0, tagList: [], done: false, status: 1, execEmpId: 203, subEmpId: 204, createdAt: 500, assignAt: 1600 };
  assert.equal(isNewAssign(created, 203, readAt), true);
  assert.equal(isNewAssign(reassigned, 203, readAt), true);
});

test('自己提交、已读、已完成、未绑定与历史任务不算新指派', () => {
  const readAt = 1000;
  const selfSub: Item = { id: 1, t: '自建', due: 0, tagList: [], done: false, status: 0, execEmpId: 203, subEmpId: 203, createdAt: 1500 };
  const seen: Item = { id: 2, t: '已读', due: 0, tagList: [], done: false, status: 0, execEmpId: 203, subEmpId: 204, assignAt: 1000 };
  const done: Item = { id: 3, t: '已完成', due: 0, tagList: [], done: true, status: 2, execEmpId: 203, subEmpId: 204, createdAt: 1500 };
  const legacy: Item = { id: 4, t: '历史', due: 0, tagList: [], done: false, status: 0, execEmpId: 203, subEmpId: 204 };
  const other: Item = { id: 5, t: '别人的', due: 0, tagList: [], done: false, status: 0, execEmpId: 204, subEmpId: 204, createdAt: 1500 };
  assert.equal(isNewAssign(selfSub, 203, readAt), false);
  assert.equal(isNewAssign(seen, 203, readAt), false);
  assert.equal(isNewAssign(done, 203, readAt), false);
  assert.equal(isNewAssign(legacy, 203, readAt), false);
  assert.equal(isNewAssign(other, 203, readAt), false);
  assert.equal(isNewAssign(createdOrphan(), 0, readAt), false);
});

function createdOrphan(): Item {
  return { id: 6, t: '未绑定', due: 0, tagList: [], done: false, status: 0, execEmpId: 203, subEmpId: 204, createdAt: 1500 };
}
