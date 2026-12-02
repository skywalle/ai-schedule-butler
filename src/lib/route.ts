/* 地址栏路由：八个视图各占一条 /<id> 路径，地址栏随切换更新。
   用 History 不用 hash：Tool.share 的分享链接占用 location.hash（#d=...），
   hash 路由会跟它互相覆盖。 */
export const VIEW_LIST = ['feed', 'today', 'board', 'list', 'cal', 'prog', 'log', 'team'] as const

export type ViewId = typeof VIEW_LIST[number]

/* 默认首页是动态：'/' 与未知路径都落到 feed。 */
export const DEFAULT_VIEW: ViewId = 'feed'

const hasView = (id: string): id is ViewId => (VIEW_LIST as readonly string[]).includes(id)

export function viewOfPath(pathname: string): ViewId {
  const id = pathname.replace(/^\/+|\/+$/g, '')
  return hasView(id) ? id : DEFAULT_VIEW
}

export function pathOfView(view: string): string {
  return '/' + view
}

export function isKnownPath(pathname: string): boolean {
  return hasView(pathname.replace(/^\/+|\/+$/g, ''))
}
