import { useCallback, useEffect, useRef, useState } from 'react'
import Kit from './kit.ts'
import Tool from './tool.ts'
import { emptyState } from './todo.ts'
import { reviveRun } from './pomo.ts'
import { getState, putState } from './api.ts'
import { canPullState, isSameState } from './state-sync.ts'
import type { State } from './types.ts'

const store = Tool.store('todo-day', null as State | null)
const POLL_MS = 20_000
const RETRY_MS = 5_000

/* 旧缓存/旧服务端数据没有部门员工字段：读到就补齐，避免下游到处是兜底。
   旧数据还是单值分组 g：一并迁成 tagList，关键字聚合和筛选才有数。
   番茄钟会话按 endAt 重算剩余：整状态可能是几分钟前同步过来的。 */
const norm = (s: State | null): State | null =>
  s ? { deptList: [], empList: [], ...s, sort: (s.sort as string) === 'pri' ? 'manual' : s.sort,
        pomoRun: reviveRun(s.pomoRun),
        items: s.items.map(i => ({ ...i, tagList: i.tagList || (i.g ? [i.g] : []) })) } : s

/* 局域网 http://<IP> 不是安全上下文，crypto.randomUUID 可能不存在，退回随机串。 */
function makeClientId() {
  return globalThis.crypto?.randomUUID?.()
    || 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
}

/* 先用本地缓存渲染，再从服务端拉全量覆盖；本地改动防抖 500ms 推送。
   SSE 实时接收别人（网页或 MCP）的变更通知，20 秒轮询与回到前台作兜底。 */
export function useStateSync() {
  const [st, setSt] = useState<State>(() => norm(store.get()) || (emptyState() as State))
  const live = useRef(st)
  live.current = st
  const clientId = useRef(makeClientId())
  const booted = useRef(false)
  const dirty = useRef(false)
  const pushing = useRef(false)
  const pendingPull = useRef(false)
  const pulledState = useRef<State | null>(null)
  const pushTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const pull = useCallback(async () => {
    if (!canPullState({ dirty: dirty.current, pushing: pushing.current })) {
      pendingPull.current = true
      return
    }
    try {
      const { state } = await getState()
      if (!state || !Array.isArray(state.items)) return
      if (!canPullState({ dirty: dirty.current, pushing: pushing.current })) {
        pendingPull.current = true
        return
      }
      pendingPull.current = false
      const fresh = norm(state)!
      if (isSameState(live.current, fresh)) return
      pulledState.current = fresh
      live.current = fresh
      setSt(fresh)
    } catch { /* 服务端不可达：保持本地缓存 */ }
  }, [])

  const flush = useCallback(async (notify = true) => {
    clearTimeout(pushTimer.current)
    if (!dirty.current || pushing.current) return
    pushing.current = true
    const snapshot = live.current
    let saved = false
    try {
      await putState(snapshot, clientId.current)
      if (live.current === snapshot) dirty.current = false
      saved = true
    } catch {
      if (notify) Kit.toast('离线中，改动已存本地')
      /* 静默重试：恢复在线后清掉脏标记，不反复弹离线提示 */
      pushTimer.current = setTimeout(() => { flush(false) }, RETRY_MS)
    } finally {
      pushing.current = false
    }
    /* 推送期间错过的远端通知，等本地落库后立即补拉 */
    if (saved && !dirty.current && pendingPull.current) {
      pendingPull.current = false
      await pull()
    }
  }, [pull])

  useEffect(() => {
    store.set(st)
    if (!booted.current) { booted.current = true; return }
    /* 远端拉取落库的内容与库中一致，回写只会白白覆盖并发修改 */
    if (pulledState.current === st) { pulledState.current = null; return }
    dirty.current = true
    clearTimeout(pushTimer.current)
    pushTimer.current = setTimeout(() => { flush() }, 500)
    return () => clearTimeout(pushTimer.current)
  }, [st, flush])

  /* 浏览器原生 EventSource 断线自动重连；onopen 在每次重连成功时补拉一次，防漏事件。 */
  useEffect(() => {
    if (typeof EventSource === 'undefined') return
    const source = new EventSource('/api/state/event?clientId=' + encodeURIComponent(clientId.current))
    source.onopen = () => { pull() }
    source.addEventListener('state-changed', () => { pull() })
    return () => source.close()
  }, [pull])

  useEffect(() => {
    pull()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') pull()
    }, POLL_MS)
    const onActive = () => { if (document.visibilityState === 'visible') pull() }
    document.addEventListener('visibilitychange', onActive)
    window.addEventListener('focus', onActive)
    return () => {
      clearInterval(timer)
      clearTimeout(pushTimer.current)
      document.removeEventListener('visibilitychange', onActive)
      window.removeEventListener('focus', onActive)
    }
  }, [pull])

  const patch = useCallback((f: (s: State) => State) => {
    setSt(s => f({ ...s, items: s.items.slice() }))
  }, [])

  return { st, live, patch }
}
