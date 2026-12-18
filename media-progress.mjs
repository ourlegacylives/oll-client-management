// One shared definition of media outcomes for the progress API.
// A failed digitization is a terminal, non-billable outcome, not a pending issue.
export const tapeKinds = ['Tape','VHS','VHS-C','Hi8','Video8','MiniDV'];
export const discKinds = ['DVD','CD','Audio disc','Video disc','Data disc'];
export const mediaKinds = [...tapeKinds, 'Photo','Slide', ...discKinds,'Other'];
export const unableStatus = 'Unable to digitize';
export const successfulStatuses = ['Digitized','Processing','Quality review','Ready'];
export const statuses = ['Received','Digitizing',...successfulStatuses,'Issue',unableStatus];
export const countOutcomes = ms => ({
  done: ms.filter(m=>successfulStatuses.includes(m.status)).length,
  unable: ms.filter(m=>m.status===unableStatus).length,
});
export function validQuantity(value) {
  return (typeof value==='number'||(typeof value==='string'&&/^\d+$/.test(value.trim()))) &&
    Number.isSafeInteger(Number(value)) && Number(value)>=0 && Number(value)<=10000;
}
// Caller must hold the order and media locks. Plan both outcomes together so that
// the same item cannot be counted twice, and corrections can reuse existing rows.
export function planProgress(ms, {mode,count,unableCount,expected,expectedUnable,isAdmin}) {
  const before=countOutcomes(ms);
  if (mode==='set'&&!isAdmin) throw Error('Only administrators can set totals.');
  if (mode==='set'&&(expected!==before.done||expectedUnable!==before.unable))
    throw Error('Progress changed on another computer. Refresh before setting totals.');
  const target={
    done: mode==='add'?before.done+count:count,
    unable: mode==='add'?before.unable+unableCount:unableCount
  };
  const doneDelta=target.done-before.done, unableDelta=target.unable-before.unable;
  const reversible=ms.filter(m=>m.status==='Digitized'&&!m.source_key).reverse();
  if (-doneDelta>reversible.length||-unableDelta>ms.filter(m=>m.status===unableStatus&&!m.source_key).length)
    throw Error('This would undo file-linked, processed or reviewed media. Check individual items instead.');
  const released=[
    ...reversible.slice(0,Math.max(0,-doneDelta)),
    ...ms.filter(m=>m.status===unableStatus&&!m.source_key).reverse().slice(0,Math.max(0,-unableDelta)),
  ];
  const available=[...released,...ms.filter(m=>['Received','Digitizing'].includes(m.status)&&!m.source_key)];
  const updates=new Map(released.map(m=>[m.id,'Received']));
  const inserts=[];
  for (const [status,delta] of [['Digitized',doneDelta],[unableStatus,unableDelta]]) {
    if(delta<=0)continue;
    const existing=available.splice(0,delta);
    for(const m of existing)updates.set(m.id,status);
    if(existing.length<delta)inserts.push({status,count:delta-existing.length});
  }
  return {before,target,updates:[...updates].map(([id,status])=>({id,status})),inserts};
}
