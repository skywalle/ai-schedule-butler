import type { State } from './types'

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
    if (!res.ok) throw new Error('接口返回 ' + res.status)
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
export async function getMe(): Promise<{ username: string } | null> {
  try {
    const res = await fetch(BASE + '/auth/me')
    if (!res.ok) return null
    return await res.json() as { username: string }
  } catch {
    return null
  }
}

export function getState() {
  return request<{ state: State | null }>('/state')
}

export function putState(state: State) {
  return request<{ ok: boolean }>('/state', {
    method: 'PUT',
    body: JSON.stringify({ state }),
  })
}
