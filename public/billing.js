// A single calculation is shared by the browser and the authoritative server.
export const TAPE_KINDS = ['VHS','VHS-C','Video8','Hi8','MiniDV','Tape'];
export const BILLABLE_STATUSES = ['Digitized','Processing','Quality review','Ready'];
export const MAX_TAPE_SECONDS = 100000 * 60;
export const validTapeSeconds = value => Number.isSafeInteger(value) && value > 0 && value <= MAX_TAPE_SECONDS;
export function tapeSeconds(media) {
  if (media.duration_seconds != null) return validTapeSeconds(media.duration_seconds) ? media.duration_seconds : null;
  const seconds=media.minutes==null?null:Number(media.minutes)*60;
  return validTapeSeconds(seconds)?seconds:null;
}
export function billableTapeHours(seconds) {
  if (!validTapeSeconds(seconds)) return null;
  // First hour always applies. Each additional hour has a ten-minute allowance.
  // 1:10:59 is one hour; 1:11:00 is two. Only completed minutes count.
  return Math.max(1,Math.ceil((Math.floor(seconds/60)-10)/60));
}
export function formatDuration(seconds) {
  if (!Number.isSafeInteger(seconds)||seconds<0) return 'Not entered';
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  return h+':'+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
}
export function durationFromParts(hours,minutes,seconds) {
  const values=[hours,minutes,seconds];
  if(values.every(v=>v===''||v==null))return null;
  const n=values.map(v=>v===''||v==null?0:/^\d+$/.test(String(v))?Number(v):NaN);
  if(n.some(v=>!Number.isSafeInteger(v)||v<0)||n[1]>59||n[2]>59)
    throw Error('Enter whole hours and minutes/seconds from 0 to 59.');
  const result=n[0]*3600+n[1]*60+n[2];
  if(!validTapeSeconds(result))throw Error('Enter a positive tape duration, or leave all fields empty.');
  return result;
}
const cents=value=>value==null||value===''||!Number.isFinite(Number(value))||Number(value)<0?null:Math.round(Number(value)*100);
export function estimateMedia(ms) {
  let totalCents=0,missing=0;
  for(const item of ms) {
    if(!BILLABLE_STATUSES.includes(item.status))continue;
    const first=cents(item.rate_first);
    if(first==null){missing++;continue}
    if(TAPE_KINDS.includes(item.kind)){
      const hours=billableTapeHours(tapeSeconds(item)),extra=cents(item.rate_extra);
      if(hours==null||extra==null){missing++;continue}
      totalCents+=first+(hours-1)*extra;
    }else totalCents+=first;
  }
  return {total:totalCents/100,missing};
}
