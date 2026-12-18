import {TAPE_KINDS,BILLABLE_STATUSES,tapeSeconds} from './public/billing.js';
import {filenameKey,filenameStem,inferTapeKind,normalizedName,validFileMetadata} from './public/tape-files.js';
const eligible=m=>BILLABLE_STATUSES.includes(m.status)||['Received','Digitizing'].includes(m.status);
const generic=m=>!m.label||normalizedName(m.label)===normalizedName(m.kind)||normalizedName(m.label)===normalizedName(m.kind+' (logged)');
const sameDuration=(m,seconds)=>tapeSeconds(m)===seconds||
  (m.duration_seconds==null&&m.minutes!=null&&Number(m.minutes)===Math.floor(seconds/60));
const result=(f,status,message,kind,action=null)=>({name:f.name,seconds:f.seconds,status,message,kind,action});
/** Order and its media rows must be locked. Pass a fresh set after each accepted file. */
export function planTapeFile(ms,f,{newOnly=false}={}){
  if(!validFileMetadata(f))return result(f,'error','Invalid video name or duration.','Tape');
  const key=filenameKey(f.name),kind=f.kind||inferTapeKind(f.name),tapes=ms.filter(m=>TAPE_KINDS.includes(m.kind));
  const linked=tapes.find(m=>m.source_key===key);
  if(linked){
    if(Number(linked.source_size)!==f.size||tapeSeconds(linked)!==f.seconds||!BILLABLE_STATUSES.includes(linked.status))
      return result(f,'review','A tape with this filename already exists but has different metadata or status. Review the item.',linked.kind);
    return result(f,'duplicate','Already logged.',linked.kind);
  }
  // Even previously named legacy records should be reconciled, not duplicated.
  const named=tapes.filter(m=>!m.source_key&&!generic(m)&&
    (filenameKey(m.label)===key||filenameStem(m.label)===filenameStem(f.name)));
  let match=null;
  if(named.length){
    if(named.length!==1||!eligible(named[0]))return result(f,'review','Existing item with this name needs review.',kind);
    match=named[0];
    if(kind!=='Tape'&&match.kind!=='Tape'&&match.kind!==kind)
      return result(f,'review','Existing tape format differs from the filename. Review the item.',kind);
  }else if(!newOnly){
    const available=tapes.filter(m=>!m.source_key&&generic(m)&&eligible(m));
    let candidates=available.filter(m=>m.kind===kind);
    if(!candidates.length&&kind!=='Tape')candidates=available.filter(m=>m.kind==='Tape');
    if(!candidates.length&&kind==='Tape'&&available.length){
      const kinds=new Set(available.map(m=>m.kind));
      if(kinds.size>1)return result(f,'review','Choose the tape format and select this file again to match older counts.',kind);
      candidates=available;
    }
    // Only consume measured placeholders when the lengths match. Missing
    // lengths are safe to fill; do not guess between measured recordings.
    match=candidates.find(m=>sameDuration(m,f.seconds))||
      candidates.find(m=>tapeSeconds(m)==null)||null;
    if(candidates.length&&!match)
      return result(f,'review','Older tape counts already have lengths. Review them, or explicitly choose Add as new files.',kind);
  }
  const resolved=match&&match.kind!=='Tape'?match.kind:kind;
  return result(f,'logged',match?'Matched existing tape.':'New tape logged.',resolved,{
    mediaId:match?.id??null,kind:resolved,label:f.name,source_key:key,source_size:f.size,
    duration_seconds:f.seconds,status:match&&BILLABLE_STATUSES.includes(match.status)?match.status:'Digitized'
  });
}
