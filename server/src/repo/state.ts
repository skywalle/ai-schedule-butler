import type { ResultSetHeader } from 'mysql2';
import { getPool } from '../db.ts';
import type { BindEmpResult, CountRow, Dept, DeptRow, Emp, EmpRow, State, StateRow } from '../types.ts';

/* 全站只有一份状态（id 固定 1）：items/sort/nid/titles/pomoRun 存 payload，
   部门与员工存独立表；读时拼装成前端整包模型，写时拆分落库，对外语义不变。 */
const STATE_ID = 1;

/* mysql2 对 JSON 列多数驱动版本已返回对象，字符串兜底解析。 */
function parsePayload(payload: string | State): State {
  return typeof payload === 'string' ? JSON.parse(payload) as State : payload;
}

export async function loadState(): Promise<State | null> {
  const pool = getPool();
  const [rows] = await pool.query<StateRow[]>(
    'SELECT payload FROM todo_state WHERE id = ?',
    [STATE_ID]
  );
  const [deptRes, empRes] = await Promise.all([
    pool.query<DeptRow[]>('SELECT id, n FROM dept ORDER BY id'),
    pool.query<EmpRow[]>('SELECT id, n, dept_id, sso_user FROM emp ORDER BY id'),
  ]);
  const payload = rows.length ? parsePayload(rows[0].payload) : null;
  /* 老库可能还没迁：两表皆空时兜底读 payload 内嵌列表，任一写操作都会完成迁移。 */
  const deptList: Dept[] = deptRes[0].length
    ? deptRes[0].map(r => ({ id: r.id, n: r.n }))
    : (payload && payload.deptList) || [];
  const empList: Emp[] = empRes[0].length
    ? empRes[0].map(r => ({ id: r.id, n: r.n, deptId: r.dept_id, ssoUser: r.sso_user || undefined }))
    : (payload && payload.empList) || [];
  if (!payload) return null;
  const rest = { ...payload };
  delete rest.deptList;
  delete rest.empList;
  return { ...rest, deptList, empList };
}

/* 整包替换语义与前端一一对应。payload 行先写拿住行锁，再整表替换部门员工，
   单事务提交：并发写仍等价于单行的后写覆盖先写。 */
export async function upsertState(state: State): Promise<State> {
  const pool = getPool();
  const { deptList, empList, ...rest } = state;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT INTO todo_state (id, payload) VALUES (?, ?) ' +
      'ON DUPLICATE KEY UPDATE payload = VALUES(payload)',
      [STATE_ID, JSON.stringify(rest)]
    );
    await conn.query('DELETE FROM emp');
    await conn.query('DELETE FROM dept');
    if (deptList && deptList.length) {
      await conn.query('INSERT INTO dept (id, n) VALUES ?',
        [deptList.map(d => [d.id, d.n])]);
    }
    if (empList && empList.length) {
      await conn.query('INSERT INTO emp (id, n, dept_id, sso_user) VALUES ?',
        [empList.map(e => [e.id, e.n, e.deptId, e.ssoUser || null])]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return state;
}

/* 自助绑定：登录人把一位未绑定员工认领到自己名下。
   不走整包 PUT：普通用户无权整包改 empList（见 route/state.ts 的 checkPermDeptEmp）。
   返回结果码，错误文案由路由层组装。 */
export async function bindEmpSso({ empId, ssoUser }: { empId: number; ssoUser: string }): Promise<BindEmpResult> {
  const state = await loadState();
  const empList = (state && state.empList) || [];
  const emp = empList.find(e => e.id === empId);
  if (!emp) return { code: 'emp-missing' };
  if (emp.ssoUser === ssoUser) return { code: 'ok', empName: emp.n };
  if (emp.ssoUser) return { code: 'emp-taken' };
  const bound = empList.find(e => e.ssoUser === ssoUser);
  if (bound) return { code: 'user-bound', empName: bound.n };

  const pool = getPool();
  const [cnt] = await pool.query<CountRow[]>('SELECT COUNT(*) AS c FROM emp');
  if (cnt[0].c > 0) {
    /* 条件更新兜底并发：两人同时认领同一员工，只有一个 affectedRows = 1。 */
    const [res] = await pool.query<ResultSetHeader>(
      "UPDATE emp SET sso_user = ? WHERE id = ? AND (sso_user IS NULL OR sso_user = '')",
      [ssoUser, empId]
    );
    if (res.affectedRows === 0) return { code: 'emp-taken' };
  } else {
    /* 老库未迁移（emp 表空、列表还在 payload）：整包写回，顺带完成迁移。 */
    await upsertState({
      ...state!,
      empList: empList.map(e => (e.id === empId ? { ...e, ssoUser } : e)),
    });
  }
  return { code: 'ok', empName: emp.n };
}

/* 老库把部门员工内嵌在 payload：两表皆空且 payload 带列表时搬一次，幂等。 */
export async function migrateLegacyDeptEmp(): Promise<void> {
  const pool = getPool();
  const [dRows] = await pool.query<CountRow[]>('SELECT COUNT(*) AS c FROM dept');
  const [eRows] = await pool.query<CountRow[]>('SELECT COUNT(*) AS c FROM emp');
  if (dRows[0].c > 0 || eRows[0].c > 0) return;
  const [rows] = await pool.query<StateRow[]>('SELECT payload FROM todo_state WHERE id = ?', [STATE_ID]);
  if (!rows.length) return;
  const payload = parsePayload(rows[0].payload);
  const deptList = payload.deptList || [];
  const empList = payload.empList || [];
  if (!deptList.length && !empList.length) return;
  const rest = { ...payload };
  delete rest.deptList;
  delete rest.empList;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (deptList.length) {
      await conn.query('INSERT INTO dept (id, n) VALUES ?',
        [deptList.map(d => [d.id, d.n])]);
    }
    if (empList.length) {
      await conn.query('INSERT INTO emp (id, n, dept_id, sso_user) VALUES ?',
        [empList.map(e => [e.id, e.n, e.deptId, e.ssoUser || null])]);
    }
    await conn.query('UPDATE todo_state SET payload = ? WHERE id = ?',
      [JSON.stringify(rest), STATE_ID]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
