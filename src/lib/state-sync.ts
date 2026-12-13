/* 整包同步纯逻辑：前端 Hook 与 node:test 共用，不依赖 React 与 Luxon。 */
import type { State } from './types.ts';

export interface SyncFlag {
  dirty: boolean
  pushing: boolean
}

/* 本地有未推送改动或推送在途时不拉取：避免远端旧快照盖掉刚做的本地修改。 */
export function canPullState(syncFlag: SyncFlag) {
  return !syncFlag.dirty && !syncFlag.pushing;
}

/* 运行中的番茄钟 leftMs 每次读取都按 endAt 重算，属于派生值；
   比对时剔掉它，避免轮询因毫秒差反复触发整树重绘。暂停时 leftMs 是用户状态，必须比对。 */
function stripDerived(state: State) {
  if (!state.pomoRun || state.pomoRun.paused) return state;
  const { leftMs, ...restRun } = state.pomoRun;
  return { ...state, pomoRun: restRun };
}

export function isSameState(stateA: State | null, stateB: State | null) {
  if (!stateA || !stateB) return stateA === stateB;
  return JSON.stringify(stripDerived(stateA)) === JSON.stringify(stripDerived(stateB));
}
