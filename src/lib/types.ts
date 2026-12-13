export interface Item {
  id: number
  t: string
  due: number
  tagList: string[]
  /** 旧版单值分组，仅供 norm 迁移成 tagList 时读取，新代码一律用 tagList。 */
  g?: string
  deptId?: number
  /** 旧版归属员工：任务面板已移除该入口，保留字段兼容旧数据与 MCP。 */
  empId?: number
  /** 执行员工：实际执行这条任务的人。 */
  execEmpId?: number
  /** 提交员工：提交这条任务的人。 */
  subEmpId?: number
  quad?: 1 | 2 | 3 | 4
  status?: 0 | 1 | 2
  done: boolean
  at?: number
  /** 创建时间戳：与 assignAt 一起用于动态页识别新指派，旧数据可缺省。 */
  createdAt?: number
  /** 最近改派执行人的时间戳：旧任务换执行人时刷新。 */
  assignAt?: number
  note?: string
  /** 附件列表：二进制存服务端磁盘，任务只存元数据。 */
  attachmentList?: Attachment[]
  /** 留言列表：动态页快速回复产生，随任务整包同步。 */
  replyList?: Reply[]
  /** 已完成番茄数。 */
  pomo?: number
}

/** 任务附件元数据：文件本体存服务端，随任务整包同步引用。 */
export interface Attachment {
  id: string
  /** 原始文件名，用于展示与下载。 */
  name: string
  mime: string
  /** 字节数。 */
  size: number
  url: string
}

/** 一条任务留言：谁、说什么、何时。 */
export interface Reply {
  id: number
  /** 留言员工 id；0 表示入口未绑定身份。 */
  empId: number
  text: string
  at: number
}

/** 全局唯一的番茄钟会话：存进整状态，刷新与换标签页可续跑。 */
export interface PomoRun {
  itemId: number
  kind: 'focus' | 'break'
  /** 未暂停时的截止时刻；暂停时以 leftMs 为准。 */
  endAt: number
  leftMs: number
  /** 本链条已完成的专注数：每 4 个来一次长休。 */
  cycle: number
  paused: boolean
}

export interface Dept {
  id: number
  n: string
}

export interface Emp {
  id: number
  n: string
  deptId: number
  /** 绑定的群晖 SSO 用户名：登录人 → 员工的识别依据。 */
  ssoUser?: string
}

export interface State {
  items: Item[]
  sort: 'manual' | 'due' | 'group'
  nid: number
  deptList?: Dept[]
  empList?: Emp[]
  pomoRun?: PomoRun
  titles?: {
    quad?: Record<number, string>
    col?: Record<number, string>
  }
}
