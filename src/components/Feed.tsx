import { useMemo, useRef, useState } from 'react'
import { DAY, TODAY, dueText, fmtDate, fmtDayCn, fmtTime, midnight, statusOf, tagListOf } from '../lib/todo.js'
import { gcolor } from './Sidebar'
import type { Dept, Emp, Item, Reply } from '../lib/types'

const CHECK = <svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5" /></svg>
const TOMATO = (
  <svg viewBox="0 0 24 24">
    <circle cx="12" cy="13.5" r="7.5" />
    <path d="M12 6.5c0-1.6 1-2.6 2.4-3.1M12 6.5c-.4-1.4-1.8-2-3.2-2.1M12 6.5v1.8" />
  </svg>
)
const PLUS = <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
const CHAT = <svg viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L4 20.5l1.2-4.2A8.5 8.5 0 1 1 21 11.5z" /></svg>

/* 一条完成动态：谁、哪件、完成当天、完成质量（相对到期日提前/逾期几天）。 */
interface Ev {
  item: Item
  who: string
  empId: number
  day: number
  diff: number
}

/* 筛选条件：全部 / 某部门 / 某员工。 */
type Filter = { kind: 'all' } | { kind: 'dept'; id: number } | { kind: 'emp'; id: number }

/* 头像：姓名首字 + 按名散列的稳定底色，与关键字色同一套色板。 */
function Ava({ name, size = 26 }: { name: string; size?: number }) {
  return (
    <span className="fdava" style={{ width: size, height: size, background: gcolor(name), fontSize: size * .44 }}>
      {name.slice(0, 1)}
    </span>
  )
}

/* 完成质量徽标：提前绿 / 当天 accent / 逾期红 / 未排期灰。 */
function badgeOfDiff(diff: number) {
  if (Number.isNaN(diff)) return <span className="fdb none">未排期</span>
  if (diff < 0) return <span className="fdb early">{'提前 ' + -diff + ' 天'}</span>
  if (diff > 0) return <span className="fdb late">{'逾期 ' + diff + ' 天'}</span>
  return <span className="fdb ontime">当天完成</span>
}

/* 状态徽标三态：待完成灰 / 进行中 amber / 已完成绿，动态里最醒目的状态信息。 */
function stBadge(s: number) {
  if (s === 2) return <span className="fdst done">已完成</span>
  if (s === 1) return <span className="fdst doing">进行中</span>
  return <span className="fdst todo">待完成</span>
}

/* 备注富文本 → 纯文本预览：剥掉标签与贴图 base64，详情仍以编辑面板为准。 */
function noteTextOf(note: string | undefined) {
  if (!note) return ''
  return note.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

/* 留言时刻：当天只给 HH:mm，跨天带 mm-dd。 */
const fmtAt = (ts: number) =>
  midnight(ts) === TODAY ? fmtTime(ts) : fmtDate(ts).slice(5) + ' ' + fmtTime(ts)

/* 展开详情：备注预览 + 留言线程 + 快速回复。文本一律走 React 文本节点，天然转义。 */
function Detail({ item, empMap, meEmpId, onReply, onEdit }: {
  item: Item
  empMap: Map<number, string>
  meEmpId: number
  onReply: (item: Item, text: string) => void
  onEdit: (i: Item) => void
}) {
  const [text, setText] = useState('')
  const noteText = noteTextOf(item.note)
  const replyList = item.replyList || []
  const send = () => {
    const t = text.trim()
    if (!t) return
    onReply(item, t)
    setText('')
  }
  return (
    <div className="fddetail" onClick={e => e.stopPropagation()}>
      {noteText ? <div className="fdnote">{'备注：' + noteText}</div> : null}
      {replyList.length > 0 && (
        <div className="fdthread">
          {replyList.map((r: Reply) => {
            const who = empMap.get(r.empId) || '成员'
            return (
              <div className="fdmsg" key={r.id}>
                <Ava name={who} size={18} />
                <span className="who">{who}</span>
                <span className="tx">{r.text}</span>
                <span className="tm">{fmtAt(r.at)}</span>
              </div>
            )
          })}
        </div>
      )}
      {meEmpId > 0 ? (
        <form className="fdreply" onSubmit={e => { e.preventDefault(); send() }}>
          <input value={text} placeholder="快速回复…" enterKeyHint="send" autoComplete="off"
                 onChange={e => setText(e.target.value)} />
          <button className="chip" type="submit">发送</button>
        </form>
      ) : null}
      <button className="fdedit" onClick={() => onEdit(item)}>打开任务详情 →</button>
    </div>
  )
}

/* 状态分组小计：待完成 / 进行中 / 已完成。 */
function cntStatus(list: Item[]) {
  let open = 0, doing = 0, done = 0
  for (const i of list) {
    const s = statusOf(i)
    if (s === 2) done++; else if (s === 1) doing++; else open++
  }
  return { open, doing, done }
}

/* 跟进卡：「我提交的」与「@我的」共用。lead = 卡片主体人（受托人或提交人）。
   fresh = 有别人新留言：amber 高亮，提示「@到我」的未读互动。 */
function FollowCard({ item, lead, doneText, fresh, meEmpId, readAt, empMap, onEdit, onReply }: {
  item: Item
  lead: string
  doneText: string
  fresh: boolean
  meEmpId: number
  readAt: number
  empMap: Map<number, string>
  onEdit: (i: Item) => void
  onReply: (item: Item, text: string) => void
}) {
  const s = statusOf(item)
  const isNew = s === 2 && (item.at || 0) > readAt
  const diff = item.due ? (midnight(item.at || 0) - midnight(item.due)) / DAY : NaN
  const lateOpen = s !== 2 && !!item.due && midnight(item.due) < TODAY
  return (
    <div className={'fdcard' + (isNew ? ' new' : '') + (fresh ? ' fresh' : '')}>
      <div className="fdcard-h">
        {stBadge(s)}
        <span className="fdt" onClick={() => onEdit(item)}>{item.t}</span>
        {isNew && <span className="fdnew">新完成</span>}
        {fresh && <span className="fdnew msg">新留言</span>}
      </div>
      <div className="meta">
        <span className="fdwho"><Ava name={lead} size={18} />{lead}</span>
        {s === 2 ? (
          <>
            <span className="fdsub">{doneText}</span>
            {badgeOfDiff(diff)}
          </>
        ) : (
          <span className={'fdb ' + (lateOpen ? 'late' : 'none')}>{dueText(item) || '没排期'}</span>
        )}
        {item.pomo ? <span className="fdpomo">{TOMATO}{item.pomo + ' 个番茄'}</span> : null}
      </div>
      <Detail item={item} empMap={empMap} meEmpId={meEmpId} onReply={onReply} onEdit={onEdit} />
    </div>
  )
}

/* 动态页：全部 = 部门/个人的完成时间线；@我的 = 执行或归属是我的任务；
   我提交的 = 我交出去的任务。完成流只认带完成时刻的已完成项，新的在最上面。 */
export default function Feed({ items, deptList, empList, empMap, deptMap, meEmpId, readAt, newsCount, atNewsCount, onEdit, onAdd, onReply, onToggle }: {
  items: Item[]
  deptList: Dept[]
  empList: Emp[]
  empMap: Map<number, string>
  deptMap: Map<number, string>
  /** 当前登录绑定的员工 id，0 = 未绑定：@我的 / 我提交的与快速回复都不可用。 */
  meEmpId: number
  /** 已读水位：完成时刻或留言时刻晚于它的算「新」。 */
  readAt: number
  /** 我提交的任务新完成件数：「我提交的」标签与侧边栏角标共用。 */
  newsCount: number
  /** @我的新留言任务数：「@我的」标签页角标。 */
  atNewsCount: number
  onEdit: (i: Item) => void
  onAdd: (text: string) => void
  onReply: (item: Item, text: string) => void
  /** 右栏已完成清单的勾选框：取消完成回到待完成。 */
  onToggle: (i: Item) => void
}) {
  /* 顶部标签：全部动态 / 我提交的。@我的常驻信息流右侧的中栏。 */
  const [tab, setTab] = useState<'all' | 'mine'>('all')
  /* 筛选条件：全部 / 某个部门 / 某个员工，同一时刻只生效一个。 */
  const [filter, setFilter] = useState<Filter>({ kind: 'all' })
  /* 全部流里展开详情的任务 id：点击行展开备注与留言，再点收起。 */
  const [openId, setOpenId] = useState(0)

  /* 页内快速录入：提交走原生 form，IME 组字中的回车被浏览器吞掉，不会误提交。 */
  const [text, setText] = useState('')
  const inputEl = useRef<HTMLInputElement>(null)
  const submit = () => {
    const t = text.trim()
    if (!t) return
    onAdd(t)
    setText('')
    inputEl.current?.focus()
  }

  const evList = useMemo<Ev[]>(() => {
    const list = items.filter(i => statusOf(i) === 2 && i.at).map(i => {
      const who = i.empId ? empMap.get(i.empId) || '未指派'
        : i.deptId ? deptMap.get(i.deptId) || '未指派' : '未指派'
      return { item: i, who, empId: i.empId || 0,
        day: midnight(i.at!), diff: i.due ? (midnight(i.at!) - midnight(i.due)) / DAY : NaN }
    })
    list.sort((a, b) => b.item.at! - a.item.at!)
    return list
  }, [items, empMap, deptMap])

  /* 员工 id → 部门 id：部门筛选要把执行员工属于该部门的任务也算进去。 */
  const empDeptMap = useMemo(() => new Map(empList.map(e => [e.id, e.deptId] as [number, number])), [empList])

  /* 命中规则：部门筛选用任务的直派部门或其执行员工所属部门；员工筛选用任务执行人。 */
  const shown = useMemo(() => {
    if (filter.kind === 'dept') return evList.filter(e => e.item.deptId === filter.id || empDeptMap.get(e.empId) === filter.id)
    if (filter.kind === 'emp') return evList.filter(e => e.empId === filter.id)
    return evList
  }, [evList, filter, empDeptMap])

  /* 按完成当天分组；evList 已按时刻倒序，Map 插入序即组序。 */
  const dayGroupList = useMemo(() => {
    const m = new Map<number, Ev[]>()
    for (const e of shown) {
      const arr = m.get(e.day) || []
      arr.push(e)
      m.set(e.day, arr)
    }
    return [...m.entries()]
  }, [shown])

  /* 近 7 天完成榜：按人聚合，条长按最高值拉满。 */
  const rankList = useMemo(() => {
    const since = TODAY - 6 * DAY
    const m = new Map<string, number>()
    for (const e of evList) {
      if (e.day < since) continue
      m.set(e.who, (m.get(e.who) || 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [evList])
  const rankMax = Math.max(1, ...rankList.map(r => r[1]))

  /* 本周概览：近 7 天件数、日均、最长连续（往前看 10 周）。 */
  const stat = useMemo(() => {
    const cnt = new Map<number, number>()
    for (const e of evList) cnt.set(e.day, (cnt.get(e.day) || 0) + 1)
    let weekN = 0
    for (let k = 0; k < 7; k++) weekN += cnt.get(TODAY - k * DAY) || 0
    let run = 0, bestN = 0
    for (let k = 70; k >= 0; k--) {
      if (cnt.has(TODAY - k * DAY)) { run++; if (run > bestN) bestN = run } else run = 0
    }
    return { weekN, avg: (weekN / 7).toFixed(1), bestN }
  }, [evList])

  /* 我提交的：未完成按到期日升序（逾期自然靠前），已完成按完成时刻倒序。 */
  const mineList = useMemo(() => {
    if (!meEmpId) return []
    return items.filter(i => i.subEmpId === meEmpId).sort((a, b) => {
      const da = statusOf(a) === 2, db = statusOf(b) === 2
      if (da !== db) return da ? 1 : -1
      if (!da) return (a.due || 9e15) - (b.due || 9e15)
      return (b.at || 0) - (a.at || 0)
    })
  }, [items, meEmpId])

  /* @我的：执行员工或归属员工是我。别人的留言是我的未读互动。 */
  const atList = useMemo(() => {
    if (!meEmpId) return []
    return items.filter(i => i.execEmpId === meEmpId || i.empId === meEmpId).sort((a, b) => {
      const da = statusOf(a) === 2, db = statusOf(b) === 2
      if (da !== db) return da ? 1 : -1
      if (!da) return (a.due || 9e15) - (b.due || 9e15)
      return (b.at || 0) - (a.at || 0)
    })
  }, [items, meEmpId])

  /* 标签头分组小计：一行说清待跟进与已完结的盘子。 */
  const mineCnt = useMemo(() => cntStatus(mineList), [mineList])
  const atCnt = useMemo(() => cntStatus(atList), [atList])

  /* 别人新留言：留言晚于已读水位且不是我自己留的。 */
  const freshReply = (i: Item) =>
    (i.replyList || []).some(r => r.at > readAt && r.empId !== meEmpId)

  const dayLabel = (d: number) =>
    d === TODAY ? '今天' : d === TODAY - DAY ? '昨天' : fmtDayCn(d)

  /* 录入条常驻在动态流上方，空清单时也能直接添加。 */
  return (
    <div className="feed2">
      <div className="feed-cols">
        <form className="composer feed-add" onSubmit={e => { e.preventDefault(); submit() }}>
          <input ref={inputEl} type="text" value={text}
                 placeholder="回车快速添加：明天 交周报 重要 #工作"
                 enterKeyHint="done" autoComplete="off"
                 onChange={e => setText(e.target.value)} />
          <button className="addbtn" type="submit" aria-label="添加">{PLUS}</button>
        </form>

        <div className="chiprow feed-filter">
          <button className={'chip' + (tab === 'all' ? ' on' : '')}
                  onClick={() => { setTab('all'); setOpenId(0) }}>全部动态</button>
          <button className={'chip' + (tab === 'mine' ? ' on' : '')} onClick={() => setTab('mine')}>
            我提交的
            {newsCount > 0 && <span className="fdnew">{newsCount}</span>}
          </button>
        </div>

        <div className="feed-flow">
        {tab === 'all' && <>
        {!evList.length && (
          <div className="empty">
            {CHECK}
            <div>还没有完成记录。<br />去「清单」勾掉一件事，这里就会出现第一条动态。</div>
          </div>
        )}

        {!!evList.length && <>
        <div className="chiprow feed-filter">
          <button className={'chip' + (filter.kind === 'all' ? ' on' : '')} onClick={() => setFilter({ kind: 'all' })}>全部</button>
          {deptList.map(d => (
            <button key={'d' + d.id} className={'chip' + (filter.kind === 'dept' && filter.id === d.id ? ' on' : '')}
                    onClick={() => setFilter(filter.kind === 'dept' && filter.id === d.id ? { kind: 'all' } : { kind: 'dept', id: d.id })}>{d.n}</button>
          ))}
          {deptList.length > 0 && empList.length > 0 && <span className="chipsep" />}
          {empList.map(e => (
            <button key={'e' + e.id} className={'chip' + (filter.kind === 'emp' && filter.id === e.id ? ' on' : '')}
                    onClick={() => setFilter(filter.kind === 'emp' && filter.id === e.id ? { kind: 'all' } : { kind: 'emp', id: e.id })}>{e.n}</button>
          ))}
        </div>

        {!shown.length && <div className="feed-none">
          {filter.kind === 'dept' ? '这个部门还没有完成记录。' : filter.kind === 'emp' ? '这个人还没有完成记录。' : '还没有完成记录。'}
        </div>}

        {dayGroupList.map(([d, list]) => (
          <div key={d}>
            <div className="grouphead feed-dayhead">
              <span>{dayLabel(d)}</span>
              <span className="n">{list.length + ' 件'}</span>
            </div>
            <div className="fdlist">
              {list.map(e => {
                const chatN = (e.item.replyList?.length || 0) + (noteTextOf(e.item.note) ? 1 : 0)
                const sub = e.item.subEmpId ? empMap.get(e.item.subEmpId) || '' : ''
                const open = openId === e.item.id
                return (
                  <div className="fdrow" key={e.item.id} onClick={() => setOpenId(open ? 0 : e.item.id)}>
                    <Ava name={e.who} />
                    <div className="fdbody">
                      <div className="fdline">
                        <b>{e.who}</b>
                        <span className="fdact">完成了</span>
                        <span className="fdt">{e.item.t}</span>
                        {chatN > 0 && <span className="fdcmt">{CHAT}{chatN}</span>}
                        <span className="fdtime">{fmtTime(e.item.at!)}</span>
                      </div>
                      <div className="meta">
                        {badgeOfDiff(e.diff)}
                        {stBadge(2)}
                        {sub && sub !== e.who ? <span className="fdsub">{'由 ' + sub + ' 提交'}</span> : null}
                        {tagListOf(e.item).map((kw: string) => <span className="tag" key={kw}>{kw}</span>)}
                        {e.item.pomo ? (
                          <span className="fdpomo">{TOMATO}{e.item.pomo + ' 个番茄'}</span>
                        ) : null}
                      </div>
                      {open && <Detail item={e.item} empMap={empMap} meEmpId={meEmpId} onReply={onReply} onEdit={onEdit} />}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
        </>}
        </>}

        {tab === 'mine' && <>
        {!meEmpId && <div className="feed-none">
          登录并绑定员工后，这里会展示你提交的任务动态。<br />去「人员」页完成绑定。
        </div>}

        {!!meEmpId && !mineList.length && <div className="feed-none">
          你还没有提交过任务。新建任务时把「提交员工」设为自己即可跟踪。
        </div>}

        {!!meEmpId && !!mineList.length && <>
        <div className="feed-none minestat">
          {'待完成 ' + mineCnt.open + ' · 进行中 ' + mineCnt.doing + ' · 已完成 ' + mineCnt.done}
        </div>
        {mineList.map(i => {
          /* 卡片主体人 = 受托人：这件事谁在办。 */
          const lead = i.execEmpId ? empMap.get(i.execEmpId) || '未指派' : '未指派'
          return (
            <FollowCard key={i.id} item={i} lead={lead}
                        doneText={lead + ' 于 ' + fmtAt(i.at || 0) + ' 完成'}
                        fresh={freshReply(i)} meEmpId={meEmpId} readAt={readAt}
                        empMap={empMap} onEdit={onEdit} onReply={onReply} />
          )
        })}
        </>}
        </>}
        </div>

      {/* @我的：信息流与统计栏之间的中栏。任务简要保持可见，不藏在标签页里。 */}
      <div className="feed-at">
        <div className="grouphead">
          <span>@我的</span>
          <span className="n">{atList.length + ' 件' + (atNewsCount > 0 ? ' · ' + atNewsCount + ' 新留言' : '')}</span>
        </div>
        {!meEmpId && <div className="feed-none">
          登录并绑定员工后，这里会展示指派给你的任务。
        </div>}

        {!!meEmpId && !atList.length && <div className="feed-none">
          还没有与你相关的任务。别人把执行员工或归属员工设为你时会出现在这里。
        </div>}

        {!!meEmpId && !!atList.length && <>
        <div className="feed-none minestat">
          {'待完成 ' + atCnt.open + ' · 进行中 ' + atCnt.doing + ' · 已完成 ' + atCnt.done}
        </div>
        {atList.map(i => {
          /* 卡片主体人 = 提交人：谁把这件事交给我；自己提交给自己的显示「我」。 */
          const lead = !i.subEmpId ? '未指派' : i.subEmpId === meEmpId ? '我' : empMap.get(i.subEmpId) || '成员'
          const doneBy = i.execEmpId ? empMap.get(i.execEmpId) || '成员' : '我'
          return (
            <FollowCard key={i.id} item={i} lead={lead}
                        doneText={doneBy + ' 于 ' + fmtAt(i.at || 0) + ' 完成'}
                        fresh={freshReply(i)} meEmpId={meEmpId} readAt={readAt}
                        empMap={empMap} onEdit={onEdit} onReply={onReply} />
          )
        })}
        </>}

        {/* 已完成清单跟着 @我的 住中栏：中栏宽、右栏只留统计。
            勾选框取消完成，回到待完成。 */}
        <div className="grouphead"><span>已完成</span><span className="n">{evList.length + ' 件'}</span></div>
        {!evList.length && <div className="feed-none">还没有已完成的任务。</div>}
        {!!evList.length && (
        <div className="fddone">
          {evList.map(e => (
            <div className="fddonerow" key={e.item.id}>
              <button className="box" type="button" aria-label="取消完成"
                      onClick={() => onToggle(e.item)}>{CHECK}</button>
              <div className="body" onClick={() => onEdit(e.item)}>
                <div className="txt">{e.item.t}</div>
                <div className="meta">
                  <span className="fdwho"><Ava name={e.who} size={16} />{e.who}</span>
                  <span>{fmtAt(e.item.at!)}</span>
                  {badgeOfDiff(e.diff)}
                </div>
              </div>
            </div>
          ))}
        </div>
        )}
      </div>

      {/* 正文右栏：只留统计卡，不随左侧标签页切换。 */}
      <aside className="feed-side">
        <div className="grouphead"><span>这一周</span></div>
        <div className="wkstat">
          <div><b>{stat.weekN}</b><i>本周完成</i></div>
          <div><b>{stat.avg}</b><i>日均</i></div>
          <div><b>{stat.bestN}</b><i>最长连续</i></div>
        </div>

        <div className="grouphead"><span>近 7 天完成榜</span></div>
        {!rankList.length && <div className="feed-none">近 7 天还没有人完成事项。</div>}
        <div className="fdranks">
          {rankList.map(([name, n]) => (
            <div className="fdrank" key={name}>
              <Ava name={name} size={20} />
              <span className="fdnm">{name}</span>
              <span className="bar"><i style={{ width: (n / rankMax * 100) + '%' }} /></span>
              <span className="v">{n}</span>
            </div>
          ))}
        </div>
      </aside>
      </div>
    </div>
  )
}
