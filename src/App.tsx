import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Kit from './lib/kit.ts'
import Tool from './lib/tool.ts'
import { editItem, newItem } from './lib/edit.ts'
import { SORTS, TODAY, DAY, assigneeIdOf, dueText, fmtDate, isNewAssign, matchTitle, midnight, parseDoneTitle, parseInput, statusOf, tagListOf, visible } from './lib/todo.ts'
import { getBreakMin, makeBreakRun, makeFocusRun, nextFocusRun } from './lib/pomo.ts'
import { getMe, postLog, bindEmp } from './lib/api.ts'
import { useStateSync } from './lib/use-state-sync.ts'
import { isKnownPath, pathOfView, viewOfPath } from './lib/route.ts'
import { bindSheet } from './lib/bind.ts'
import type { Item, State } from './lib/types.ts'
import Sidebar from './components/Sidebar.tsx'
import Board from './components/Board.tsx'
import Kanban from './components/Kanban.tsx'
import List from './components/List.tsx'
import ListSearch from './components/ListSearch.tsx'
import BigCalendar from './components/BigCalendar.tsx'
import Progress from './components/Progress.tsx'
import Feed from './components/Feed.tsx'
import type { DoneDraft } from './components/FeedDoneAdd.tsx'
import LogView from './components/Log.tsx'
import Team from './components/Team.tsx'
import Planner from './components/Planner.tsx'
import PomoDock, { type PomoCtl } from './components/PomoDock.tsx'

/* 动态页未读水位：上次离开「动态」的时刻，晚于它的完成、留言与新指派算新动态。 */
const readAtStore = Tool.store('feed-read-at', 0)
const PLUS = <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
/* 视图标题：顶栏与浏览器标签页标题共用一份。 */
const TITLES: Record<string, string> = { today: '规划', board: '象限', list: '清单', cal: '日历', prog: '进度', feed: '动态', log: '日志', team: '人员' }

export default function App() {
  const { st, live, patch } = useStateSync()
  /* 视图跟地址栏走：初始值从 URL 解析，刷新与直达链接才能落在原页面。 */
  const [view, setViewState] = useState<string>(() => viewOfPath(location.pathname))
  const [listMode, setListMode] = useState('flow') // flow | all
  const [tag, setTag] = useState('')             // '' = 全部关键字
  const [filter, setFilter] = useState('all')
  const [titleQuery, setTitleQuery] = useState('')
  const [daySel, setDaySel] = useState(0)
  const [me, setMe] = useState('')
  /* 动态页已读水位（本地）：新完成的高亮与角标都以它为界。 */
  const [feedReadAt, setFeedReadAt] = useState<number>(() => readAtStore.get())
  const themeHost = useRef<HTMLDivElement>(null)
  const filterEl = useRef<HTMLDivElement>(null)
  const modeEl = useRef<HTMLDivElement>(null)
  const acts = useRef<HTMLSpanElement>(null)
  const bindPrompted = useRef(false)

  /* 登录身份只取一次：新增任务要用它找绑定的员工。 */
  useEffect(() => {
    getMe().then(info => { if (info) setMe(info.username) })
  }, [])

  /* 切视图压一条历史记录；同视图不重复压栈，后退才不会卡在原地。 */
  const setView = (v: string) => {
    if (v === view) return
    history.pushState(null, '', pathOfView(v))
    setViewState(v)
  }

  /* 前进后退：地址栏变了，视图跟着走。 */
  useEffect(() => {
    const onPop = () => setViewState(viewOfPath(location.pathname))
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  /* 首次落地：'/' 或未知路径改成默认视图的规范地址，地址栏与所见页面一致。 */
  useEffect(() => {
    if (!isKnownPath(location.pathname)) {
      history.replaceState(null, '', pathOfView(viewOfPath(location.pathname)))
    }
  }, [])

  /* 标签页标题跟着视图走：多开几个标签也分得清谁是谁。 */
  useEffect(() => { document.title = TITLES[view] + ' · AI日程大管家' }, [view])

  /* 操作日志：fire-and-forget 上报，失败只告警，不阻塞本地变更。 */
  const logOp = (action: string, item: { id?: number; t: string }, detail?: Record<string, unknown>) => {
    postLog({ action, itemId: item.id ?? null, itemTitle: item.t, detail })
      .catch(e => console.warn('日志上报失败:', e))
  }

  /* 模式切换 seg：清单页挂载时绑定。 */
  useEffect(() => {
    if (view === 'list' && modeEl.current) {
      Kit.seg(modeEl.current, (v: string) => setListMode(v))
    }
  }, [view])
  /* 全部清单模式的筛选 seg：条件渲染，元素出现时再绑定。 */
  useEffect(() => {
    if (listMode === 'all' && filterEl.current) {
      Kit.seg(filterEl.current, (v: string) => setFilter(v))
    }
  }, [listMode])

  /* 全局动作：导出 + 主题。侧边栏底部 + 顶栏右侧共用。 */
  useEffect(() => {
    const host = acts.current
    if (!host) return
    Tool.exportBar(host, {
      name: 'todo',
      poster: () => {
        const items = live.current.items
        const todays = items.filter(i => i.due && midnight(i.due) <= TODAY)
        const doneN = todays.filter(i => i.done).length
        return Tool.poster({
          brand: 'AI日程大管家',
          title: fmtDate(Date.now()),
          subtitle: '今天要做的事',
          hero: {
            value: todays.length ? String(Math.round(doneN / todays.length * 100)) : '0',
            unit: '%', caption: doneN + ' / ' + todays.length + ' 已完成',
          },
          rows: items.filter(i => statusOf(i) !== 2).slice(0, 7)
            .map(i => [i.t.length > 16 ? i.t.slice(0, 16) + '…' : i.t, dueText(i) || '—']),
          note: items.filter(i => statusOf(i) !== 2 && i.due && midnight(i.due) < TODAY).length
            ? '有逾期事项，先清掉它们。' : '',
          footer: 'AI日程大管家',
        })
      },
    })
    return () => { host.innerHTML = '' }
  }, [])
  useEffect(() => {
    if (!themeHost.current) return
    const btn = Kit.themeToggle(null, themeHost.current)
    return () => btn.remove()
  }, [])

  /* 关键字筛选：一条 todo 可挂多个关键字，选中即只显示带它的 */
  const scoped = useMemo(() => {
    let v = tag ? st.items.filter(i => tagListOf(i).includes(tag)) : st.items
    return v
  }, [st.items, tag])
  /* 标题搜索对清单两种模式同时生效：流程视图与全部清单共用同一关键字。 */
  const matched = useMemo(() =>
    titleQuery.trim() ? scoped.filter(i => matchTitle(i, titleQuery)) : scoped,
    [scoped, titleQuery])
  const shown = useMemo(() => {
    let v = visible(matched, filter, st.sort) as Item[]
    if (daySel) v = v.filter(i => i.due && midnight(i.due) === daySel)
    return v
  }, [matched, st.sort, filter, daySel])

  /* 「规划」视图：逾期 + 今天起 7 天内的条目，按天分列。 */
  const todayItems = useMemo(() =>
    scoped.filter(i => i.due && midnight(i.due) <= TODAY + DAY * 6) as Item[], [scoped])

  /* 部门/员工 id → 名称：任务卡片上解析指派用。 */
  const deptList = st.deptList || []
  const empList = st.empList || []
  const allTagList = useMemo(() => [...new Set(st.items.flatMap(i => tagListOf(i)))], [st.items])
  const deptMap = useMemo(() => new Map(deptList.map(d => [d.id, d.n] as [number, string])), [deptList])
  const empMap = useMemo(() => new Map(empList.map(e => [e.id, e.n] as [number, string])), [empList])
  /* 登录账号绑定的员工：新增任务的执行/提交员工默认值，未登录或未绑定为 0。 */
  const boundEmpId = useMemo(
    () => empList.find(e => e.ssoUser && e.ssoUser === me)?.id || 0, [empList, me])

  /* 「动态」未读两类：我提交的任务被完成；@我的任务有新指派或别人新留言。 */
  const newsSub = useMemo(() => !boundEmpId ? 0 :
    st.items.filter(i => i.subEmpId === boundEmpId && statusOf(i) === 2 && (i.at || 0) > feedReadAt).length,
    [st.items, boundEmpId, feedReadAt])
  const newsAt = useMemo(() => !boundEmpId ? 0 :
    st.items.filter(i => isNewAssign(i, boundEmpId, feedReadAt) ||
      ((i.execEmpId === boundEmpId || i.empId === boundEmpId) &&
        (i.replyList || []).some(r => r.at > feedReadAt && r.empId !== boundEmpId))).length,
    [st.items, boundEmpId, feedReadAt])
  /* 侧边栏一个角标：两类未读加总。 */
  const feedNews = newsSub + newsAt

  /* 已读水位只在「从动态页离开」时抬高：停留期间新完成一直高亮。
     启动不抬水位，昨天完成的任务今早进来仍算新动态。 */
  const prevView = useRef(view)
  useEffect(() => {
    const from = prevView.current
    prevView.current = view
    if (from !== 'feed' || view === 'feed') return
    const ts = Date.now()
    readAtStore.set(ts)
    setFeedReadAt(ts)
  }, [view])

  /* 自助绑定：服务端改 emp.sso_user，成功后本地同步同一改动。
     随后的防抖整包 PUT 与库中一致，普通用户也能过 checkPermDeptEmp。 */
  const bindEmpTo = async (empId: number): Promise<boolean> => {
    try {
      const r = await bindEmp(empId)
      patch(s => ({ ...s, empList: (s.empList || []).map(x => x.id === empId ? { ...x, ssoUser: me } : x) }))
      logOp('bind', { id: empId, t: r.empName })
      Tool.sound.pop(); Tool.haptic(10)
      Kit.toast('已绑定到 ' + r.empName)
      return true
    } catch (e) {
      Kit.toast(e instanceof Error ? e.message : '绑定失败')
      return false
    }
  }

  /* 登录后未绑定员工：自动弹一次绑定面板引导，关掉不再弹（本次加载内）。 */
  useEffect(() => {
    if (bindPrompted.current) return
    if (!me || boundEmpId || !empList.some(e => !e.ssoUser)) return
    bindPrompted.current = true
    bindSheet({ me, empList, onBind: bindEmpTo })
  }, [me, boundEmpId, empList])

  /* 新建任务：弹居中面板，保存后插入。执行/提交员工默认取登录绑定员工。 */
  const openNew = (preset: { status?: number; quad?: number; t?: string; due?: number; execEmpId?: number; subEmpId?: number } = {}) => {
    newItem({ execEmpId: boundEmpId || undefined, subEmpId: boundEmpId || undefined, ...preset }, (item) => {
      const id = live.current.nid
      patch(s => ({
        ...s,
        items: [{ ...item, id: s.nid, createdAt: Date.now() }, ...s.items],
        nid: s.nid + 1,
      }))
      logOp('add', { id, t: item.t })
      Tool.sound.pop(); Tool.haptic(10)
    }, { deptList, empList, allTagList })
  }

  /* 快速新增：动态页输入条回车即添加，不弹面板。
     解析字段映射与 MCP addItemTodo 一致：status 0/1、done false、插到最前。
     执行/提交员工额外取登录绑定员工，MCP 无登录身份故不设。 */
  const quickAdd = (text: string) => {
    const parsed = parseInput(text)
    if (!parsed.t) { Kit.toast('只识别到标记，没写要做什么'); return }
    const id = live.current.nid
    patch(s => ({
      ...s,
      items: [{ id: s.nid, t: parsed.t, due: parsed.due, quad: parsed.q,
                status: parsed.st, done: false, at: 0, tagList: parsed.tagList,
                createdAt: Date.now(),
                execEmpId: boundEmpId || undefined, subEmpId: boundEmpId || undefined } as Item, ...s.items],
      nid: s.nid + 1,
    }))
    logOp('quick-add', { id, t: parsed.t })
    Tool.sound.pop(); Tool.haptic(10)
    Kit.toast('已添加')
  }

  /* 动态页内嵌补记：不弹面板，直接以已完成入库，完成时间取补记条所选时刻。
     到期日留空（徽标显示「未排期」），需要提前/逾期口径时再进详情补日期。 */
  const quickAddDone = (draft: DoneDraft): boolean => {
    const parsed = parseDoneTitle(draft.t)
    if (!parsed.t) { Kit.toast('只识别到标记，没写要做什么'); return false }
    const id = live.current.nid
    patch(s => ({
      ...s,
      items: [{ id: s.nid, t: parsed.t, due: 0, quad: parsed.q,
                status: 2, done: true, at: draft.at, tagList: parsed.tagList,
                createdAt: Date.now(),
                execEmpId: draft.execEmpId, subEmpId: boundEmpId || undefined } as Item, ...s.items],
      nid: s.nid + 1,
    }))
    logOp('quick-add', { id, t: parsed.t }, { status: 2, at: draft.at })
    Tool.sound.pop(); Tool.haptic(10)
    Kit.toast('已补记完成')
    return true
  }

  /* 动态页/任务面板快速回复：留言追加到任务 replyList，随整包防抖同步；
     未绑定员工不留言。返回留言对象，面板用它就地渲染。 */
  const reply = (item: Item, text: string) => {
    const t = text.trim()
    if (!t || !boundEmpId) return undefined
    const msg = { id: Date.now(), empId: boundEmpId, text: t.slice(0, 500), at: Date.now() }
    patch(s => ({
      ...s,
      items: s.items.map(x => x.id === item.id ? { ...x, replyList: [...(x.replyList || []), msg] } : x),
    }))
    logOp('reply', item, { empId: boundEmpId, text: msg.text })
    Tool.sound.pop()
    return msg
  }

  const setStatus = (id: number, sv: number) => {
    const cur = live.current.items.find(x => x.id === id)
    if (cur && statusOf(cur) !== sv) logOp('status', cur, { status: sv })
    patch(s => ({
      ...s,
      items: s.items.map(x => x.id === id
        ? { ...x, status: sv as 0 | 1 | 2, done: sv === 2, at: sv === 2 ? (x.at || Date.now()) : 0 } : x),
    }))
  }
  const toggle = (i: Item) => setStatus(i.id, statusOf(i) === 2 ? 0 : 2)

  /* 改期与移象限在规划/日历/象限三处复用：日志 detail 记 from→to，展示端直接渲染。 */
  const reschedule = (id: number, ts: number) => {
    const cur = live.current.items.find(x => x.id === id)
    patch(s => ({
      ...s, items: s.items.map(x => x.id === id ? { ...x, due: ts } : x),
    }))
    if (cur && midnight(cur.due || 0) !== midnight(ts)) {
      logOp('due', cur, { from: cur.due ? fmtDate(cur.due) : '', to: fmtDate(ts) })
    }
  }
  const moveQuad = (id: number, q: number) => {
    const cur = live.current.items.find(x => x.id === id)
    patch(s => ({
      ...s, items: s.items.map(x => x.id === id ? { ...x, quad: q as 1 | 2 | 3 | 4 } : x),
    }))
    if (cur && (cur.quad || 4) !== q) logOp('quad', cur, { from: cur.quad || 4, to: q })
  }
  const renameQuad = (q: number, name: string) => patch(s => ({
    ...s, titles: { quad: { ...(s.titles?.quad || {}), [q]: name }, col: { ...(s.titles?.col || {}) } },
  }))
  const renameCol = (col: number, name: string) => patch(s => ({
    ...s, titles: { quad: { ...(s.titles?.quad || {}) }, col: { ...(s.titles?.col || {}), [col]: name } },
  }))
  /* 删除任务：编辑面板与动态详情框共用同一入口，保证日志一致。 */
  const del = (dead: Item) => {
    patch(s => ({ ...s, items: s.items.filter(x => x.id !== dead.id) }))
    logOp('delete', dead)
  }
  const edit = (i: Item) => editItem(i, {
    onSave: (next: Item) => {
      const prev = live.current.items.find(x => x.id === next.id)
      /* 留言以库中最新为准：面板打开期间的回复不能被表单旧快照盖掉。 */
      const merged = prev ? { ...next, replyList: prev.replyList } : next
      /* 旧任务换执行人也要触发对方的「新指派」提醒，不能只认新建时间。 */
      const reassigned = !!prev && !!merged.execEmpId && prev.execEmpId !== merged.execEmpId
      const stamped = reassigned ? { ...merged, assignAt: Date.now() } : merged
      patch(s => ({ ...s, items: s.items.map(x => x.id === stamped.id ? stamped : x) }))
      if (prev) {
        const fieldList = ['t', 'due', 'quad', 'tagList', 'note', 'attachmentList', 'pomo',
                           'deptId', 'empId', 'execEmpId', 'subEmpId']
          .filter(f => JSON.stringify(prev[f as keyof Item]) !== JSON.stringify(stamped[f as keyof Item]))
        if (fieldList.length) logOp('edit', stamped, { fieldList })
      }
    },
    onDelete: del,
    onReply: reply,
    deptList,
    empList,
    allTagList,
  })

  /* ── 番茄钟 ────────────────────────────────────────────────────────────
     会话存进整状态：改 pomoRun 走同一个 patch，防抖推送天然覆盖。
     开始专注把任务置为「进行中」；自然归零由悬浮坞回调 onPhaseEnd 结算。 */
  const startPomo = (i: Item) => {
    patch(s => ({
      ...s,
      pomoRun: makeFocusRun(i.id),
      items: s.items.map(x => x.id === i.id && statusOf(x) !== 2
        ? { ...x, status: 1, done: false } : x),
    }))
    Tool.sound.pop(); Tool.haptic(10)
  }
  const togglePausePomo = () => patch(s => {
    const r = s.pomoRun
    if (!r) return s
    return r.paused
      ? { ...s, pomoRun: { ...r, paused: false, endAt: Date.now() + r.leftMs } }
      : { ...s, pomoRun: { ...r, paused: true, leftMs: Math.max(0, r.endAt - Date.now()) } }
  })
  /* 提前完成：计 1 个番茄并结束会话，任务状态由用户另行勾选。 */
  const finishPomoEarly = () => {
    const r = live.current.pomoRun
    if (!r || r.kind !== 'focus') return
    const cur = live.current.items.find(x => x.id === r.itemId)
    patch(s => {
      const run = s.pomoRun
      if (!run || run.kind !== 'focus') return s
      return {
        ...s,
        pomoRun: undefined,
        items: s.items.map(x => x.id === run.itemId ? { ...x, pomo: (x.pomo || 0) + 1 } : x),
      }
    })
    if (cur) logOp('pomo', cur, { pomo: (cur.pomo || 0) + 1 })
  }
  const dropPomo = () => patch(s => ({ ...s, pomoRun: undefined }))
  const nextPomo = () => patch(s => ({
    ...s, pomoRun: s.pomoRun ? nextFocusRun(s.pomoRun) : s.pomoRun,
  }))
  const onPhaseEnd = () => {
    const r = live.current.pomoRun
    if (!r) return
    if (r.kind === 'focus') {
      const cur = live.current.items.find(x => x.id === r.itemId)
      patch(s => ({
        ...s,
        pomoRun: makeBreakRun(r),
        items: s.items.map(x => x.id === r.itemId ? { ...x, pomo: (x.pomo || 0) + 1 } : x),
      }))
      if (cur) logOp('pomo', cur, { pomo: (cur.pomo || 0) + 1 })
      Tool.sound.win(); Tool.haptic(30)
      Kit.toast('专注完成，休息 ' + getBreakMin(r.cycle + 1) + ' 分钟')
    } else {
      patch(s => ({ ...s, pomoRun: { ...r, paused: true, leftMs: 0 } }))
      Tool.sound.ding(); Tool.haptic(30)
      Kit.toast('休息结束')
    }
  }
  const pomoItem = st.pomoRun ? st.items.find(i => i.id === st.pomoRun!.itemId) : undefined
  /* 会话挂着的任务被删（可能来自 MCP 或别的标签页）：会话一并清掉。 */
  useEffect(() => {
    if (st.pomoRun && !pomoItem) patch(s => ({ ...s, pomoRun: undefined }))
  }, [st.pomoRun, pomoItem])

  /* 计时面板嵌在会话所属的任务卡里；任务不在当前视图时悬浮坞兜底。 */
  const [inlineOn, setInlineOn] = useState(false)
  const inlineRef = useRef(false)
  const reportInline = useCallback((v: boolean) => {
    if (inlineRef.current === v) return
    inlineRef.current = v
    setInlineOn(v)
  }, [])
  const pomoCtl: PomoCtl = { run: st.pomoRun, pause: togglePausePomo, finish: finishPomoEarly,
                             drop: dropPomo, next: nextPomo, end: onPhaseEnd }

  return (
    <div className={'app v-' + view}>
      <Sidebar items={st.items} view={view} tag={tag} feedNews={feedNews}
               onNav={setView} onTag={setTag} themeHost={themeHost} />

      <div className="main">
        <div className="topbar">
          <div>
            <div className="title">{TITLES[view]}</div>
            <div className="sub">{st.items.filter(i => statusOf(i) !== 2).length + ' OPEN'}</div>
          </div>
          <span className="spacer" />
          <button className="btn primary newbtn" onClick={() => openNew()}>
            {PLUS} 新建任务
          </button>
          <span className="acts" ref={acts} />
        </div>

        <div className="content">
          {view === 'today' && (
            <Planner items={todayItems} empMap={empMap} deptMap={deptMap}
                   onToggle={toggle} onEdit={edit}
                   onPomo={startPomo} pomoId={pomoItem?.id || 0}
                   pomo={pomoCtl} onInlineMount={reportInline}
                   onAdd={(due) => openNew({ due })}
                   onReschedule={reschedule}
                   onReorder={(fromId, toId) => patch(s => {
                     const from = s.items.findIndex(x => x.id === fromId)
                     const [moved] = s.items.splice(from, 1)
                     const to = s.items.findIndex(x => x.id === toId)
                     s.items.splice(to < 0 ? s.items.length : to, 0, moved)
                     return s
                   })} />
          )}

          {view === 'board' && (
            <Board items={scoped} titles={st.titles} empMap={empMap} deptMap={deptMap}
                   onToggle={toggle} onEdit={edit}
                   onPomo={startPomo} pomoId={pomoItem?.id || 0}
                   pomo={pomoCtl} onInlineMount={reportInline}
                   onMove={(id, q) => moveQuad(id, q)}
                   onRename={renameQuad}
                   onAdd={(q) => openNew({ quad: q })} />
          )}

          {view === 'list' && (
            <div className="modebar">
              <div className="seg" ref={modeEl}>
                <button data-v="flow" className="on">流程视图</button>
                <button data-v="all">全部清单</button>
              </div>
              <ListSearch value={titleQuery} onChange={setTitleQuery} />
            </div>
          )}

          {view === 'list' && listMode === 'flow' && (
            <Kanban items={matched} titles={st.titles} empMap={empMap} deptMap={deptMap}
                   emptyHint={titleQuery.trim() ? '没有匹配的任务' : undefined}
                   onStatus={setStatus} onEdit={edit}
                   onPomo={startPomo} pomoId={pomoItem?.id || 0}
                   pomo={pomoCtl} onInlineMount={reportInline}
                   onRename={renameCol}
                   onAdd={(sv) => openNew({ status: sv })}
                    onReorder={(fromId, toId) => patch(s => {
                      const from = s.items.findIndex(x => x.id === fromId)
                      const [moved] = s.items.splice(from, 1)
                      const to = s.items.findIndex(x => x.id === toId)
                      s.items.splice(to < 0 ? s.items.length : to, 0, moved)
                      return s
                    })} />
          )}

          {view === 'list' && listMode === 'all' && (
            <>
              <div className="filters">
                <div className="seg" ref={filterEl}>
                  <button data-v="all" className="on">全部</button>
                  <button data-v="open">未完成</button>
                  <button data-v="doing">进行中</button>
                  <button data-v="done">已完成</button>
                </div>
                <button className="chip" onClick={() => {
                  const keys = Object.keys(SORTS) as State['sort'][]
                  patch(s => ({ ...s, sort: keys[(keys.indexOf(s.sort) + 1) % keys.length] }))
                  Tool.sound.tick()
                }}>{'排序 · ' + SORTS[st.sort]}</button>
                {daySel ? (
                  <button className="chip" onClick={() => setDaySel(0)}>
                    {'只看 ' + fmtDate(daySel) + ' ✕'}
                  </button>
                ) : null}
              </div>
              <div className="listwrap">
                <List items={shown} filter={filter} sort={st.sort} empMap={empMap} deptMap={deptMap}
                      emptyHint={titleQuery.trim() ? `没有找到标题包含「${titleQuery.trim()}」的任务。` : undefined}
                      onToggle={toggle} onEdit={edit}
                      onPomo={startPomo} pomoId={pomoItem?.id || 0}
                      pomo={pomoCtl} onInlineMount={reportInline}
                      onReorder={(fromId, toId) => patch(s => {
                        const from = s.items.findIndex(x => x.id === fromId)
                        const [moved] = s.items.splice(from, 1)
                        const to = s.items.findIndex(x => x.id === toId)
                        s.items.splice(to < 0 ? s.items.length : to, 0, moved)
                        return s
                      })} />
              </div>
            </>
          )}

          {view === 'cal' && <BigCalendar items={scoped} empMap={empMap} deptMap={deptMap}
                    onEdit={edit}
                    onReschedule={reschedule}
                    onReorder={(fromId, toId) => patch(s => {
                      const from = s.items.findIndex(x => x.id === fromId)
                      const [moved] = s.items.splice(from, 1)
                      const to = s.items.findIndex(x => x.id === toId)
                      s.items.splice(to < 0 ? s.items.length : to, 0, moved)
                      return s
                    })} />}

          {view === 'prog' && <Progress items={scoped}
                    onClear={() => {
                      const n = st.items.filter(i => i.done).length
                      patch(s => ({ ...s, items: s.items.filter(i => !i.done) }))
                      Kit.toast('清掉了 ' + n + ' 条')
                    }}
                    onExportCSV={() => {
                      Kit.download('待办.csv', Kit.toCSV([['内容', '关键字', '部门', '执行员工', '提交员工', '日期', '状态'],
                        ...st.items.map(i => [i.t, i.tagList.join(' '),
                          i.deptId ? deptMap.get(i.deptId) || '' : '',
                          assigneeIdOf(i) ? empMap.get(assigneeIdOf(i)!) || '' : '',
                          i.subEmpId ? empMap.get(i.subEmpId) || '' : '',
                          i.due ? fmtDate(i.due) : '', i.done ? '已完成' : '未完成'])]))
                      Kit.toast('已导出 CSV')
                    }}
                    onExportPoster={() => {
                      const todays = st.items.filter(i => i.due && midnight(i.due) <= TODAY)
                      const doneN = todays.filter(i => i.done).length
                      Tool.poster({
                        brand: 'AI日程大管家',
                        title: fmtDate(Date.now()),
                        subtitle: '今天要做的事',
                        hero: {
                          value: todays.length ? String(Math.round(doneN / todays.length * 100)) : '0',
                          unit: '%', caption: doneN + ' / ' + todays.length + ' 已完成',
                        },
                        rows: st.items.filter(i => statusOf(i) !== 2).slice(0, 7)
                          .map(i => [i.t.length > 16 ? i.t.slice(0, 16) + '…' : i.t, dueText(i) || '—']),
                        note: st.items.filter(i => statusOf(i) !== 2 && i.due && midnight(i.due) < TODAY).length
                          ? '有逾期事项，先清掉它们。' : '',
                        footer: 'AI日程大管家',
                      })
                    }} />}

          {view === 'feed' && <Feed items={scoped} deptList={deptList} empList={empList} empMap={empMap}
                    meEmpId={boundEmpId} readAt={feedReadAt} newsCount={newsSub} atNewsCount={newsAt}
                    onEdit={edit} onAdd={quickAdd} onAddDone={quickAddDone} onReply={reply} onToggle={toggle} onDelete={del} />}

          {view === 'log' && <LogView />}

          {view === 'team' && <Team items={st.items} deptList={deptList} empList={empList} onPatch={patch} onBind={bindEmpTo} />}
        </div>

      </div>

      <PomoDock ctl={pomoCtl} hidden={inlineOn} title={pomoItem?.t || ''} />
    </div>
  )
}
