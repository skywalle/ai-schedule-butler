/* 整状态校验：HTTP 路由与 MCP 工具共用，写库前必须过同一套规则。 */
import type { Attachment, Dept, Emp, Item, State } from '../types.ts';

/* SSO 用户名绑定上限：群晖用户名不会超过这个长度，超出基本是脏数据。 */
const SSO_USER_MAX_LEN = 128;

/* 部门与员工名称列上限：VARCHAR(255)，先校验给 400，别让 MySQL 报错变 500。 */
const NAME_MAX_LEN = 255;

/* 单任务附件上限：防止脏数据把整包状态撑大。 */
const ATTACHMENT_MAX_COUNT = 20;
const ATTACHMENT_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

export function checkAttachmentList(attachmentList: Attachment[] | undefined, path: string): string | null {
  if (attachmentList === undefined) return null;
  if (!Array.isArray(attachmentList)) return `${path} 必须是数组`;
  if (attachmentList.length > ATTACHMENT_MAX_COUNT) return `${path} 超出上限 ${ATTACHMENT_MAX_COUNT}`;
  for (let i = 0; i < attachmentList.length; i++) {
    const a = attachmentList[i] as Partial<Attachment> | null;
    if (!a || typeof a !== 'object') return `${path}[${i}] 不是对象`;
    if (typeof a.id !== 'string' || !ATTACHMENT_ID_PATTERN.test(a.id) || a.id.includes('..')) {
      return `${path}[${i}].id 非法`;
    }
    if (typeof a.name !== 'string' || !a.name.trim() || a.name.length > NAME_MAX_LEN) {
      return `${path}[${i}].name 为空或超长`;
    }
    if (typeof a.mime !== 'string' || a.mime.length > 128) return `${path}[${i}].mime 非法`;
    if (!Number.isSafeInteger(a.size) || (a.size as number) < 0) return `${path}[${i}].size 非法`;
    if (a.url !== '/api/attachment/' + a.id) return `${path}[${i}].url 与 id 不一致`;
  }
  return null;
}

export function checkState(state: unknown): string | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return 'state 缺失或不是对象';
  }
  const s = state as Partial<State>;
  if (!Array.isArray(s.items)) return 'state.items 必须是数组';
  if (s.items.length > 5000) return 'state.items 超出上限 5000';

  /* 部门/员工可缺省（旧数据没有）：先建 id 集合，再校验 items 的引用。 */
  const deptIds = new Set<number>();
  const empIds = new Set<number>();
  const err = checkDeptList(s.deptList, deptIds) || checkEmpList(s.empList, deptIds, empIds);
  if (err) return err;

  for (let i = 0; i < s.items.length; i++) {
    const it = s.items[i] as Partial<Item> | null;
    if (!it || typeof it !== 'object') return `state.items[${i}] 不是对象`;
    if (typeof it.t !== 'string' || !it.t.trim()) return `state.items[${i}].t 为空`;
    if (!Number.isSafeInteger(it.id)) return `state.items[${i}].id 不是安全整数`;
    if (it.deptId !== undefined && !deptIds.has(it.deptId)) {
      return `state.items[${i}].deptId 指向不存在的部门`;
    }
    if (it.empId !== undefined && !empIds.has(it.empId)) {
      return `state.items[${i}].empId 指向不存在的员工`;
    }
    if (it.execEmpId !== undefined && !empIds.has(it.execEmpId)) {
      return `state.items[${i}].execEmpId 指向不存在的员工`;
    }
    if (it.subEmpId !== undefined && !empIds.has(it.subEmpId)) {
      return `state.items[${i}].subEmpId 指向不存在的员工`;
    }
    const attErr = checkAttachmentList(it.attachmentList, `state.items[${i}].attachmentList`);
    if (attErr) return attErr;
  }
  /* 番茄钟会话可缺省；存在时必须是挂在有效待办上的形状合法对象。 */
  if (s.pomoRun !== undefined) {
    const r = s.pomoRun;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return 'state.pomoRun 不是对象';
    if (!s.items.some(it => it.id === r.itemId)) {
      return 'state.pomoRun.itemId 指向不存在的待办';
    }
    if (r.kind !== 'focus' && r.kind !== 'break') return 'state.pomoRun.kind 必须是 focus 或 break';
    if (!Number.isFinite(r.endAt) || !Number.isFinite(r.leftMs)) {
      return 'state.pomoRun.endAt/leftMs 必须是数字';
    }
    if (!Number.isSafeInteger(r.cycle) || r.cycle < 0) return 'state.pomoRun.cycle 必须是非负整数';
    if (typeof r.paused !== 'boolean') return 'state.pomoRun.paused 必须是布尔值';
  }
  return null;
}

function checkDeptList(deptList: Dept[] | undefined, deptIds: Set<number>): string | null {
  if (deptList === undefined) return null;
  if (!Array.isArray(deptList)) return 'state.deptList 必须是数组';
  if (deptList.length > 500) return 'state.deptList 超出上限 500';
  for (let i = 0; i < deptList.length; i++) {
    const d = deptList[i] as Partial<Dept> | null;
    if (!d || typeof d !== 'object') return `state.deptList[${i}] 不是对象`;
    if (typeof d.n !== 'string' || !d.n.trim()) return `state.deptList[${i}].n 为空`;
    if (d.n.length > NAME_MAX_LEN) return `state.deptList[${i}].n 超出上限 ${NAME_MAX_LEN}`;
    if (!Number.isSafeInteger(d.id)) return `state.deptList[${i}].id 不是安全整数`;
    if (deptIds.has(d.id!)) return `state.deptList[${i}].id 重复`;
    deptIds.add(d.id!);
  }
  return null;
}

function checkEmpList(empList: Emp[] | undefined, deptIds: Set<number>, empIds: Set<number>): string | null {
  if (empList === undefined) return null;
  if (!Array.isArray(empList)) return 'state.empList 必须是数组';
  if (empList.length > 2000) return 'state.empList 超出上限 2000';
  /* 绑定用于"登录人 → 员工"识别：一个 SSO 用户名只能绑一个员工。 */
  const ssoUserSet = new Set<string>();
  for (let i = 0; i < empList.length; i++) {
    const e = empList[i] as Partial<Emp> | null;
    if (!e || typeof e !== 'object') return `state.empList[${i}] 不是对象`;
    if (typeof e.n !== 'string' || !e.n.trim()) return `state.empList[${i}].n 为空`;
    if (e.n.length > NAME_MAX_LEN) return `state.empList[${i}].n 超出上限 ${NAME_MAX_LEN}`;
    if (!Number.isSafeInteger(e.id)) return `state.empList[${i}].id 不是安全整数`;
    if (!deptIds.has(e.deptId!)) return `state.empList[${i}].deptId 指向不存在的部门`;
    if (e.ssoUser !== undefined) {
      if (typeof e.ssoUser !== 'string' || !e.ssoUser.trim()) {
        return `state.empList[${i}].ssoUser 为空`;
      }
      const ssoUser = e.ssoUser.trim();
      if (ssoUser.length > SSO_USER_MAX_LEN) {
        return `state.empList[${i}].ssoUser 超出上限 ${SSO_USER_MAX_LEN}`;
      }
      if (ssoUserSet.has(ssoUser)) return `state.empList[${i}].ssoUser 重复`;
      ssoUserSet.add(ssoUser);
    }
    if (empIds.has(e.id!)) return `state.empList[${i}].id 重复`;
    empIds.add(e.id!);
  }
  return null;
}
