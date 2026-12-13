import type { RowDataPacket } from 'mysql2';
import type { Attachment, Dept, Emp, Item, PomoRun, Reply, State } from '../../src/lib/types.ts';

export type UserRole = 'admin' | 'user';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: string
    authRole?: UserRole
  }
}

export interface StateRow extends RowDataPacket {
  payload: string | State
}

export interface DeptRow extends RowDataPacket {
  id: number
  n: string
}

export interface EmpRow extends RowDataPacket {
  id: number
  n: string
  dept_id: number
  sso_user: string | null
}

export interface CountRow extends RowDataPacket {
  c: number
}

export interface SessionRow extends RowDataPacket {
  username: string
}

export interface UserRow extends RowDataPacket {
  username: string
  role: UserRole
}

export interface OpLogRow extends RowDataPacket {
  id: number
  at: Date
  actor: string | null
  action: string
  item_id: number | null
  item_title: string
  detail: string | Record<string, unknown> | null
}

export interface OpLogEntry {
  action: string
  actor?: string | null
  itemId?: number | null
  itemTitle?: string
  detail?: unknown
}

export interface OpLogQuery {
  action?: string
  itemId?: number
  limit: number
  offset: number
}

export interface OpLogItem {
  id: number
  at: string
  actor: string | null
  action: string
  itemId: number | null
  itemTitle: string
  detail: Record<string, unknown> | null
}

export type BindEmpResult =
  | { code: 'ok'; empName: string }
  | { code: 'emp-missing' }
  | { code: 'emp-taken' }
  | { code: 'user-bound'; empName: string };

export type { Attachment, Dept, Emp, Item, PomoRun, Reply, State };
