import type { Attachment, State } from './types.ts'

/* 服务端状态同步：整体拉取、整体保存。 */
const BASE = '/api'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(BASE + path, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
    if (res.status === 401 && !path.startsWith('/auth/')) {
      /* 会话失效：跳群晖登录页，授权成功后会跳回本应用。 */
      location.href = '/api/auth/login'
      throw new Error('登录已失效')
    }
    if (!res.ok) {
      /* 服务端错误体带中文文案（如绑定冲突原因），透传给 toast。 */
      let detail = ''
      try { detail = (await res.json())?.error || '' } catch { /* 非 JSON 错误体忽略 */ }
      throw new Error(detail || '接口返回 ' + res.status)
    }
    return await res.json() as T
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    throw new Error('同步失败 ' + path + '：' + why)
  } finally {
    clearTimeout(timer)
  }
}

/* 登录身份：未开认证（404）、会话失效（401）、网络错误都返回 null，
   调用方隐藏账户区即可，不打扰主流程。 */
export async function getMe(): Promise<{ username: string; role: string } | null> {
  try {
    const res = await fetch(BASE + '/auth/me')
    if (!res.ok) return null
    return await res.json() as { username: string; role: string }
  } catch {
    return null
  }
}

/* 自助绑定员工：服务端直接改 emp.sso_user，绕过整包 PUT 的管理员限制。 */
export function bindEmp(empId: number) {
  return request<{ ok: boolean; empName: string }>('/auth/bind', {
    method: 'POST',
    body: JSON.stringify({ empId }),
  })
}

export interface UserRole {
  username: string
  role: string
}

/* 用户角色管理：仅管理员可调，服务端会挡 403。 */
export function getListUser() {
  return request<{ userList: UserRole[] }>('/user')
}

export function setRoleUser(username: string, role: string) {
  return request<{ ok: boolean }>('/user', {
    method: 'PATCH',
    body: JSON.stringify({ username, role }),
  })
}

export function getState() {
  return request<{ state: State | null }>('/state')
}

/* 操作日志：操作点显式上报，展示端分页拉取。 */
export interface OpLog {
  id: number
  at: string
  actor: string | null
  action: string
  itemId: number | null
  itemTitle: string
  detail: Record<string, unknown> | null
}

export function postLog(entry: {
  action: string
  itemId?: number | null
  itemTitle?: string
  detail?: Record<string, unknown>
}) {
  return request<{ ok: boolean }>('/log', {
    method: 'POST',
    body: JSON.stringify(entry),
  })
}

export function getListLog(query: { action?: string; limit?: number; offset?: number }) {
  const param = new URLSearchParams()
  if (query.action) param.set('action', query.action)
  if (query.limit !== undefined) param.set('limit', String(query.limit))
  if (query.offset !== undefined) param.set('offset', String(query.offset))
  return request<{ logList: OpLog[] }>('/log?' + param.toString())
}

/* 附件上传：原始二进制流直传服务端，不走 JSON，也不沿用状态同步的 8 秒短超时。 */
export async function uploadAttachment(file: File): Promise<Attachment> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 60000)
  try {
    const res = await fetch(BASE + '/attachment?name=' + encodeURIComponent(file.name), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
      signal: ctrl.signal,
    })
    if (res.status === 401) {
      location.href = '/api/auth/login'
      throw new Error('登录已失效')
    }
    if (!res.ok) {
      let detail = ''
      try { detail = (await res.json())?.error || '' } catch { /* 非 JSON 错误体忽略 */ }
      throw new Error(detail || '上传返回 ' + res.status)
    }
    return await res.json() as Attachment
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    throw new Error('上传「' + file.name + '」失败：' + why)
  } finally {
    clearTimeout(timer)
  }
}

export function putState(state: State, clientId?: string) {
  return request<{ ok: boolean }>('/state', {
    method: 'PUT',
    headers: clientId ? { 'X-Client-Id': clientId } : undefined,
    body: JSON.stringify({ state }),
  })
}
