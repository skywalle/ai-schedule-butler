import { useEffect, useRef, useState } from 'react'
import Kit from '../lib/kit.ts'
import { dateTimeInput } from '../lib/date-input.ts'
import type { Emp } from '../lib/types.ts'

export interface DoneDraft {
  t: string
  at: number
  execEmpId?: number
}

/* 动态页右栏补记卡：常驻在「这一周」上方，打开页面即可直接填写。
   回车直接建为「已完成」；提交后保留日期与执行人，方便连续补记。 */
export default function FeedDoneAdd({ empList, meEmpId, onAddDone }: {
  empList: Emp[]
  /** 登录绑定的员工 id；SSO 异步返回前为 0，用户未手选前执行人始终跟随它。 */
  meEmpId: number
  /** 返回 true 表示已入库，卡片清空标题继续下一条。 */
  onAddDone: (draft: DoneDraft) => boolean
}) {
  const [titleText, setTitleText] = useState('')
  const [pickedId, setPickedId] = useState<number | null>(null)
  const execId = pickedId ?? meEmpId
  const inputEl = useRef<HTMLInputElement>(null)
  const dtHost = useRef<HTMLDivElement>(null)
  const dtCtl = useRef<ReturnType<typeof dateTimeInput> | null>(null)

  /* 月历组件直接操作 DOM 与 document 监听，挂载时初始化、卸载时销毁。
     常驻卡片不在进页面时抢焦点，避免手机端一打开就弹键盘。 */
  useEffect(() => {
    const ctl = dateTimeInput({ initialAt: Date.now() })
    dtCtl.current = ctl
    dtHost.current?.replaceChildren(ctl.el)
    return () => {
      ctl.destroy()
      dtCtl.current = null
      dtHost.current?.replaceChildren()
    }
  }, [])

  const submitDone = () => {
    const t = titleText.trim()
    if (!t) { inputEl.current?.focus(); return }
    const at = dtCtl.current?.getAt()
    if (at == null) { Kit.toast('请填写有效的完成日期与时刻'); return }
    if (at > Date.now() + 60e3) { Kit.toast('完成时间不能晚于现在'); return }
    if (!onAddDone({ t, at, execEmpId: execId || undefined })) return
    setTitleText('')
    inputEl.current?.focus()
  }

  return (
    <form className="feed-done-card" onSubmit={e => { e.preventDefault(); submitDone() }}>
      <div className="feed-done-card-h">补记已完成</div>
      <input ref={inputEl} className="feed-done-title-in" type="text" value={titleText}
             placeholder="做了什么？支持 #关键字 重要"
             enterKeyHint="done" autoComplete="off"
             onChange={e => setTitleText(e.target.value)} />
      <span className="feed-done-label">完成时间</span>
      <div ref={dtHost} className="feed-done-dt" />
      {empList.length > 0 && (
        <>
          <span className="feed-done-label">执行人</span>
          <div className="chiprow feed-done-emps">
            <button type="button" className={'chip' + (execId === 0 ? ' on' : '')}
                    onClick={() => setPickedId(0)}>未指派</button>
            {empList.map(e => (
              <button key={e.id} type="button" className={'chip' + (execId === e.id ? ' on' : '')}
                      onClick={() => setPickedId(e.id)}>{e.n}</button>
            ))}
          </div>
        </>
      )}
      <button className="btn primary feed-done-submit" type="submit">补记完成</button>
    </form>
  )
}
