/* 绑定员工面板：登录账号 → 员工的认领入口。
   只列未绑定员工，确认一次即完成；换绑不在此做（找管理员在人员页改）。 */
import Kit from './kit.js';
import Tool from './tool.js';

const T = Tool, K = Kit;

/* onBind(empId) 返回 Promise<boolean>：true 关面板，false 留着让人重试。 */
/**
 * @param {{ me: string,
 *           empList?: { id: number, n: string, deptId: number, ssoUser?: string }[],
 *           presetEmpId?: number,
 *           onBind: (empId: number) => Promise<boolean> }} opt
 */
export function bindSheet({ me, empList = [], presetEmpId = 0, onBind }){
  const freeList = empList.filter(e => !e.ssoUser);
  let picked = freeList.some(e => e.id === presetEmpId) ? presetEmpId : 0;

  const b = T.el('div');
  b.appendChild(T.el('div', { class:'bindhint', text: freeList.length
    ? `当前登录账号 ${me} 还未绑定员工，请选择你是哪位：`
    : '没有可绑定的员工，请联系管理员在人员页添加。' }));

  const row = T.el('div', { class:'chiprow bindrow' });
  const paint = () => {
    row.innerHTML = '';
    for (const e of freeList) {
      const c = T.el('button', { class:'chip' + (picked === e.id ? ' on' : ''), type:'button', text:e.n });
      c.onclick = () => { picked = e.id; paint(); };
      row.appendChild(c);
    }
  };
  paint();
  b.appendChild(row);

  const sh = T.sheet({
    title: '绑定员工',
    body: b,
    actions: freeList.length ? [
      { label: '取消' },
      { label: '确认绑定', primary: true, onClick(){
        if (!picked) { K.toast('先选择一位员工'); return false }
        /* 异步绑定：成功才关面板，失败留着现场让人换人或重试。 */
        Promise.resolve(onBind(picked)).then(ok => { if (ok) sh.close() });
        return false;
      } },
    ] : [],
  });
  return sh;
}
