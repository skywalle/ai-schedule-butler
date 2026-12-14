import { useCallback, useEffect, useMemo, useState } from 'react'
import Kit from '../lib/kit.ts'
import { getListLog, type OpLog } from '../lib/api.ts'

const PAGE = 100

/* 动作 → 中文文案。筛选 chip 的「MCP」是伪动作，服务端按 mcp- 前缀匹配。 */
const ACTION_TEXT: Record<string, string> = {
  'add': '新建',
  'quick-add': '快速添加',
  'edit': '编辑',
  'delete': '删除',
  'status': '改状态',
  'due': '改期',
  'quad': '移动象限',
  'assign': '改指派',
  'pomo': '完成番茄',
  'reply': '回复',
  'mcp-add': '新建',
  'mcp-batch-add': '批量新建',
  'mcp-patch': '编辑',
  'mcp-status': '改状态',
  'mcp-assign': '改指派',
  'mcp-delete': '删除',
  'mcp-reply': '回复',
  'mcp-bind': '绑定员工',
}
const CHIP_LIST = [
  { k: '', n: '全部' },
  { k: 'add', n: '新建' },
  { k: 'quick-add', n: '快速添加' },
  { k: 'edit', n: '编辑' },
  { k: 'delete', n: '删除' },
  { k: 'status', n: '改状态' },
  { k: 'due', n: '改期' },
  { k: 'quad', n: '移动象限' },
  { k: 'pomo', n: '番茄' },
  { k: 'reply', n: '回复' },
  { k: 'mcp', n: 'MCP' },
]
const STATUS_TEXT = ['待完成', '进行中', '已完成']
const QUAD_TEXT: Record<number, string> = { 1: '重要且紧急', 2: '重要不紧急', 3: '紧急不重要', 4: '不重要不紧急' }

/* detail 渲染成一句人话：改状态给目标状态，改期/移象限给 from→to，编辑给字段清单。 */
function detailText(log: OpLog): string {
  const d = (log.detail || {}) as Record<string, unknown>
  switch (log.action) {
    case 'status':
    case 'mcp-status':
      return '状态 → ' + (STATUS_TEXT[d.status as number] ?? String(d.status))
    case 'due':
      return (d.from || d.to)
        ? String(d.from || '无日期') + ' → ' + String(d.to || '无日期') : ''
    case 'quad':
      return (QUAD_TEXT[d.from as number] || '?') + ' → ' + (QUAD_TEXT[d.to as number] || '?')
    case 'pomo':
      return d.pomo ? '累计 ' + d.pomo + ' 个番茄' : ''
    case 'reply':
    case 'mcp-reply':
      return d.text ? '“' + String(d.text).slice(0, 30) + '”' : ''
    case 'quick-add':
      return d.status === 2 ? '直接建为已完成' : ''
    case 'mcp-bind':
      return d.ssoUser ? '绑定 ' + String(d.ssoUser) : '解除绑定'
    case 'edit':
    case 'mcp-patch':
    case 'assign':
    case 'mcp-assign':
      return Array.isArray(d.fieldList) && d.fieldList.length
        ? '改了 ' + (d.fieldList as string[]).join('、') : ''
  }
  return ''
}

/* actor 展示：mcp 是 MCP 进程，空值是未开登录的网页操作。 */
function actorText(actor: string | null): string {
  return actor === 'mcp' ? 'MCP' : actor || '网页'
}

/* at 是上海 wall-clock 字符串（yyyy-LL-dd HH:mm:ss）：按日期串分组，不做时区换算。 */
function dayLabelOf(dayKey: string): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const strOf = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
  if (dayKey === strOf(new Date())) return '今天'
  if (dayKey === strOf(new Date(Date.now() - 86400000))) return '昨天'
  return dayKey
}

/* 操作日志：按天分组的时间线，倒序展示，顶部动作筛选 + 底部加载更多。 */
export default function LogView() {
  const [logList, setLogList] = useState<OpLog[]>([])
  const [action, setAction] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (act: string, offset: number) => {
    setLoading(true)
    try {
      const { logList: page } = await getListLog({ action: act || undefined, limit: PAGE, offset })
      setHasMore(page.length === PAGE)
      setLogList(prev => offset ? [...prev, ...page] : page)
    } catch (e) {
      Kit.toast(e instanceof Error ? e.message : '日志加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(action, 0) }, [action, load])

  /* 按天分组：服务端已按时间倒序，Map 插入序即组序。 */
  const dayGroupList = useMemo(() => {
    const m = new Map<string, OpLog[]>()
    for (const log of logList) {
      const dayKey = log.at.slice(0, 10)
      const arr = m.get(dayKey) || []
      arr.push(log)
      m.set(dayKey, arr)
    }
    return [...m.entries()]
  }, [logList])

  return (
    <div className="logwrap">
      <div className="chiprow feed-filter">
        {CHIP_LIST.map(c => (
          <button key={c.k} className={'chip' + (action === c.k ? ' on' : '')}
                  onClick={() => setAction(c.k)}>{c.n}</button>
        ))}
        <span className="chipsep" />
        <button className="chip" disabled={loading}
                onClick={() => load(action, 0)}>{loading ? '加载中…' : '刷新'}</button>
      </div>

      {!logList.length && !loading && (
        <div className="feed-none">还没有操作记录。去新建或勾掉一件任务，这里就会出现第一条日志。</div>
      )}

      {dayGroupList.map(([dayKey, list]) => (
        <div key={dayKey}>
          <div className="grouphead feed-dayhead">
            <span>{dayLabelOf(dayKey)}</span>
            <span className="n">{list.length + ' 条'}</span>
          </div>
          <div className="fdlist">
            {list.map(log => (
              <div className="fdrow" key={log.id}>
                <div className="fdbody">
                  <div className="fdline">
                    <b>{actorText(log.actor)}</b>
                    <span className="fdact">{ACTION_TEXT[log.action] || log.action}</span>
                    <span className="fdt">{log.itemTitle || '（无标题）'}</span>
                    <span className="fdtime">{log.at.slice(11, 16)}</span>
                  </div>
                  {detailText(log) ? (
                    <div className="meta"><span className="fdb none">{detailText(log)}</span></div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {hasMore && (
        <button className="chip logmore" disabled={loading}
                onClick={() => load(action, logList.length)}>
          {loading ? '加载中…' : '加载更多'}
        </button>
      )}
    </div>
  )
}
