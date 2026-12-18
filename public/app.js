import {inferTapeKind,validFileMetadata} from './tape-files.js';
import {TAPE_KINDS,tapeSeconds,billableTapeHours,formatDuration,durationFromParts,validTapeSeconds,estimateMedia} from './billing.js';
const $=s=>document.querySelector(s), app=$('#app'), modal=$('#modal'), form=$('#form');let user,data,selected=null,search='',page='clients',clientFilter='current';const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const statuses=['Received','Digitizing','Digitized','Processing','Quality review','Ready','Issue','Unable to digitize'];const admin=()=>user.role==='admin';async function api(path,body){const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-OLL-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});if(!r.ok){let e;try{e=await r.json()}catch{}throw Error(e?.error||'Request failed ('+r.status+')')}return r.json()}
const field=(name,label,type='text',value='',required=false)=>`<label>${label}<input name="${name}" type="${type}" ${type==='number'?'step="any" min="0"':''} value="${esc(value)}" ${required?'required':''}></label>`;const area=(n,l,v='')=>`<label>${l}<textarea name="${n}">${esc(v)}</textarea></label>`;const select=(n,l,opts,v)=>`<label>${l}<select name="${n}">${opts.map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
function edit(title,html,save,afterSave){form.innerHTML=`<h2>${title}</h2>${html}<p id="error"></p><div class="row"><button type="button" id="cancel">Cancel</button><button class="primary">Save</button></div>`;$('#cancel').onclick=()=>modal.close();form.onsubmit=async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(form));const submit=form.querySelector("button.primary");if(submit.disabled)return;submit.disabled=true;try{await save(b);modal.close();await refresh();if(afterSave)afterSave(b)}catch(e){$('#error').textContent=e.message}finally{submit.disabled=false}};modal.showModal()}
function login(){app.innerHTML=`<div class="panel login-panel"><h1>Sign in</h1><p class="muted">Access your OLL workspace.</p><form id="login">${field('email','Email','email','',true)}${field('password','Password','password','',true)}<p id="error"></p><button class="primary">Sign in</button></form></div>`;$('#login').onsubmit=async e=>{e.preventDefault();try{user=await api('login',Object.fromEntries(new FormData(e.target)));await refresh()}catch(e){$('#error').textContent=e.message}}}
async function refresh(){data=await api('data');$('#identity').textContent=user.email;$('#logout').hidden=false;$('#nav').hidden=false;$('#settingsNav').hidden=!admin();$('#financeNav').hidden=true;render()}
const items=id=>data.media.filter(m=>m.order_id===id);const progress=ms=>ms.length?Math.round(ms.filter(m=>['Digitized','Processing','Quality review','Ready'].includes(m.status)).length/ms.length*100):0;const state=(o,ms)=>o.delivered?'Completed':o.board_stage|| (ms.length&&ms.every(m=>['Ready','Unable to digitize'].includes(m.status))?'Ready for delivery':ms.some(m=>m.status==='Issue')?'Needs attention':ms.some(m=>m.status==='Quality review')?'Quality review':ms.some(m=>m.status==='Processing')?'Processing':ms.some(m=>m.status!=='Received')?'Digitizing':'Received');
const clientMatches=(c,q)=>{q=q.trim().toLowerCase();if(!q)return true;const fields=[c.name,c.email,c.phone,String(c.id),'#'+c.id,'OLL-'+String(c.id).padStart(4,'0')].map(v=>String(v??'').toLowerCase());return q.split(/\s+/).every(word=>fields.some(v=>v.includes(word)))||(/^[+()\d .-]+$/.test(q)&&q.replace(/\D/g,'').length>=3&&String(c.phone??'').replace(/\D/g,'').includes(q.replace(/\D/g,'')))};
const clientStatus=c=>c.client_status==='Finished'?'Finished':'Current';
const clientOrders=c=>data.orders.filter(o=>o.client_id===c.id);
const clientBadge=c=>`<span class="client-status ${clientStatus(c).toLowerCase().replace(' ','-')}">${clientStatus(c)}</span>`;
function render(){document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));if(selected!==null&&!data.clients.some(c=>c.id===selected))selected=null;if(selected!==null){detail();return}if(page==='settings'&&admin()){settings();return}if(page==='orders'){orders();return}if(page==='finances'&&admin()){finances();return}const ms=data.media;app.innerHTML=`<div class="row"><h1>Clients</h1><span class="spacer"></span>${admin()?'<button class="primary" id="new">+ New client</button>':''}</div><div class="stats">${[['Current clients',data.clients.filter(c=>clientStatus(c)==='Current').length],['Digitized',ms.filter(completed).length],['Unable to digitize',ms.filter(unable).length],['Ready for delivery',data.orders.filter(o=>state(o,items(o.id))==='Ready for delivery').length]].map(([l,n])=>`<div class="stat"><b>${n}</b>${l}</div>`).join('')}</div><div class="panel"><button id="readyOrders">View orders ready for delivery</button></div><div class="panel"><h2>Find a client</h2><input type="search" id="search" aria-label="Search clients" placeholder="${admin()?'Search name, email, phone or ID':'Search name or client ID'}" value="${esc(search)}"><div class="client-filters" aria-label="Filter clients">${[['current','Current'],['finished','Finished'],['all','All clients']].map(([v,l])=>`<button data-filter="${v}" aria-pressed="${clientFilter===v}">${l}</button>`).join('')}</div><div class="row"><small id="searchCount" aria-live="polite"></small><span class="spacer"></span><button id="clearSearch" type="button">Clear search</button></div><div id="results"></div></div>`;$('#readyOrders').onclick=()=>{page='orders';selected=null;render();$('#stageFilter').value='Ready for delivery';$('#stageFilter').onchange()};function results(){ const matches=[...data.clients].sort((a,b)=>a.name.localeCompare(b.name)).filter(c=>clientMatches(c,search)&&(clientFilter==='all'||(clientFilter==='current'?clientStatus(c)!=='Finished':clientStatus(c)==='Finished')));$('#searchCount').textContent=matches.length+' client'+(matches.length===1?'':'s')+' found';$('#clearSearch').hidden=!search;$('#results').innerHTML=matches.map(c=>{const os=data.orders.filter(o=>o.client_id===c.id),m=os.flatMap(o=>items(o.id));return `<div class="item row"><div class="spacer"><b>${esc(c.name)}</b> ${clientBadge(c)}<br><small>${os.length} orders · ${outcomeSummary(m)}</small></div><button data-client="${c.id}">Open client</button></div>`}).join('')||'<p>No clients found.</p>';document.querySelectorAll('[data-client]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.client);render()})}results();document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{clientFilter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.filter===clientFilter)));results()});$('#search').oninput=e=>{search=e.target.value;if(search.trim()){clientFilter='all';document.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.filter===clientFilter)))}results()};$('#clearSearch').onclick=()=>{search='';$('#search').value='';results();$('#search').focus()};if(admin()){ if($('#new'))$('#new').onclick=()=>edit('New client',field('name','Full name','text','',true)+field('email','Email','email')+field('phone','Phone')+area('notes','Internal notes'),b=>api('clients',b));}}
function settings(){app.innerHTML=`<h1>Settings</h1><div class="panel settings-actions"><button id="rates">Pricing &amp; rates</button><button id="staff">Add employee</button><button id="audit">Activity history</button></div>`;if(admin()){$('#rates').onclick=async()=>{try{const v=await api('rates');edit('Pricing & rates', [['photo','Physical photo ($)'],['tape_first','Tape first hour ($)'],['tape_extra','Additional hour ($; 10-minute grace)'],['disc','Disc ($)'],['slide','Slide ($; blank if unknown)']].map(([k,l])=>field(k,l,'number',v[k]??'')).join('')+'<p><small>New media uses these rates. Existing items retain their saved rates.</small></p>',b=>api('rates',b))}catch(e){alert(e.message)}};$('#staff').onclick=()=>edit('Add employee',field('email','Email','email','',true)+field('password','Temporary password (8+ characters)','password','',true)+select('role','Role',['staff','admin'],'staff'),b=>api('staff',b));$('#audit').onclick=async()=>{try{const a=await api('audit');form.innerHTML='<h2>Recent activity</h2>'+a.map(x=>`<p><small>${esc(new Date(x.created).toLocaleString())} · ${esc(x.email)}</small><br>${esc(x.action)}</p>`).join('')+'<button type="button" id="close">Close</button>';$('#close').onclick=()=>modal.close();modal.showModal()}catch(e){alert(e.message)}}}}

const stages=['Received','Digitizing','Processing','Quality review','Ready for delivery','Completed'];
let orderSearch='',moving=false;
async function moveOrder(id,stage){if(moving)return;if(stage==='Completed'&&!confirm('Mark this order delivered and completed?')){render();return}moving=true;try{await api('orders/'+id+'/stage',{stage});await refresh()}catch(e){alert(e.message);await refresh()}finally{moving=false}}
function orders(){app.innerHTML=`<div class="row"><h1>Orders</h1><span class="spacer"></span><button id="reloadBoard">Refresh</button></div><input type="search" id="orderSearch" placeholder="Search orders or clients" value="${esc(orderSearch)}"><p><small>Use the status menu to move an order to the next step.</small></p><label>Show orders<select id="stageFilter"><option>All active orders</option>${stages.map(x=>`<option>${x}</option>`).join('')}<option>All orders</option></select></label><div class="board" id="board"></div>`;$('#reloadBoard').onclick=()=>refresh().catch(e=>alert(e.message));function draw(){const q=orderSearch.toLowerCase();const rows=data.orders.map(o=>({o,c:data.clients.find(c=>c.id===o.client_id),ms:items(o.id)})).filter(({o,c})=>('OLL-'+String(o.id).padStart(4,'0')+' '+(c?.name||'')).toLowerCase().includes(q));const filter=$('#stageFilter').value;$('#board').innerHTML=stages.filter(stage=>filter==='All orders'||(filter==='All active orders'&&stage!=='Completed')||filter===stage).map(stage=>{const cards=rows.filter(({o,ms})=>(state(o,ms)==='Needs attention'?'Digitizing':state(o,ms))===stage);return `<section class="lane" data-stage="${stage}"><h2>${stage} <small>${cards.length}</small></h2>${cards.map(({o,c,ms})=>`<article class="order-card" draggable="${admin()||!o.delivered}" data-id="${o.id}"><b>${esc(c?.name||'Client')}</b><small>OLL-${String(o.id).padStart(4,'0')} · ${outcomeSummary(ms)}</small>${ms.some(m=>m.status==='Issue')?'<small class="warning">Needs attention</small>':''}<small>${summary(ms)}</small><button data-open="${o.client_id}" data-order-id="${o.id}">Open order</button>${admin()||!o.delivered?`<select aria-label="Move order" data-move="${o.id}">${stages.filter(x=>admin()||x!=='Completed').map(x=>`<option ${x===stage?'selected':''}>${x}</option>`).join('')}</select>`:''}</article>`).join('')||'<small>No orders</small>'}</section>`}).join('');document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{selected=Number(b.dataset.open);render();document.getElementById('order-'+b.dataset.orderId)?.scrollIntoView()});document.querySelectorAll('[data-move]').forEach(b=>b.onchange=()=>moveOrder(b.dataset.move,b.value));document.querySelectorAll('.order-card').forEach(c=>{c.ondragstart=e=>{e.dataTransfer.setData('text/plain',c.dataset.id);e.dataTransfer.effectAllowed='move';c.classList.add('dragging')};c.ondragend=()=>c.classList.remove('dragging')});document.querySelectorAll('.lane').forEach(l=>{l.ondragover=e=>{e.preventDefault();l.classList.add('over')};l.ondragleave=e=>{if(!l.contains(e.relatedTarget))l.classList.remove('over')};l.ondrop=e=>{e.preventDefault();l.classList.remove('over');const id=e.dataTransfer.getData('text/plain');if(rows.some(x=>String(x.o.id)===id))moveOrder(id,l.dataset.stage)}})}$('#orderSearch').oninput=e=>{orderSearch=e.target.value;draw()};$('#stageFilter').onchange=draw;draw()}
async function removeRecord(type,id){if(!confirm(type==='clients'?'Permanently delete this client, all orders and media records? NAS files will not be deleted.':'Permanently delete this order and its media records? NAS files will not be deleted.'))return;try{await api(type+'/'+id+'/delete',{confirm:true});if(type==='clients')selected=null;await refresh()}catch(e){alert(e.message)}}
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page=b.dataset.page;selected=null;render()});
function orderFields(o={}){return field('due','Due date','date',String(o.due||'').slice(0,10))+field('nas','NAS folder','text',o.nas)+area('notes','Order notes',o.notes)+field('total','Total ($)','number',o.total)}
const completed=m=>['Digitized','Processing','Quality review','Ready'].includes(m.status);
const unable=m=>m.status==='Unable to digitize';
const tapeKinds=TAPE_KINDS;
const formats=['VHS','VHS-C','Video8','Hi8','MiniDV','Tape','Photo','Slide','Audio disc','Video disc','Data disc','DVD','CD','Other'];
const formatLabel=k=>({'Tape':'Tape (unspecified)','Photo':'Physical photos','Slide':'Slides','Audio disc':'Audio disc','DVD':'DVD (unspecified)','CD':'CD (unspecified)'}[k]||k);
const outcomeSummary=ms=>`${ms.filter(completed).length} digitized · ${ms.filter(unable).length} unable to digitize`;
const estimate=estimateMedia;
const completedTapes=ms=>ms.filter(m=>completed(m)&&tapeKinds.includes(m.kind));
function tapeLengthPanel(o,ms){
  const tapes=completedTapes(ms),known=tapes.filter(m=>tapeSeconds(m)!=null);
  if(o.delivered&&!tapes.length)return '';
  const missing=tapes.length-known.length;
  const combined=known.reduce((sum,m)=>sum+tapeSeconds(m),0);
  const charged=known.reduce((sum,m)=>sum+billableTapeHours(tapeSeconds(m)),0);
  return `<div class="tape-length-panel"><div class="row"><div class="spacer"><h3>Tape files</h3><p>${tapes.length?known.length+' of '+tapes.length+' lengths recorded':'No tapes logged yet'}${missing?' · <strong class="length-warning">'+missing+' needed</strong>':''}</p></div>
  ${o.delivered?'':`<button class="primary tape-import-button" data-tape-import="${o.id}">Select tape files</button><input data-tape-input="${o.id}" type="file" accept="video/*,.mp4,.mov,.m4v,.mkv,.avi,.webm,.mpg,.mpeg,.wmv,.mts,.m2ts" multiple hidden>`}</div>
  ${o.delivered?'':`<p>Select finished videos to log their names, formats and lengths automatically. One file per tape. No video is uploaded.</p>
    <details class="tape-import-options"><summary>File logging options</summary><label>Format (optional)<select data-tape-kind="${o.id}"><option value="">Detect from filename</option>${tapeKinds.map(k=>`<option value="${k}">${esc(formatLabel(k))}</option>`).join('')}</select></label>
    ${admin()?`<label class="import-checkbox"><input type="checkbox" data-import-new="${o.id}"> Add as new tapes instead of matching unnamed previously logged tapes</label>`:''}</details>`}
    ${known.length?`<div class="length-summary"><span><b>${formatDuration(combined)}</b> recorded</span><span><b>${charged}</b> billable hour${charged===1?'':'s'}${missing?' so far':''}</span></div>`:''}
    ${tapes.length?`<details class="logged-tapes"><summary>View logged tapes (${tapes.length})</summary>
      ${tapes.map(m=>`<div class="logged-tape-row"><div><b>${esc(m.label||formatLabel(m.kind))}</b><small>${esc(formatLabel(m.kind))} · Tape #${m.id}</small></div><span>${tapeSeconds(m)==null?'Length needed':formatDuration(tapeSeconds(m))}</span></div>`).join('')}
      ${o.delivered?'':`<button data-lengths="${o.id}">${missing?'Enter tape lengths':'Review tape lengths'}</button>`}</details>`:''}
    <small>Each tape is billed separately. The next hour begins at 11 minutes past the hour. Unable-to-digitize items are not charged.</small>
    ${o.delivered&&missing?'<p><small>This completed order still has unrecorded lengths; the saved price is unchanged.</small></p>':''}</div>`;
}
function tapeLengthCard(m){
  const seconds=tapeSeconds(m),values=seconds==null?['','','']:[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60];
  const controls=['Hours','Minutes','Seconds'].map((label,i)=>`<label>${label}<input type="number" name="tape_${m.id}_${i}" min="0" max="${i===0?1666:59}" step="1" inputmode="numeric" value="${values[i]}" aria-label="${label} for tape ${m.id}"></label>`).join('');
  return `<section class="tape-length-card" data-tape-row="${m.id}"><div class="row"><b>${esc(m.source_key?m.label:formatLabel(m.kind)+' · Tape #'+m.id)}</b><span class="spacer"></span><small data-tape-preview>${seconds==null?'Length needed':formatDuration(seconds)+' · '+billableTapeHours(seconds)+' billable hr'}</small></div>
    ${m.notes?`<small>${esc(m.notes)}</small>`:''}${m.duration_seconds==null&&seconds!=null?'<small class="length-warning">Previously entered in whole minutes; verify if needed.</small>':''}
    <div class="duration-fields">${controls}</div><button type="button" data-measure>Read length from video file(s)</button><input type="file" accept="video/*,.mp4,.mov,.m4v,.mkv,.avi,.webm" multiple data-video-file hidden><small data-measure-status aria-live="polite">Choose the final video file, or all video parts of this tape.</small></section>`;
}
function measureVideoFile(file){
  return new Promise((resolve,reject)=>{
    const video=document.createElement('video');
    const url=URL.createObjectURL(file);let timer,finished=false;
    const cleanup=()=>{clearTimeout(timer);video.onloadedmetadata=null;video.onerror=null;video.removeAttribute('src');video.load();URL.revokeObjectURL(url)};
    const done=(err,value)=>{if(finished)return;finished=true;cleanup();err?reject(err):resolve(value)};
    video.preload='metadata';
    video.onloadedmetadata=()=>{const value=video.duration;Number.isFinite(value)&&value>0&&video.videoWidth>0?done(null,value):done(Error('Duration unavailable for this file.'))};
    video.onerror=()=>done(Error('This browser cannot read the video length. Enter it manually.'));
    timer=setTimeout(()=>done(Error('Reading the video timed out. Enter its length manually.')),20000);
    video.src=url;
  });
}
let tapeImportRunning=false;
function tapeImportResultRows(results){
  if(!results.length)return '<small>No files processed yet.</small>';
  return results.map(row=>`<div class="import-result"><div><b>${esc(row.name)}</b><small>${esc(formatLabel(row.kind||'Tape'))}${row.seconds?' · '+formatDuration(row.seconds):''}</small><small>${esc(row.message||'')}</small></div><span class="import-status ${row.status==='logged'?'import-ok':row.status==='duplicate'?'import-duplicate':'import-review'}">${row.status==='logged'?'Logged':row.status==='duplicate'?'Already logged':row.status==='review'?'Review':'Not logged'}</span></div>`).join('');
}
async function importTapeFiles(id,files,{kind='',newOnly=false}={}){
  const order=data.orders.find(o=>String(o.id)===String(id));
  if(tapeImportRunning||!order||order.delivered||!files.length)return;
  tapeImportRunning=true;let results=[],processed=0,batch=[],refreshProblem=false;
  form.innerHTML=`<h2>Logging tape files</h2><p id="import-progress-text">Reading video lengths…</p><progress id="import-progress" max="${files.length}" value="0"></progress><div id="import-results" aria-live="polite" class="import-results"></div><div class="row"><button class="primary" id="import-close" type="button" disabled>Done</button></div>`;
  form.onsubmit=e=>e.preventDefault();modal.oncancel=e=>e.preventDefault();modal.showModal();
  const text=$('#import-progress-text'),bar=$('#import-progress'),list=$('#import-results'),close=$('#import-close');
  close.onclick=()=>modal.close();
  function update(){bar.value=processed;text.textContent=`Reading and logging ${processed} of ${files.length} files`;list.innerHTML=tapeImportResultRows(results);}
  async function flush(){
    if(!batch.length)return;
    const pending=batch;batch=[];
    try{
      const response=await api('orders/'+order.id+'/tape-files',{files:pending,newOnly});
      results.push(...response.results);
    }catch(e){
      results.push(...pending.map(f=>({...f,kind:f.kind||inferTapeKind(f.name),status:'error',message:'Could not confirm save. Select again after refreshing; duplicate names are protected. '+e.message})));
    }
    update();
  }
  try{
    for(const file of files){
      text.textContent=`Reading ${processed+1} of ${files.length}: ${file.name}`;
      try{
        const seconds=Math.max(1,Math.floor(await measureVideoFile(file)));
        const f={name:file.name,size:file.size,seconds,...(kind?{kind}:{})};
        if(!validFileMetadata(f))throw Error('Video name or duration is not supported.');
        batch.push(f);
      }catch(e){results.push({name:file.name,status:'error',kind:kind||inferTapeKind(file.name),message:e.message});}
      processed++;
      if(batch.length>=50)await flush();
      update();
    }
    await flush();
    try{await refresh()}catch{refreshProblem=true}
    const logged=results.filter(x=>x.status==='logged').length,duplicate=results.filter(x=>x.status==='duplicate').length,review=results.length-logged-duplicate;
    bar.value=files.length;text.textContent=`${logged} logged · ${duplicate} already logged · ${review} need attention`+(refreshProblem?' — refresh the order to view saved records.':'');
  }catch(e){text.textContent='File logging stopped: '+e.message}
  finally{tapeImportRunning=false;modal.oncancel=null;close.disabled=false;list.innerHTML=tapeImportResultRows(results)}
}
function wireTapeFileButtons(){
  document.querySelectorAll('[data-tape-import]').forEach(button=>{
    const id=button.dataset.tapeImport,input=document.querySelector('[data-tape-input="'+id+'"]');
    button.onclick=()=>input.click();
    input.onchange=()=>{
      const files=[...input.files];input.value='';
      if(!files.length)return;
      const kind=document.querySelector('[data-tape-kind="'+id+'"]')?.value||'';
      const newOnly=!!document.querySelector('[data-import-new="'+id+'"]')?.checked;
      importTapeFiles(id,files,{kind,newOnly});
    };
  });
}
function openTapeLengths(id){
  const o=data.orders.find(x=>String(x.id)===String(id));
  if(!o||o.delivered)return;
  const tapes=completedTapes(items(o.id)).sort((a,b)=>Number(tapeSeconds(a)!=null)-Number(tapeSeconds(b)!=null)||a.id-b.id);
  if(!tapes.length)return;
  let pending=0;
  edit('Tape lengths',`<p>Enter the actual length of each finished tape, or choose its final video file to measure it automatically. Video files stay on this computer; only their lengths are saved.</p><small>Leave unknown lengths blank. The calculated order price cannot be applied until all successful tapes have lengths. Through 1:10:59 is billed as 1 hour; 1:11:00 starts 2 hours.</small>`+tapes.map(tapeLengthCard).join(''),
    async values=>{
      if(pending)throw Error('Wait for video length measurement to finish.');
      const changes=[];
      for(const m of tapes){
        let seconds;
        try{seconds=durationFromParts(...[0,1,2].map(i=>values['tape_'+m.id+'_'+i]))}
        catch(e){throw Error(formatLabel(m.kind)+' tape #'+m.id+': '+e.message)}
        const expected=tapeSeconds(m);
        if(seconds!==expected)changes.push({id:m.id,seconds,expected_seconds:expected});
      }
      if(changes.length)await api('orders/'+o.id+'/tape-lengths',{changes});
    }
  );
  const submit=form.querySelector('button.primary');
  form.querySelectorAll('[data-tape-row]').forEach(row=>{
    const fields=[...row.querySelectorAll('.duration-fields input')],preview=row.querySelector('[data-tape-preview]');
    const button=row.querySelector('[data-measure]'),fileInput=row.querySelector('[data-video-file]'),status=row.querySelector('[data-measure-status]');
    const update=()=>{try{const seconds=durationFromParts(...fields.map(f=>f.value));preview.textContent=seconds==null?'Length needed':formatDuration(seconds)+' · '+billableTapeHours(seconds)+' billable hr'}catch{preview.textContent='Check duration'}};
    fields.forEach(f=>f.oninput=update);
    button.onclick=()=>fileInput.click();
    fileInput.onchange=async()=>{
      const files=[...fileInput.files];fileInput.value='';
      if(!files.length)return;
      pending++;submit.disabled=true;button.disabled=true;status.textContent='Reading video metadata…';
      try{
        let raw=0;
        for(const file of files)raw+=await measureVideoFile(file);
        const seconds=Math.max(1,Math.floor(raw));
        if(!validTapeSeconds(seconds))throw Error('Video length exceeds the supported range.');
        if(!row.isConnected||!modal.open)return;
        const parts=[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60];
        fields.forEach((f,i)=>f.value=parts[i]);update();
        status.textContent='Measured '+files.length+' video file'+(files.length===1?'':'s')+' · '+formatDuration(seconds);
      }catch(e){if(row.isConnected&&modal.open)status.textContent=e.message+' Existing length unchanged.'}
      finally{pending--;submit.disabled=pending>0;button.disabled=false}
    };
  });
}
const summary=ms=>formats.map(k=>{const group=ms.filter(m=>m.kind===k),n=group.filter(completed).length,u=group.filter(unable).length;return n||u?`${formatLabel(k)}: ${n} done${u?' / '+u+' unable':''}`:''}).filter(Boolean).join(' · ')||'No media logged';
function bulk(o,ms){
  const groups=[
    ['Tapes',tapeKinds],
    ['Photos & slides',['Photo','Slide']],
    ['Discs',['Audio disc','Video disc','Data disc','DVD','CD']],
    ['Other media',['Other']]
  ];
  return `<div class="inventory"><h3>Log items</h3><p class="log-help">For successful tapes, select the finished videos above. Use manual logging for other media or tapes without files, and for unsuccessful digitizations.</p>
    <div class="log-totals"><div><strong>${ms.filter(completed).length}</strong><span>Successfully digitized</span></div><div><strong>${ms.filter(unable).length}</strong><span>Unable to digitize</span></div></div>
    ${groups.map(([title,kinds])=>`<section class="format-group"><h4>${title}</h4>${kinds.map(k=>{
      const group=ms.filter(m=>m.kind===k),n=group.filter(completed).length,u=group.filter(unable).length,finished=data.finished.some(f=>f.order_id===o.id&&f.kind===k);
      return `<div class="format-row"><div class="format-name"><b>${esc(formatLabel(k))}</b>${finished?'<small class="format-finished">Finished</small>':''}</div><div class="format-counts"><span><b>${n}</b> digitized</span><span class="${u?'unable-count':''}"><b>${u}</b> unable</span></div>${o.delivered?'':`<div class="format-actions"><button class="primary" data-bulk="${o.id}" data-kind="${k}" data-count="${n}" data-unable="${u}">${tapeKinds.includes(k)?'Log manually':'Log items'}</button><button data-finish="${o.id}" data-kind="${k}" data-finished="${finished}">${finished?'Reopen':'Finish'}</button></div>`}</div>`;
    }).join('')}</section>`).join('')}</div>`;
}
function logItems(button){
  const {bulk:id,kind,count,unable:failed}=button.dataset;
  const done=Number(count),notDone=Number(failed);
  const quantity=(name,label)=>`<label><span id="${name}-label">${label}</span><input type="number" name="${name}" min="0" max="10000" step="1" inputmode="numeric" value="0" required></label>`;
  edit('Log '+esc(formatLabel(kind)),`<p class="existing-outcomes">${done} digitized · ${notDone} unable so far</p>`+
    (admin()?select('mode','Action',['Add new quantities','Correct existing totals'],'Add new quantities'):'')+
    `<p id="log-instructions">Enter the quantities you just worked on. These will be added to the existing totals.</p>`+
    quantity('count','Successfully digitized')+quantity('unable_count','Unable to digitize')+
    '<small>Unable to digitize items stay on the order but are not charged in calculated pricing.</small>'+(tapeKinds.includes(kind)?'<p><small>For finished tapes with video files, use Select tape files instead. Manual successes need lengths entered separately.</small></p>':''),
    v=>api('orders/'+id+'/progress',{kind,mode:v.mode==='Correct existing totals'?'set':'add',count:v.count,unable_count:v.unable_count,expected:done,expected_unable:notDone}),
    v=>{if(tapeKinds.includes(kind)&&(v.mode==='Correct existing totals'?Number(v.count)>done:Number(v.count)>0))openTapeLengths(id)}
  );
  const mode=form.elements.namedItem('mode');
  if(mode)mode.onchange=()=>{
    const setting=mode.value==='Correct existing totals';
    form.elements.namedItem('count').value=setting?done:0;
    form.elements.namedItem('unable_count').value=setting?notDone:0;
    $('#count-label').textContent=setting?'Total successfully digitized':'Successfully digitized';
    $('#unable_count-label').textContent=setting?'Total unable to digitize':'Unable to digitize';
    $('#log-instructions').textContent=setting?'Enter the correct totals. Previously processed or reviewed media cannot be undone here.':'Enter the quantities you just worked on. These will be added to the existing totals.';
  };
}
function detail(){const c=data.clients.find(c=>c.id===selected);const os=data.orders.filter(o=>o.client_id===selected);app.innerHTML=`<button id="back">← Back to ${page==='orders'?'orders':'clients'}</button><div class="row"><h1>${esc(c.name)}</h1>${clientBadge(c)}${admin()?`<button id="clientStatusButton">${clientStatus(c)==='Current'?'Mark finished':'Mark current'}</button>`:''}<span class="spacer"></span>${admin()?'<button class="primary" id="order">+ New order</button><button id="editClient">Edit client</button>':''}</div>${admin()?`<section class="panel"><h2>Contact details</h2><p>Email: ${esc(c.email||'Not provided')}</p><p>Phone: ${esc(c.phone||'Not provided')}</p>${c.notes?`<p>Notes: ${esc(c.notes)}</p>`:''}</section><section class="panel"><div class="row"><h2>NAS folder</h2><span class="spacer"></span><button id="editNas">Edit</button></div><p>${esc(c.nas_folder||"Not mapped")}</p></section><section class="panel"><div class="row"><h2>FOREVER account</h2><span class="spacer"></span><button id="editForever">Edit</button></div><p>Login email: ${esc(c.forever_email||'Not set')} · ${esc(c.forever_status||'Not set')}</p><p>${esc(c.forever_link||'No delivery link')}</p><p>${esc(c.forever_notes||'')}</p><a href="https://www.forever.com/" target="_blank" rel="noopener noreferrer">Open FOREVER.com</a></section>`:''}${os.map(o=>{const ms=items(o.id);return `<section class="panel" id="order-${o.id}"><div class="row"><h2>OLL-${String(o.id).padStart(4,'0')}</h2><span class="spacer"></span><b>${state(o,ms)}</b></div>${admin()||!o.delivered?`<label>Order status<select data-detail-stage="${o.id}">${stages.filter(x=>admin()||x!=='Completed').map(x=>`<option ${x===state(o,ms)?'selected':''}>${x}</option>`).join('')}</select></label>`:''}<small>${outcomeSummary(ms)} · Due ${esc(String(o.due||'Not set').slice(0,10))}</small>${tapeLengthPanel(o,ms)}${admin()?`<div class="payment-summary"><h3>Payment</h3><div class="row"><b>${paymentStatus(o)}</b><span class="spacer"></span><strong>${usd(Math.max(0,Number(o.total)-Number(o.paid)))} due</strong></div><p>Order total: ${usd(o.total)} · Received: ${usd(o.paid)}</p>${Number(o.paid)>Number(o.total)?`<p>Overpayment: ${usd(Number(o.paid)-Number(o.total))}</p>`:''}<div class="row"><button class="primary" data-pay="${o.id}">Record payment</button><button data-history="${o.id}">Payment history</button></div><details ${!o.delivered&&Number(o.total)===0?'open':''}><summary>Set or review order price</summary><p>${estimate(ms).missing?'Known media charges (incomplete)':'Calculated media charges'}: ${usd(estimate(ms).total)}${estimate(ms).missing?` · ${estimate(ms).missing} items need duration or rates`:''}</p><small>Tape prices bill the next hour starting at 11 minutes past the hour. Items unable to digitize are not charged.</small>${o.delivered?'':`<button data-price="${o.id}" ${estimate(ms).missing?'disabled':''}>Use calculated price</button>`}<button data-order="${o.id}">Edit order</button></details></div><p>NAS: ${esc(o.nas)}</p><p>${esc(o.notes)}</p><div class="row"><details class="more-actions"><summary>More actions</summary><button class="danger" data-delete-order="${o.id}">Delete order</button></details></div>`:''}${bulk(o,ms)}<details class="media-details"><summary>Individual item corrections (${ms.length})</summary>${ms.map(m=>`<div class="item row"><div class="spacer"><b>${esc(m.label)}</b> <small>#${m.id}</small><br><small>${esc(m.notes)}</small></div><span>${esc(m.status)}</span>${o.delivered?'':`<button data-media="${m.id}">Edit item</button>`}</div>`).join('')}</details></section>`}).join('')||'<p>No orders yet.</p>'}${admin()?'<details class="more-actions"><summary>Client administration</summary><button class="danger" id="deleteClient">Delete client</button></details>':''}`;$('#back').onclick=()=>{selected=null;render()};document.querySelectorAll('[data-detail-stage]').forEach(b=>b.onchange=()=>moveOrder(b.dataset.detailStage,b.value));document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>historyFor(b.dataset.history));if(admin()){$('#editClient').onclick=()=>edit('Edit client',field('name','Full name','text',c.name,true)+field('email','Email','email',c.email)+field('phone','Phone','tel',c.phone)+area('notes','Internal notes',c.notes),b=>api('clients/'+c.id+'/edit',b));$('#editNas').onclick=()=>edit('NAS folder',field('nas_folder','Existing folder name (not full path)','text',c.nas_folder||''),b=>api('clients/'+c.id+'/nas-folder',b));$('#clientStatusButton').onclick=async()=>{const status=clientStatus(c)==='Current'?'Finished':'Current';if(status==='Finished'&&os.some(o=>!o.delivered)&&!confirm('This client has unfinished orders. Mark client finished anyway? Orders will remain unchanged.'))return;try{await api('clients/'+c.id+'/status',{status});await refresh()}catch(e){alert(e.message)}};document.querySelectorAll('[data-pay]').forEach(b=>b.onclick=()=>payment(b.dataset.pay));$('#editForever').onclick=()=>edit('FOREVER account',field('forever_email','Login email','email',c.forever_email)+select('forever_status','Account status',['Not set','Account needed','Account ready','Delivered'],c.forever_status||'Not set')+field('forever_link','Delivery link','url',c.forever_link)+area('forever_notes','Delivery notes (no passwords)',c.forever_notes),b=>api('clients/'+c.id+'/forever',b));$('#deleteClient').onclick=()=>removeRecord('clients',c.id);document.querySelectorAll('[data-delete-order]').forEach(b=>b.onclick=()=>removeRecord('orders',b.dataset.deleteOrder));$('#order').onclick=()=>edit('New order',orderFields(),b=>api('orders',{...b,client_id:selected}));document.querySelectorAll('[data-price]').forEach(b=>b.onclick=async()=>{if(!confirm('Replace manual order total with calculated media charges?'))return;try{await api('orders/'+b.dataset.price+'/price',{});await refresh()}catch(e){alert(e.message)}});document.querySelectorAll('[data-order]').forEach(b=>b.onclick=()=>{const o=os.find(o=>o.id===Number(b.dataset.order));edit('Edit order',orderFields(o)+`<label><span><input type="checkbox" name="delivered" ${o.delivered?'checked':''}> Delivered and returned</span></label>`,v=>api('orders/'+o.id,v))})}document.querySelectorAll('[data-finish]').forEach(b=>b.onclick=async()=>{try{await api('orders/'+b.dataset.finish+'/format-finished',{kind:b.dataset.kind,finished:b.dataset.finished!=='true'});await refresh()}catch(e){alert(e.message)}});wireTapeFileButtons();document.querySelectorAll('[data-lengths]').forEach(b=>b.onclick=()=>openTapeLengths(b.dataset.lengths));document.querySelectorAll('[data-bulk]').forEach(b=>b.onclick=()=>logItems(b));document.querySelectorAll('[data-media]').forEach(b=>b.onclick=()=>{const m=data.media.find(m=>m.id===Number(b.dataset.media));edit(esc(m.label),select('status','Progress',statuses,m.status)+(tapeKinds.includes(m.kind)?select('kind','Tape format',tapeKinds,m.kind)+'<small>Change recording length in Tape files → View logged tapes.</small>':'')+area('notes','Media notes',m.notes),v=>api('media/'+m.id,v))})}
const usd=v=>Number(v||0).toLocaleString('en-US',{style:'currency',currency:'USD'});
function paymentStatus(o){const t=Number(o.total),p=Number(o.paid);return t===0?(p>0?'Payment received · price not set':'Price not set'):p>=t?'Paid':p>0?'Partially paid':'Unpaid'}
async function historyFor(id){try{const ps=(await api('finances')).filter(p=>String(p.order_id)===String(id));form.innerHTML='<h2>Payment history</h2>'+ (ps.map(p=>`<p>${usd(p.amount)} · ${esc(p.method)} · ${esc(String(p.paid_on||'').slice(0,10))} ${p.voided?'· Voided':`<button type="button" data-void-local="${p.id}">Void</button>`}</p>`).join('')||'<p>No payments yet.</p>')+'<button type="button" id="closeHistory">Close</button>';$('#closeHistory').onclick=()=>modal.close();form.querySelectorAll('[data-void-local]').forEach(b=>b.onclick=async()=>{if(!confirm('Void this payment record? This does not issue a refund.'))return;try{await api('payments/'+b.dataset.voidLocal+'/void',{});modal.close();await refresh()}catch(e){alert(e.message)}});modal.showModal()}catch(e){alert(e.message)}}
function payment(id){const d=new Date(),today=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');edit('Record payment',field('amount','Amount ($)','number',Math.max(0,Number(data.orders.find(o=>String(o.id)===String(id))?.total||0)-Number(data.orders.find(o=>String(o.id)===String(id))?.paid||0))||'',true)+field('paid_on','Payment date','date',today,true)+select('method','Method',['Cash','Check','Card','Bank transfer','Other'],'Cash')+field('reference','Reference or note (no card details)'),b=>api('orders/'+id+'/payment',b))}
async function finances(){app.innerHTML='<h1>Finances</h1><p>Loading payments…</p>';try{const ps=await api('finances');if(page!=='finances'||selected!==null)return;const os=data.orders, sum=f=>os.reduce((a,o)=>a+f(o),0);const name=o=>data.clients.find(c=>c.id===o?.client_id)?.name||'Unknown';app.innerHTML=`<h1>Finances</h1><div class="stats">${[['Order value',sum(o=>Number(o.total))],['Payments received',sum(o=>Number(o.paid))],['Outstanding',sum(o=>Math.max(0,Number(o.total)-Number(o.paid)))],['Overpayments',sum(o=>Math.max(0,Number(o.paid)-Number(o.total)))]].map(([l,v])=>`<div class="stat"><b>${usd(v)}</b>${l}</div>`).join('')}</div><section class="panel"><h2>Order balances</h2>${os.map(o=>`<div class="item row"><div class="spacer"><b>${esc(name(o))}</b><br><small>OLL-${o.id} · Total ${usd(o.total)} · Paid ${usd(o.paid)}</small></div><b>${usd(Number(o.total)-Number(o.paid))}</b><button data-pay="${o.id}">Record payment</button></div>`).join('')||'<p>No orders.</p>'}</section><section class="panel"><h2>Payment history</h2>${ps.map(p=>`<div class="item row"><div class="spacer"><b>${esc(name(os.find(o=>o.id===p.order_id)))}</b><br><small>OLL-${p.order_id} · ${esc(p.paid_on?String(p.paid_on).slice(0,10):'Date unknown')} · ${esc(p.method)} · ${esc(p.reference)}</small></div><b>${usd(p.amount)}</b>${p.voided?'<small>Voided</small>':`<button class="danger" data-void="${p.id}">Void</button>`}</div>`).join('')||'<p>No payments.</p>'}</section>`;document.querySelectorAll('[data-pay]').forEach(b=>b.onclick=()=>payment(b.dataset.pay));document.querySelectorAll('[data-void]').forEach(b=>b.onclick=async()=>{if(!confirm('Void this payment record? This does not issue a refund.'))return;try{await api('payments/'+b.dataset.void+'/void',{});await refresh()}catch(e){alert(e.message)}})}catch(e){if(page==='finances')app.textContent=e.message}}
$('#logout').onclick=async()=>{await api('logout',{});location.reload()};try{user=await api('me');await refresh()}catch{login()}
