import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ping } from '../db.ts';
import { loadState, upsertState } from '../repo/state.ts';
import { checkState } from '../repo/check-state.ts';
import { stateHub } from '../service/state-hub.ts';
import { formatLocalDateTime } from '../common.ts';
import type { Dept, Emp, State } from '../types.ts';

/* 校验不通过返回错误文案而不是抛异常：字段名带下标，前端能直接定位。 */

/* 部门员工归一化：按 id 排序、空值拉平，整包替换前先判断"有没有动"。 */
function normalizeDept(deptList: Dept[] | undefined) {
  return (deptList || [])
    .map(d => [d.id, d.n] as [number, string])
    .sort((a, b) => a[0] - b[0]);
}

function normalizeEmp(empList: Emp[] | undefined) {
  return (empList || [])
    .map(e => [e.id, e.n, e.deptId, e.ssoUser || ''] as [number, string, number, string])
    .sort((a, b) => a[0] - b[0]);
}

/* 普通用户只能改待办：部门员工与库中现状不一致就拒绝。 */
async function checkPermDeptEmp(req: FastifyRequest, state: State): Promise<string | null> {
  if (!req.authRole || req.authRole === 'admin') return null;
  const current = await loadState();
  const sameDept = JSON.stringify(normalizeDept(state.deptList)) ===
    JSON.stringify(normalizeDept(current?.deptList));
  const sameEmp = JSON.stringify(normalizeEmp(state.empList)) ===
    JSON.stringify(normalizeEmp(current?.empList));
  if (!sameDept || !sameEmp) return '只有管理员能修改部门与员工';
  return null;
}

export default async function routeState(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async () => {
    await ping();
    return { ok: true, time: formatLocalDateTime(new Date()) };
  });

  app.get('/api/state', async () => {
    const state = await loadState();
    return { state };
  });

  app.put<{ Body: { state?: unknown } }>('/api/state', async (req, reply) => {
    const err = checkState(req.body && req.body.state);
    if (err) return reply.code(400).send({ error: err });
    const nextState = req.body!.state as State;
    const permErr = await checkPermDeptEmp(req, nextState);
    if (permErr) return reply.code(403).send({ error: permErr });
    await upsertState(nextState);
    stateHub.notifyChange(String(req.headers['x-client-id'] || ''));
    return { ok: true };
  });
}
