import { useEffect, useRef, useState } from 'react'

export default function ListSearch({ value, onChange }: {
  value: string
  onChange: (q: string) => void
}) {
  const [open, setOpen] = useState(false)
  const inputEl = useRef<HTMLInputElement>(null)

  /* 展开后再聚焦：按钮与输入框是条件渲染，点击当下输入框尚未挂载。 */
  useEffect(() => {
    if (open) inputEl.current?.focus()
  }, [open])

  /* 收起即清空：避免筛选栏看不到关键字时，列表仍被隐藏条件过滤。 */
  const close = () => {
    setOpen(false)
    if (value) onChange('')
  }

  if (!open) {
    return <button type="button" className="chip" onClick={() => setOpen(true)}>搜索</button>
  }

  return (
    <span className="listsearch">
      <input ref={inputEl} type="search" value={value}
             placeholder="按标题搜索…" enterKeyHint="search" autoComplete="off"
             aria-label="按标题搜索"
             onChange={e => onChange(e.target.value)}
             onKeyDown={e => { if (e.key === 'Escape') close() }} />
      <button type="button" className="chip" aria-label="清除搜索" onClick={close}>✕</button>
    </span>
  )
}
