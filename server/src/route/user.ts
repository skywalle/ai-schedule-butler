import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ROLE_ADMIN,
  getListUser,
  setRoleUser,
  getCountAdmin,
  getInfoUser,
  checkRole,
} from '../repo/user.ts';

/* 用户角色管理：仅管理员可用。只在认证开启时注册（见 server.ts）。 */

/* 统一挡在路由入口：guard 已保证登录，这里只查角色。 */
async function checkAdmin(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (req.authRole !== ROLE_ADMIN) {
    reply.code(403).send({ error: '只有管理员能管理用户角色' });
    return false;
  }
  return true;
}

export default async function routeUser(app: FastifyInstance): Promise<void> {
  app.get('/api/user', async (req, reply) => {
    if (!(await checkAdmin(req, reply))) return;
    return { userList: await getListUser() };
  });

  app.patch<{ Body: { username?: string; role?: string } }>('/api/user', async (req, reply) => {
    if (!(await checkAdmin(req, reply))) return;
    const { username, role } = req.body || {};
    if (typeof username !== 'string' || !username) {
      return reply.code(400).send({ error: 'username 缺失' });
    }
    if (!checkRole(role)) {
      return reply.code(400).send({ error: 'role 必须是 admin 或 user' });
    }
    const target = await getInfoUser(username);
    if (!target) return reply.code(404).send({ error: '用户不存在: ' + username });
    /* 系统不能没有管理员：降级最后一个 admin 会让角色管理失控。 */
    if (target.role === ROLE_ADMIN && role !== ROLE_ADMIN) {
      if ((await getCountAdmin()) <= 1) {
        return reply.code(400).send({ error: '至少保留一名管理员' });
      }
    }
    await setRoleUser(username, role);
    return { ok: true };
  });
}
