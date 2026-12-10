'use strict';

const { ping } = require('../db');
const { loadState, upsertState } = require('../repo/state');
const { checkState } = require('../repo/check-state');
const { stateHub } = require('../service/state-hub');
const { formatLocalDateTime } = require('../common');

/* 校验不通过返回错误文案而不是抛异常：字段名带下标，前端能直接定位。 */

/* 部门员工归一化：按 id 排序、空值拉平，整包替换前先判断"有没有动"。 */
function normalizeDept(deptList) {
  return (deptList || [])
    .map(d => [d.id, d.n])
    .sort((a, b) => a[0] - b[0]);
}

function normalizeEmp(empList) {
  return (empList || [])
    .map(e => [e.id, e.n, e.deptId, e.ssoUser || ''])
    .sort((a, b) => a[0] - b[0]);
}

/* 普通用户只能改待办：部门员工与库中现状不一致就拒绝。 */
async function checkPermDeptEmp(req, state) {
  if (!req.authRole || req.authRole === 'admin') return null;
  const current = await loadState();
  const sameDept = JSON.stringify(normalizeDept(state.deptList)) ===
    JSON.stringify(normalizeDept(current && current.deptList));
  const sameEmp = JSON.stringify(normalizeEmp(state.empList)) ===
    JSON.stringify(normalizeEmp(current && current.empList));
  if (!sameDept || !sameEmp) return '只有管理员能修改部门与员工';
  return null;
}

module.exports = async function routeState(app) {
  app.get('/api/health', async () => {
    await ping();
    return { ok: true, time: formatLocalDateTime(new Date()) };
  });

  app.get('/api/state', async () => {
    const state = await loadState();
    return { state };
  });

  app.put('/api/state', async (req, reply) => {
    const err = checkState(req.body && req.body.state);
    if (err) return reply.code(400).send({ error: err });
    const permErr = await checkPermDeptEmp(req, req.body.state);
    if (permErr) return reply.code(403).send({ error: permErr });
    await upsertState(req.body.state);
    stateHub.notifyChange(String(req.headers['x-client-id'] || ''));
    return { ok: true };
  });
};
