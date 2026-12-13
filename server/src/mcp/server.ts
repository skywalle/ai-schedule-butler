import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/* 与 server.ts 一致：不覆盖已有环境变量，保证 MCP 与网页服务连同一个库、同一个通知端口。 */
const envFile = path.resolve(import.meta.dirname, '../.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AnySchema, ZodRawShapeCompat } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { initSchema } from '../db.ts';
import { loadState, upsertState, migrateLegacyDeptEmp } from '../repo/state.ts';
import { addOpLog, getListOpLog, ACTION_SET } from '../repo/op-log.ts';
import { getListUser } from '../repo/user.ts';
import { checkState } from '../repo/check-state.ts';
import { notifyWebServer } from './notify.ts';
import type { Dept, Emp, Item, State } from '../types.ts';

/* 日期换算与自然语言解析复用前端 src/lib/todo.ts（ESM 动态 import），
   全站时区锁死 Asia/Shanghai，业务时间戳都是上海零点毫秒。
   缓存的模块实例只拿纯函数（midnight/fmtDate/dayTs），无跨零点问题。 */
const TODO_LIB_URL = pathToFileURL(path.resolve(import.meta.dirname, '../../../src/lib/todo.ts')).href;
type TodoLib = typeof import('../../../src/lib/todo.ts');

let libPromise: Promise<TodoLib> | null = null;
function loadTodoLib(): Promise<TodoLib> {
  if (!libPromise) {
    libPromise = import(TODO_LIB_URL);
  }
  return libPromise;
}

/* parseInput 依赖模块级 TODAY：每次重新 import 拿新实例，
   避免长会话跨零点后「今天/明天」解析偏移。模块很小，代价可忽略。 */
async function parseText(raw: string) {
  const lib: TodoLib = await import(TODO_LIB_URL + '?ts=' + Date.now());
  return lib.parseInput(raw);
}

async function loadFullState(): Promise<State> {
  const state = await loadState();
  if (state) return state;
  const { emptyState } = await loadTodoLib();
  return emptyState();
}

/* 写库前过与 HTTP 路由同一套校验，错误文案直接回给 AI。 */
async function saveState(state: State): Promise<void> {
  const err = checkState(state);
  if (err) throw new Error('状态校验失败: ' + err);
  await upsertState(state);
  await notifyWebServer();
}

function statusOfItem(item: Item): 0 | 1 | 2 {
  return item.status ?? (item.done ? 2 : 0);
}

function findItem(state: State, id: number): Item {
  const item = state.items.find(x => x.id === id);
  if (!item) throw new Error(`待办 ${id} 不存在`);
  return item;
}

function findDept(state: State, deptId: number): Dept {
  const dept = (state.deptList || []).find(d => d.id === deptId);
  if (!dept) throw new Error(`部门 ${deptId} 不存在`);
  return dept;
}

function findEmp(state: State, empId: number): Emp {
  const emp = (state.empList || []).find(e => e.id === empId);
  if (!emp) throw new Error(`员工 ${empId} 不存在`);
  return emp;
}

/* SSO 用户名规则与 checkState 一致：非空、≤128、全站唯一。
   这里提前报错，比写库时的下标文案更直接。 */
function checkSsoUser(state: State, ssoUser: string): string {
  const v = String(ssoUser).trim();
  if (!v) throw new Error('ssoUser 为空');
  if (v.length > 128) throw new Error('ssoUser 超出上限 128');
  const bound = (state.empList || []).find(e => e.ssoUser === v);
  if (bound) throw new Error(`SSO 账号 ${v} 已绑定员工 ${bound.id}（${bound.n}）`);
  return v;
}

/* 桶与到期文案用实时零点计算，不借用任何模块级 TODAY。 */
function bucketOfItem(item: Item, today: number, lib: TodoLib): string {
  if (statusOfItem(item) === 2) return '已完成';
  if (!item.due) return '没排期';
  const d = lib.midnight(item.due);
  if (d < today) return '逾期';
  if (d === today) return '今天';
  if (d === today + lib.DAY) return '明天';
  return '以后';
}

function dueTextOf(item: Item, today: number, lib: TodoLib): string {
  if (!item.due) return '';
  const d = lib.midnight(item.due);
  const diff = Math.round((d - today) / lib.DAY);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === -1) return '昨天';
  if (diff < 0) return `逾期 ${-diff} 天`;
  return lib.fmtDate(d);
}

function shapeItem(item: Item, today: number, lib: TodoLib) {
  return {
    id: item.id,
    t: item.t,
    due: item.due ? lib.fmtDate(lib.midnight(item.due)) : '',
    dueText: dueTextOf(item, today, lib),
    bucket: bucketOfItem(item, today, lib),
    tagList: item.tagList || (item.g ? [item.g] : []),
    quad: item.quad || 4,
    status: statusOfItem(item),
    done: statusOfItem(item) === 2,
    deptId: item.deptId || 0,
    empId: item.empId || 0,
    execEmpId: item.execEmpId || 0,
    subEmpId: item.subEmpId || 0,
    pomo: item.pomo || 0,
    note: item.note || '',
    at: item.at || 0,
    replyCount: (item.replyList || []).length,
  };
}

/* 显式日期统一走 yyyy-mm-dd，换算成与前端一致的上海零点时间戳。 */
function parseDueDate(str: string, lib: TodoLib): number {
  const m = String(str).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('due 必须是 yyyy-mm-dd 格式: ' + str);
  const ts = lib.dayTs(+m[1], +m[2] - 1, +m[3]);
  if (Number.isNaN(ts)) throw new Error('due 不是合法日期: ' + str);
  return ts;
}

/* 文本给模型读，结构化数据给程序用：两份同源于一份数据。 */
function resultOf(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

/* 客户端可能一次性管道发来多个请求：工具全部串行执行，
   避免整状态读-改-写在并发下互相覆盖。 */
let queueTail: Promise<unknown> = Promise.resolve();
function serial<Args extends undefined | ZodRawShapeCompat | AnySchema>(
  handler: ToolCallback<Args>,
): ToolCallback<Args> {
  return ((args: unknown, extra: unknown) => {
    const run = queueTail.then(() => (handler as (a: unknown, e: unknown) => Promise<CallToolResult>)(args, extra));
    queueTail = run.then(() => {}, () => {});
    return run;
  }) as ToolCallback<Args>;
}

const READ_ONLY = { readOnlyHint: true };
const DESTRUCTIVE = { destructiveHint: true };

function buildServer(): McpServer {
  const server = new McpServer({ name: 'todo-day', version: '1.2.0' });

  server.registerTool('getListTodo', {
    description: '读取待办清单，可按状态、日期桶、关键字、象限、部门、员工过滤，支持排序与分页。',
    inputSchema: {
      status: z.number().int().min(0).max(2).optional().describe('0 待完成 / 1 进行中 / 2 已完成'),
      bucket: z.enum(['逾期', '今天', '明天', '以后', '没排期', '已完成']).optional(),
      tag: z.string().optional().describe('按关键字精确匹配'),
      kw: z.string().optional().describe('按标题模糊包含'),
      quad: z.number().int().min(1).max(4).optional(),
      deptId: z.number().int().optional(),
      empId: z.number().int().optional(),
      execEmpId: z.number().int().optional().describe('执行员工'),
      subEmpId: z.number().int().optional().describe('提交员工'),
      sort: z.enum(['due', 'group']).optional().describe('due 按日期最早在前；group 按关键字'),
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(1000).default(100),
    },
    annotations: READ_ONLY,
  }, serial(async (args) => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    const today = lib.midnight(Date.now());
    let itemList = state.items.slice();
    if (args.status !== undefined) itemList = itemList.filter(i => statusOfItem(i) === args.status);
    if (args.bucket) itemList = itemList.filter(i => bucketOfItem(i, today, lib) === args.bucket);
    const tag = args.tag;
    const kw = args.kw;
    if (tag) itemList = itemList.filter(i => (i.tagList || []).includes(tag));
    if (kw) itemList = itemList.filter(i => i.t.includes(kw));
    if (args.quad) itemList = itemList.filter(i => (i.quad || 4) === args.quad);
    if (args.deptId) itemList = itemList.filter(i => i.deptId === args.deptId);
    if (args.empId) itemList = itemList.filter(i => i.empId === args.empId);
    if (args.execEmpId) itemList = itemList.filter(i => i.execEmpId === args.execEmpId);
    if (args.subEmpId) itemList = itemList.filter(i => i.subEmpId === args.subEmpId);
    if (args.sort === 'due') itemList.sort((a, b) => (a.due || 9e15) - (b.due || 9e15));
    if (args.sort === 'group') {
      const firstTag = (i: Item) => ((i.tagList && i.tagList[0]) || (i.g || ''));
      itemList.sort((a, b) => firstTag(a).localeCompare(firstTag(b), 'zh'));
    }
    const total = itemList.length;
    const pageList = itemList.slice(args.offset, args.offset + args.limit)
      .map(i => shapeItem(i, today, lib));
    return resultOf({ total, itemList: pageList });
  }));

  server.registerTool('addItemTodo', {
    description: '用自然语言新增待办，语义与网页录入一致：支持 今天/明天/后天/下周、' +
      'M月D日、重要/紧急（四象限）、# 关键字、进行中。传 empId 时自动归属其部门并忽略 deptId；' +
      '只传 deptId 不指派员工。',
    inputSchema: {
      text: z.string().min(1).describe('自然语言待办文本，例如「明天 交周报 重要」'),
      due: z.string().optional().describe('显式日期 yyyy-mm-dd，覆盖解析出的日期'),
      quad: z.number().int().min(1).max(4).optional(),
      tagList: z.array(z.string()).optional().describe('覆盖解析出的关键字'),
      deptId: z.number().int().optional(),
      empId: z.number().int().optional(),
      execEmpId: z.number().int().optional().describe('执行员工'),
      subEmpId: z.number().int().optional().describe('提交员工'),
      note: z.string().optional(),
    },
  }, serial(async (args) => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    if (state.items.length >= 5000) throw new Error('待办数量已达上限 5000');
    const parsed = await parseText(args.text);
    if (!parsed.t) throw new Error('解析后标题为空，请检查 text');
    const item: Item = {
      id: state.nid,
      t: parsed.t,
      due: args.due ? parseDueDate(args.due, lib) : parsed.due,
      quad: (args.quad as Item['quad']) ?? parsed.q,
      status: parsed.st,
      done: false,
      tagList: args.tagList ?? parsed.tagList,
      createdAt: Date.now(),
    };
    if (args.empId) {
      const emp = findEmp(state, args.empId);
      item.empId = emp.id;
      item.deptId = emp.deptId;
    } else if (args.deptId) {
      findDept(state, args.deptId);
      item.deptId = args.deptId;
    }
    if (args.execEmpId) item.execEmpId = findEmp(state, args.execEmpId).id;
    if (args.subEmpId) item.subEmpId = findEmp(state, args.subEmpId).id;
    if (args.note) item.note = args.note;
    state.nid += 1;
    state.items.unshift(item);
    await saveState(state);
    await addOpLog({ action: 'mcp-add', actor: 'mcp', itemId: item.id, itemTitle: item.t });
    return resultOf({ added: shapeItem(item, lib.midnight(Date.now()), lib) });
  }));

  server.registerTool('addListTodo', {
    description: '批量新增待办：textList 每行一条自然语言，解析规则与 addItemTodo 一致。',
    inputSchema: {
      textList: z.array(z.string().min(1)).min(1).max(50),
    },
  }, serial(async (args) => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    if (state.items.length + args.textList.length > 5000) {
      throw new Error(`批量新增后超出上限 5000：当前 ${state.items.length} 条，拟加 ${args.textList.length} 条`);
    }
    const addedList: ReturnType<typeof shapeItem>[] = [];
    for (let k = 0; k < args.textList.length; k++) {
      const parsed = await parseText(args.textList[k]);
      if (!parsed.t) throw new Error(`第 ${k + 1} 行解析后标题为空`);
      state.items.unshift({
        id: state.nid,
        t: parsed.t,
        due: parsed.due,
        quad: parsed.q,
        status: parsed.st,
        done: false,
        tagList: parsed.tagList,
        createdAt: Date.now(),
      });
      state.nid += 1;
      addedList.unshift(shapeItem(state.items[0], lib.midnight(Date.now()), lib));
    }
    await saveState(state);
    for (const added of addedList) {
      await addOpLog({ action: 'mcp-batch-add', actor: 'mcp', itemId: added.id, itemTitle: added.t });
    }
    return resultOf({ addedCount: addedList.length, addedList });
  }));

  server.registerTool('setStatusTodo', {
    description: '修改待办状态：0 待完成、1 进行中、2 已完成；完成时记录完成时间。传 id 改一条，传 idList 批量改。',
    inputSchema: {
      id: z.number().int().optional(),
      idList: z.array(z.number().int()).min(1).max(500).optional(),
      status: z.number().int().min(0).max(2),
    },
  }, serial(async (args) => {
    if ((args.id === undefined) === (args.idList === undefined)) {
      throw new Error('id 与 idList 必须且只能传一个');
    }
    const lib = await loadTodoLib();
    const state = await loadFullState();
    const targetList = args.idList || [args.id!];
    const updatedList: ReturnType<typeof shapeItem>[] = [];
    for (const id of targetList) {
      const item = findItem(state, id);
      item.status = args.status as Item['status'];
      item.done = args.status === 2;
      item.at = args.status === 2 ? (item.at || Date.now()) : 0;
      updatedList.push(shapeItem(item, lib.midnight(Date.now()), lib));
    }
    await saveState(state);
    for (const updated of updatedList) {
      await addOpLog({
        action: 'mcp-status', actor: 'mcp', itemId: updated.id, itemTitle: updated.t,
        detail: { status: args.status },
      });
    }
    return resultOf({ updatedCount: updatedList.length, updatedList });
  }));

  server.registerTool('patchItemTodo', {
    description: '按 id 修改标题、日期、象限、关键字、备注、番茄数；未传字段保持不变；due 传空字符串清除日期。',
    inputSchema: {
      id: z.number().int(),
      t: z.string().min(1).optional(),
      due: z.string().optional().describe('yyyy-mm-dd，空字符串表示清除日期'),
      quad: z.number().int().min(1).max(4).optional(),
      tagList: z.array(z.string()).optional(),
      note: z.string().optional(),
      pomo: z.number().int().min(0).optional().describe('已完成番茄数'),
    },
  }, serial(async (args) => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    const item = findItem(state, args.id);
    if (args.t !== undefined) item.t = args.t;
    if (args.due !== undefined) item.due = args.due === '' ? 0 : parseDueDate(args.due, lib);
    if (args.quad !== undefined) item.quad = args.quad as Item['quad'];
    if (args.tagList !== undefined) item.tagList = args.tagList;
    if (args.note !== undefined) item.note = args.note;
    if (args.pomo !== undefined) item.pomo = args.pomo;
    await saveState(state);
    const fieldList = (['t', 'due', 'quad', 'tagList', 'note', 'pomo'] as const)
      .filter(f => args[f] !== undefined);
    await addOpLog({
      action: 'mcp-patch', actor: 'mcp', itemId: item.id, itemTitle: item.t,
      detail: { fieldList },
    });
    return resultOf({ updated: shapeItem(item, lib.midnight(Date.now()), lib) });
  }));

  server.registerTool('setAssignTodo', {
    description: '按 id 设置或清除指派。每个字段：不传=不变，0=清除，正数=设置。' +
      'empId 设置时自动归属其部门并忽略 deptId；只设置 deptId 会清除原员工。',
    inputSchema: {
      id: z.number().int(),
      deptId: z.number().int().optional(),
      empId: z.number().int().optional(),
      execEmpId: z.number().int().optional().describe('执行员工'),
      subEmpId: z.number().int().optional().describe('提交员工'),
    },
  }, serial(async (args) => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    const item = findItem(state, args.id);
    if (args.empId !== undefined && args.empId !== 0) {
      const emp = findEmp(state, args.empId);
      item.empId = emp.id;
      item.deptId = emp.deptId;
    } else if (args.empId === 0) {
      delete item.empId;
    }
    if (!args.empId && args.deptId) {
      findDept(state, args.deptId);
      item.deptId = args.deptId;
      delete item.empId;
    } else if (!args.empId && args.deptId === 0) {
      delete item.deptId;
    }
    const prevExecEmpId = item.execEmpId;
    if (args.execEmpId) item.execEmpId = findEmp(state, args.execEmpId).id;
    else if (args.execEmpId === 0) delete item.execEmpId;
    if (item.execEmpId && item.execEmpId !== prevExecEmpId) item.assignAt = Date.now();
    if (args.subEmpId) item.subEmpId = findEmp(state, args.subEmpId).id;
    else if (args.subEmpId === 0) delete item.subEmpId;
    await saveState(state);
    const fieldList = (['deptId', 'empId', 'execEmpId', 'subEmpId'] as const)
      .filter(f => args[f] !== undefined);
    await addOpLog({
      action: 'mcp-assign', actor: 'mcp', itemId: item.id, itemTitle: item.t,
      detail: { fieldList },
    });
    return resultOf({ updated: shapeItem(item, lib.midnight(Date.now()), lib) });
  }));

  server.registerTool('removeItemTodo', {
    description: '按 id 删除待办，支持 idList 批量删除。',
    inputSchema: {
      idList: z.array(z.number().int()).min(1).max(500),
    },
    annotations: DESTRUCTIVE,
  }, serial(async (args) => {
    const state = await loadFullState();
    const idSet = new Set(args.idList);
    const removedList = state.items.filter(i => idSet.has(i.id));
    state.items = state.items.filter(i => !idSet.has(i.id));
    const removedCount = removedList.length;
    if (!removedCount) throw new Error(`没有匹配的待办 id: ${args.idList.join(', ')}`);
    await saveState(state);
    for (const removed of removedList) {
      await addOpLog({ action: 'mcp-delete', actor: 'mcp', itemId: removed.id, itemTitle: removed.t });
    }
    return resultOf({ removedCount });
  }));

  server.registerTool('getStatTodo', {
    description: '待办总览：状态/日期桶/关键字/象限分布，部门员工负载，今日与本周完成数，番茄数合计。',
    inputSchema: {},
    annotations: READ_ONLY,
  }, serial(async () => {
    const lib = await loadTodoLib();
    const state = await loadFullState();
    const today = lib.midnight(Date.now());
    const weekStart = today - ((lib.wdOf(today) + 6) % 7) * lib.DAY;
    const itemList = state.items;
    const isOpen = (i: Item) => statusOfItem(i) !== 2;

    const bucketMap: Record<string, number> = {};
    for (const i of itemList) {
      const b = bucketOfItem(i, today, lib);
      bucketMap[b] = (bucketMap[b] || 0) + 1;
    }
    const tagMap: Record<string, { total: number; open: number }> = {};
    for (const i of itemList) {
      for (const tag of (i.tagList || (i.g ? [i.g] : []))) {
        if (!tagMap[tag]) tagMap[tag] = { total: 0, open: 0 };
        tagMap[tag].total += 1;
        if (isOpen(i)) tagMap[tag].open += 1;
      }
    }
    const quadMap: Record<number, number> = {};
    for (const i of itemList) {
      if (!isOpen(i)) continue;
      const q = i.quad || 4;
      quadMap[q] = (quadMap[q] || 0) + 1;
    }
    const deptOfItem = (i: Item) => {
      if (i.empId) {
        const emp = (state.empList || []).find(e => e.id === i.empId);
        if (emp) return emp.deptId;
      }
      return i.deptId || 0;
    };
    const deptStatList = (state.deptList || []).map(d => {
      const list = itemList.filter(i => deptOfItem(i) === d.id);
      return {
        id: d.id, n: d.n,
        total: list.length,
        open: list.filter(isOpen).length,
        done: list.filter(i => statusOfItem(i) === 2).length,
      };
    });
    const empStatList = (state.empList || []).map(e => ({
      id: e.id, n: e.n, deptId: e.deptId,
      assign: itemList.filter(i => i.empId === e.id && isOpen(i)).length,
      exec: itemList.filter(i => i.execEmpId === e.id && isOpen(i)).length,
      sub: itemList.filter(i => i.subEmpId === e.id && isOpen(i)).length,
    }));
    const doneCount = itemList.filter(i => statusOfItem(i) === 2).length;
    return resultOf({
      total: itemList.length,
      openCount: itemList.filter(isOpen).length,
      doingCount: itemList.filter(i => statusOfItem(i) === 1).length,
      doneCount,
      overdueCount: itemList.filter(i => isOpen(i) && i.due && lib.midnight(i.due) < today).length,
      doneTodayCount: itemList.filter(i => i.at && i.at >= today).length,
      doneWeekCount: itemList.filter(i => i.at && i.at >= weekStart).length,
      pomoCount: itemList.reduce((sum, i) => sum + (i.pomo || 0), 0),
      bucketMap, tagMap, quadMap, deptStatList, empStatList,
    });
  }));

  server.registerTool('getListDept', {
    description: '读取部门列表。',
    inputSchema: {},
    annotations: READ_ONLY,
  }, serial(async () => {
    const state = await loadFullState();
    return resultOf({ deptList: state.deptList || [] });
  }));

  server.registerTool('getListEmp', {
    description: '读取员工列表，含所属部门 id。',
    inputSchema: {},
    annotations: READ_ONLY,
  }, serial(async () => {
    const state = await loadFullState();
    return resultOf({ empList: state.empList || [] });
  }));

  server.registerTool('addItemDept', {
    description: '新增部门。',
    inputSchema: {
      n: z.string().min(1).describe('部门名称'),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    if ((state.deptList || []).length >= 500) throw new Error('部门数量已达上限 500');
    const dept: Dept = { id: state.nid, n: args.n.trim() };
    state.nid += 1;
    state.deptList = [...(state.deptList || []), dept];
    await saveState(state);
    return resultOf({ added: dept });
  }));

  server.registerTool('renameItemDept', {
    description: '按 id 重命名部门。',
    inputSchema: {
      id: z.number().int(),
      n: z.string().min(1),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    const dept = findDept(state, args.id);
    dept.n = args.n.trim();
    await saveState(state);
    return resultOf({ updated: dept });
  }));

  server.registerTool('removeItemDept', {
    description: '按 id 删除部门：级联删除其员工，并清除任务上的相关指派。',
    inputSchema: {
      id: z.number().int(),
    },
    annotations: DESTRUCTIVE,
  }, serial(async (args) => {
    const state = await loadFullState();
    const dept = findDept(state, args.id);
    const deadEmpSet = new Set((state.empList || []).filter(e => e.deptId === dept.id).map(e => e.id));
    state.deptList = (state.deptList || []).filter(d => d.id !== dept.id);
    state.empList = (state.empList || []).filter(e => e.deptId !== dept.id);
    state.items = state.items.map(i => (i.deptId === dept.id || (i.empId != null && deadEmpSet.has(i.empId)))
      ? {
          ...i, deptId: undefined, empId: undefined,
          execEmpId: i.execEmpId != null && deadEmpSet.has(i.execEmpId) ? undefined : i.execEmpId,
          subEmpId: i.subEmpId != null && deadEmpSet.has(i.subEmpId) ? undefined : i.subEmpId,
        } : i);
    await saveState(state);
    return resultOf({ removedDept: dept, removedEmpCount: deadEmpSet.size });
  }));

  server.registerTool('addItemEmp', {
    description: '新增员工，必须归属一个已存在的部门；可顺带绑定群晖 SSO 用户名。',
    inputSchema: {
      n: z.string().min(1).describe('员工姓名'),
      deptId: z.number().int(),
      ssoUser: z.string().optional().describe('绑定的群晖 SSO 用户名，全站唯一'),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    if ((state.empList || []).length >= 2000) throw new Error('员工数量已达上限 2000');
    const dept = findDept(state, args.deptId);
    const emp: Emp = { id: state.nid, n: args.n.trim(), deptId: dept.id };
    if (args.ssoUser !== undefined) emp.ssoUser = checkSsoUser(state, args.ssoUser);
    state.nid += 1;
    state.empList = [...(state.empList || []), emp];
    await saveState(state);
    return resultOf({ added: emp });
  }));

  server.registerTool('moveItemEmp', {
    description: '按 id 把员工调到另一个已存在的部门。',
    inputSchema: {
      id: z.number().int(),
      deptId: z.number().int(),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    const emp = findEmp(state, args.id);
    emp.deptId = findDept(state, args.deptId).id;
    await saveState(state);
    return resultOf({ updated: emp });
  }));

  server.registerTool('removeItemEmp', {
    description: '按 id 删除员工：清除其任务上的员工/执行/提交指派。',
    inputSchema: {
      id: z.number().int(),
    },
    annotations: DESTRUCTIVE,
  }, serial(async (args) => {
    const state = await loadFullState();
    const emp = findEmp(state, args.id);
    state.empList = (state.empList || []).filter(e => e.id !== emp.id);
    state.items = state.items.map(i =>
      (i.empId === emp.id || i.execEmpId === emp.id || i.subEmpId === emp.id)
        ? {
            ...i,
            empId: i.empId === emp.id ? undefined : i.empId,
            execEmpId: i.execEmpId === emp.id ? undefined : i.execEmpId,
            subEmpId: i.subEmpId === emp.id ? undefined : i.subEmpId,
          } : i);
    await saveState(state);
    return resultOf({ removedEmp: emp });
  }));

  server.registerTool('setBindEmp', {
    description: '按 id 绑定或解绑员工的群晖 SSO 用户名：传 ssoUser 绑定，传空字符串解绑；' +
      '员工已绑定他人、或该 SSO 账号已被占用时报错。',
    inputSchema: {
      id: z.number().int(),
      ssoUser: z.string().describe('绑定的 SSO 用户名，空字符串表示解绑'),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    const emp = findEmp(state, args.id);
    const v = args.ssoUser.trim();
    if (v && emp.ssoUser && emp.ssoUser !== v) {
      throw new Error(`员工 ${emp.id} 已绑定 ${emp.ssoUser}，先解绑再换绑`);
    }
    const changed = (emp.ssoUser || '') !== v;
    if (v && changed) emp.ssoUser = checkSsoUser(state, v);
    if (!v) delete emp.ssoUser;
    await saveState(state);
    if (changed) {
      await addOpLog({
        action: 'mcp-bind', actor: 'mcp',
        itemTitle: emp.n, detail: { ssoUser: v },
      });
    }
    return resultOf({ updated: emp });
  }));

  server.registerTool('getListReply', {
    description: '读取一条待办的留言线程。',
    inputSchema: {
      id: z.number().int().describe('待办 id'),
    },
    annotations: READ_ONLY,
  }, serial(async (args) => {
    const state = await loadFullState();
    const item = findItem(state, args.id);
    return resultOf({ replyList: item.replyList || [] });
  }));

  server.registerTool('addItemReply', {
    description: '给一条待办追加留言，与动态页快速回复一致：文本去首尾空白、超 500 字截断；' +
      'empId 不传时记为未绑定来源（0）。',
    inputSchema: {
      id: z.number().int().describe('待办 id'),
      text: z.string().min(1).describe('留言内容'),
      empId: z.number().int().optional().describe('留言员工 id'),
    },
  }, serial(async (args) => {
    const state = await loadFullState();
    const item = findItem(state, args.id);
    const text = args.text.trim();
    if (!text) throw new Error('留言内容为空');
    if (args.empId !== undefined) findEmp(state, args.empId);
    const msg = { id: Date.now(), empId: args.empId || 0, text: text.slice(0, 500), at: Date.now() };
    item.replyList = [...(item.replyList || []), msg];
    await saveState(state);
    await addOpLog({
      action: 'mcp-reply', actor: 'mcp', itemId: item.id, itemTitle: item.t,
      detail: { empId: msg.empId, text: msg.text },
    });
    return resultOf({ added: msg });
  }));

  server.registerTool('getListOpLog', {
    description: '查询操作日志，按时间倒序。action 传 mcp 匹配全部 MCP 操作，也可传具体动作名。',
    inputSchema: {
      action: z.string().optional().describe('动作名或 mcp'),
      itemId: z.number().int().optional(),
      limit: z.number().int().min(1).max(500).default(50),
      offset: z.number().int().min(0).default(0),
    },
    annotations: READ_ONLY,
  }, serial(async (args) => {
    const action = args.action || '';
    if (action && action !== 'mcp' && !ACTION_SET.has(action)) {
      throw new Error('未知操作类型: ' + action);
    }
    const logList = await getListOpLog({
      action, itemId: args.itemId, limit: args.limit, offset: args.offset,
    });
    return resultOf({ logList });
  }));

  server.registerTool('getListUser', {
    description: '读取已登录过的用户及其角色（admin/user）。',
    inputSchema: {},
    annotations: READ_ONLY,
  }, serial(async () => {
    const userList = await getListUser();
    return resultOf({ userList });
  }));

  return server;
}

async function main(): Promise<void> {
  /* MCP 可能先于 HTTP 服务启动：建表与迁移都幂等，各自兜住。 */
  await initSchema();
  await migrateLegacyDeptEmp();
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  /* stdio 传输独占 stdout，一切诊断只能走 stderr。 */
  console.error('[mcp] todo-day MCP server 已启动 (stdio)');
}

main().catch((e: unknown) => {
  console.error('[mcp] 启动失败:', e instanceof Error ? e.message : String(e));
  process.exit(1);
});
