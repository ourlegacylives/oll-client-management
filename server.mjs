import {planTapeFile} from './tape-import.mjs';
import {validFileMetadata} from './public/tape-files.js';
import {TAPE_KINDS,BILLABLE_STATUSES,validTapeSeconds,tapeSeconds,estimateMedia} from './public/billing.js';
import {mediaKinds,statuses,validQuantity,planProgress,countOutcomes,unableStatus} from './media-progress.mjs';
import express from 'express'; import pg from 'pg'; import bcrypt from 'bcryptjs'; import session from 'express-session'; import connect from 'connect-pg-simple'; import crypto from 'node:crypto';
const {DATABASE_URL,SESSION_SECRET,ADMIN_EMAIL,ADMIN_PASSWORD,PORT=3000}=process.env;
if(!DATABASE_URL||!SESSION_SECRET||SESSION_SECRET.length<32) throw Error('Set DATABASE_URL and SESSION_SECRET (32+ characters)');
const db=new pg.Pool({connectionString:DATABASE_URL});
await db.query(`CREATE TABLE IF NOT EXISTS staff(id serial primary key,email text unique not null,password text not null,role text not null check(role in ('admin','staff'))); CREATE TABLE IF NOT EXISTS clients(id serial primary key,name text not null,email text default '',phone text default '',notes text default ''); CREATE TABLE IF NOT EXISTS orders(id serial primary key,client_id int references clients not null,received date default current_date,due date,nas text default '',notes text default '',total numeric(12,2) default 0,paid numeric(12,2) default 0,delivered boolean default false); CREATE TABLE IF NOT EXISTS media(id serial primary key,order_id int references orders not null,kind text not null,label text not null,status text not null default 'Received',notes text default ''); CREATE TABLE IF NOT EXISTS audit(id bigserial primary key,staff_id int,action text,created timestamptz default now());`);
await db.query(`CREATE TABLE IF NOT EXISTS rates (id int primary key check(id=1), photo numeric(12,2), tape_first numeric(12,2), tape_extra numeric(12,2), disc numeric(12,2), slide numeric(12,2)); INSERT INTO rates VALUES(1,.39,20,10,10,NULL) ON CONFLICT DO NOTHING; ALTER TABLE media ADD COLUMN IF NOT EXISTS minutes integer; ALTER TABLE media ADD COLUMN IF NOT EXISTS rate_first numeric(12,2); ALTER TABLE media ADD COLUMN IF NOT EXISTS rate_extra numeric(12,2); ALTER TABLE orders ADD COLUMN IF NOT EXISTS auto_price boolean NOT NULL DEFAULT false;`);
await db.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS board_stage text; ALTER TABLE media ADD COLUMN IF NOT EXISTS duration_seconds integer;`);
await db.query(`ALTER TABLE clients ADD COLUMN IF NOT EXISTS client_status text NOT NULL DEFAULT 'Current' CHECK (client_status IN ('Current','Finished'));`);
await db.query(`ALTER TABLE clients ADD COLUMN IF NOT EXISTS forever_email text NOT NULL DEFAULT ''; ALTER TABLE clients ADD COLUMN IF NOT EXISTS forever_status text NOT NULL DEFAULT 'Not set'; ALTER TABLE clients ADD COLUMN IF NOT EXISTS forever_link text NOT NULL DEFAULT ''; ALTER TABLE clients ADD COLUMN IF NOT EXISTS forever_notes text NOT NULL DEFAULT '';`);
await db.query(`BEGIN; CREATE TABLE IF NOT EXISTS payments(id bigserial primary key,order_id int NOT NULL REFERENCES orders(id),amount numeric(12,2) NOT NULL CHECK(amount>0),paid_on date,method text NOT NULL,reference text NOT NULL DEFAULT '',created timestamptz DEFAULT now(),voided boolean NOT NULL DEFAULT false); ALTER TABLE orders ADD COLUMN IF NOT EXISTS ledger_initialized boolean NOT NULL DEFAULT false; INSERT INTO payments(order_id,amount,method) SELECT id,paid,'Legacy balance' FROM orders WHERE NOT ledger_initialized AND paid>0; UPDATE orders SET ledger_initialized=true WHERE NOT ledger_initialized; COMMIT;`);
await db.query(`ALTER TABLE media ADD COLUMN IF NOT EXISTS unplanned boolean NOT NULL DEFAULT false; CREATE TABLE IF NOT EXISTS finished_formats(order_id int REFERENCES orders(id) ON DELETE CASCADE, kind text, PRIMARY KEY(order_id,kind));`);
await db.query(`ALTER TABLE clients ADD COLUMN IF NOT EXISTS nas_folder text; CREATE UNIQUE INDEX IF NOT EXISTS clients_nas_folder_unique ON clients(lower(nas_folder)) WHERE nas_folder IS NOT NULL; CREATE SEQUENCE IF NOT EXISTS digitizing_file_seq;`);
await db.query(`ALTER TABLE media ADD COLUMN IF NOT EXISTS source_key text; ALTER TABLE media ADD COLUMN IF NOT EXISTS source_size bigint; CREATE UNIQUE INDEX IF NOT EXISTS media_order_source_key_unique ON media(order_id,source_key) WHERE source_key IS NOT NULL;`);
const money=v=>v!==''&&v!=null&&/^\d{1,10}(\.\d{1,2})?$/.test(String(v))&&Number(v)>=0;
if(ADMIN_EMAIL&&ADMIN_PASSWORD&&ADMIN_PASSWORD.length>=12) await db.query('INSERT INTO staff(email,password,role) VALUES($1,$2,\'admin\') ON CONFLICT(email) DO NOTHING',[ADMIN_EMAIL.toLowerCase(),await bcrypt.hash(ADMIN_PASSWORD,12)]);
const app=express(); app.disable('x-powered-by'); if(process.env.HTTPS==='1') app.set('trust proxy',1); app.use(express.json({limit:'100kb'})); app.use(session({store:new (connect(session))({pool:db,createTableIfMissing:true}),secret:SESSION_SECRET,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'strict',secure:process.env.HTTPS==='1',maxAge:8*3600000}}));
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(!['GET','HEAD'].includes(req.method)&&req.get('x-oll-request')!=='1')return res.sendStatus(403);next()});
const wrap=f=>(req,res,next)=>Promise.resolve(f(req,res)).catch(next); const attempts=new Map();
app.post('/api/login',wrap(async(req,res)=>{const key=req.ip;const a=attempts.get(key)||{n:0,t:Date.now()};if(Date.now()-a.t>900000){a.n=0;a.t=Date.now()}if(++a.n>20)return res.status(429).json({error:'Try again later'});attempts.set(key,a);const {rows:[u]}=await db.query('SELECT * FROM staff WHERE email=$1',[String(req.body.email||'').toLowerCase()]);if(!u||!await bcrypt.compare(String(req.body.password||''),u.password))return res.status(401).json({error:'Invalid credentials'});await new Promise((ok,no)=>req.session.regenerate(e=>e?no(e):ok()));req.session.user={id:u.id,email:u.email,role:u.role};res.json(req.session.user)}));
app.use('/api',(req,res,next)=>req.session.user?next():res.sendStatus(401));const admin=(req,res,next)=>req.session.user.role==='admin'?next():res.sendStatus(403);const log=(req,a)=>db.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[req.session.user.id,a]);
app.get('/api/me',(q,r)=>r.json(q.session.user));app.post('/api/logout',(q,r)=>q.session.destroy(()=>r.json({ok:true})));
app.get('/api/digitizing/clients',wrap(async(q,r)=>{r.json((await db.query('SELECT id,name,client_status,nas_folder FROM clients ORDER BY name,id')).rows)}));
app.post('/api/digitizing/name',wrap(async(q,r)=>{const id=Number(q.body.id),kind=q.body.kind;if(!Number.isSafeInteger(id)||id<1||!['VHS','VHS-C','Hi8','Video8','MiniDV','Tape','DVD','CD','Tape','Disc'].includes(kind))return r.sendStatus(400);const {rows:[c]}=await db.query("SELECT id,name,nas_folder,nextval('digitizing_file_seq') AS seq FROM clients WHERE id=$1",[id]);if(!c)return r.sendStatus(404);r.json(c)}));
app.post('/api/clients/:id/nas-folder',admin,wrap(async(q,r)=>{const folder=String(q.body.nas_folder||'').trim();if(folder&&(!/^[\p{L}\p{N} _.,()-]{1,120}$/u.test(folder)||folder.endsWith('.')||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(folder)||folder==='.'||folder==='..'))return r.status(400).json({error:'Enter a single valid folder name, not a path'});try{const result=await db.query('UPDATE clients SET nas_folder=$1 WHERE id=$2',[folder||null,q.params.id]);if(!result.rowCount)return r.sendStatus(404)}catch(e){if(e.code==='23505')return r.status(409).json({error:'Folder already assigned to another client'});throw e}await log(q,'Updated NAS folder for client '+q.params.id);r.json({ok:true})}));
app.get('/api/data',wrap(async(q,r)=>{const is=q.session.user.role==='admin';const clients=(await db.query(is?'SELECT * FROM clients ORDER BY name':'SELECT id,name,client_status FROM clients ORDER BY name')).rows;const orders=(await db.query(is?'SELECT * FROM orders ORDER BY id DESC':'SELECT id,client_id,received,due,delivered,board_stage FROM orders ORDER BY id DESC')).rows;const media=(await db.query(is?'SELECT * FROM media ORDER BY id':'SELECT id,order_id,kind,label,status,notes,minutes,duration_seconds,unplanned,source_key,source_size FROM media ORDER BY id')).rows;const finished=(await db.query("SELECT * FROM finished_formats")).rows;r.json({clients,orders,media,finished})}));
app.get('/api/rates',admin,wrap(async(q,r)=>r.json((await db.query('SELECT * FROM rates WHERE id=1')).rows[0])));
app.post('/api/rates',admin,wrap(async(q,r)=>{const keys=['photo','tape_first','tape_extra','disc','slide'];const vals=keys.map(k=>q.body[k]===''||q.body[k]==null?null:Number(q.body[k]));if(vals.some(v=>v!==null&&(!Number.isFinite(v)||v<0||v>999999)))return r.sendStatus(400);await db.query('UPDATE rates SET photo=$1,tape_first=$2,tape_extra=$3,disc=$4,slide=$5 WHERE id=1',vals);await log(q,'Updated rates');r.json({ok:true})}));
app.post('/api/orders/:id/price',admin,wrap(async(q,r)=>{
  const tx=await db.connect();
  try{
    await tx.query('BEGIN');
    const {rows:[o]}=await tx.query('SELECT id,delivered FROM orders WHERE id=$1 FOR UPDATE',[q.params.id]);
    if(!o||o.delivered){await tx.query('ROLLBACK');return r.status(400).json({error:'Order unavailable or finalized'})}
    const {rows:ms}=await tx.query('SELECT kind,status,rate_first,rate_extra,minutes,duration_seconds FROM media WHERE order_id=$1 ORDER BY id FOR UPDATE',[o.id]);
    const v=estimateMedia(ms);
    if(v.missing){await tx.query('ROLLBACK');return r.status(400).json({error:'Some items lack rates or tape lengths. Enter the missing information or use a manual order total.'})}
    if(!Number.isFinite(v.total)||v.total>9999999999.99){await tx.query('ROLLBACK');return r.status(400).json({error:'Calculated total is too large.'})}
    await tx.query('UPDATE orders SET total=$1 WHERE id=$2',[v.total.toFixed(2),o.id]);
    await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,'Calculated order price '+o.id+' (10-minute tape grace)']);
    await tx.query('COMMIT');r.json({ok:true,total:v.total});
  }catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}
}));
app.post('/api/orders/:id/tape-files',wrap(async(q,r)=>{
  const id=Number(q.params.id),files=q.body.files,newOnly=q.body.newOnly===true;
  if(!Number.isSafeInteger(id)||id<1||!Array.isArray(files)||!files.length||files.length>100||files.some(f=>!validFileMetadata(f)))
    return r.status(400).json({error:'Choose valid video files with readable durations (up to 100 per request).'});
  if(newOnly&&q.session.user.role!=='admin')return r.sendStatus(403);
  const tx=await db.connect();
  try {
    await tx.query('BEGIN');
    const {rows:[o]}=await tx.query('SELECT id,delivered FROM orders WHERE id=$1 FOR UPDATE',[id]);
    if(!o||o.delivered){await tx.query('ROLLBACK');return r.status(409).json({error:'Order unavailable or completed.'})}
    const {rows:ms}=await tx.query('SELECT * FROM media WHERE order_id=$1 ORDER BY id FOR UPDATE',[id]);
    const {rows:[rates]}=await tx.query('SELECT tape_first,tape_extra FROM rates WHERE id=1');
    const results=[];
    for(const file of files){
      const {action,...outcome}=planTapeFile(ms,file,{newOnly});results.push(outcome);
      if(!action)continue;
      const a=action,minutes=Math.max(1,Math.floor(a.duration_seconds/60));
      let saved;
      if(a.mediaId!=null){
        const {rows:[row]}=await tx.query(`UPDATE media SET kind=$1,label=$2,status=$3,duration_seconds=$4,minutes=$5,source_key=$6,source_size=$7,rate_first=coalesce(rate_first,$10),rate_extra=coalesce(rate_extra,$11)
          WHERE id=$8 AND order_id=$9 RETURNING *`,[a.kind,a.label,a.status,a.duration_seconds,minutes,a.source_key,a.source_size,a.mediaId,id,rates?.tape_first??null,rates?.tape_extra??null]);
        saved=row;const index=ms.findIndex(m=>m.id===a.mediaId);ms[index]=row;
      }else{
        const {rows:[row]}=await tx.query(`INSERT INTO media(order_id,kind,label,status,duration_seconds,minutes,source_key,source_size,rate_first,rate_extra,unplanned)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) RETURNING *`,[id,a.kind,a.label,a.status,a.duration_seconds,minutes,a.source_key,a.source_size,rates?.tape_first??null,rates?.tape_extra??null]);
        saved=row;ms.push(row);
      }
      outcome.media_id=saved.id;
      await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,`Order ${id}: imported tape #${saved.id} (${a.kind}) — ${a.duration_seconds} seconds — ${a.label}`]);
    }
    await tx.query('COMMIT');r.json({results});
  }catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}
}));
app.post('/api/orders/:id/tape-lengths',wrap(async(q,r)=>{
  const id=Number(q.params.id),changes=q.body.changes;
  if(!Number.isSafeInteger(id)||id<1||!Array.isArray(changes)||changes.length>1000||
    changes.some(c=>!c||!Number.isSafeInteger(c.id)||c.id<1||
      !(c.seconds===null||validTapeSeconds(c.seconds))||!(c.expected_seconds===null||validTapeSeconds(c.expected_seconds)))||
    new Set(changes.map(c=>c.id)).size!==changes.length)
    return r.status(400).json({error:'Enter valid tape lengths.'});
  const tx=await db.connect();
  try{
    await tx.query('BEGIN');
    const {rows:[o]}=await tx.query('SELECT id,delivered FROM orders WHERE id=$1 FOR UPDATE',[id]);
    if(!o||o.delivered){await tx.query('ROLLBACK');return r.status(409).json({error:'Order unavailable or completed.'})}
    if(changes.length){
      const {rows:ms}=await tx.query('SELECT id,kind,status,minutes,duration_seconds FROM media WHERE order_id=$1 AND id=ANY($2::int[]) ORDER BY id FOR UPDATE',[id,changes.map(c=>c.id)]);
      const map=new Map(ms.map(m=>[m.id,m]));
      for(const c of changes){
        const m=map.get(c.id);
        if(!m||!TAPE_KINDS.includes(m.kind)||!BILLABLE_STATUSES.includes(m.status)||tapeSeconds(m)!==c.expected_seconds){
          await tx.query('ROLLBACK');return r.status(409).json({error:'Tape records changed on another computer. Refresh the order before saving lengths.'});
        }
      }
      for(const c of changes){
        if(c.seconds===c.expected_seconds)continue;
        await tx.query('UPDATE media SET duration_seconds=$1,minutes=$2 WHERE id=$3',[c.seconds,c.seconds==null?null:Math.max(1,Math.floor(c.seconds/60)),c.id]);
        await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,`Order ${id}: tape #${c.id} duration ${c.expected_seconds??'unknown'} → ${c.seconds??'unknown'} seconds`]);
      }
    }
    await tx.query('COMMIT');r.json({ok:true});
  }catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}
}));
app.post('/api/clients',admin,wrap(async(q,r)=>{const b=q.body;if(!String(b.name||'').trim())return r.status(400).json({error:'Name required'});const {rows}=await db.query('INSERT INTO clients(name,email,phone,notes) VALUES($1,$2,$3,$4) RETURNING id',[b.name,b.email||'',b.phone||'',b.notes||'']);await log(q,'Created client '+rows[0].id);r.json(rows[0])}));
app.post('/api/clients/:id/edit',admin,wrap(async(q,r)=>{const id=Number(q.params.id),b=q.body; if(!Number.isSafeInteger(id)||id<1)return r.sendStatus(400);const fields=['name','email','phone','notes'];if(fields.some(k=>typeof b[k]!=='string'))return r.status(400).json({error:'Please enter valid client details.'});const [name,email,phone,notes]=fields.map(k=>b[k].trim());if(!name||name.length>200||email.length>320||phone.length>80||notes.length>8000)return r.status(400).json({error:'Enter a name and keep contact details within the allowed length.'});const result=await db.query('UPDATE clients SET name=$1,email=$2,phone=$3,notes=$4 WHERE id=$5',[name,email,phone,notes,id]);if(!result.rowCount)return r.sendStatus(404);await log(q,'Edited client '+id);r.json({ok:true})}));
app.post('/api/clients/:id/status',admin,wrap(async(q,r)=>{const id=Number(q.params.id),status=q.body.status;if(!Number.isSafeInteger(id)||id<1||!['Current','Finished'].includes(status))return r.sendStatus(400);const result=await db.query('UPDATE clients SET client_status=$1 WHERE id=$2',[status,id]);if(!result.rowCount)return r.sendStatus(404);await log(q,'Set client '+id+' status to '+status);r.json({ok:true})}));
app.post('/api/clients/:id/forever',admin,wrap(async(q,r)=>{const b=q.body;const email=String(b.forever_email||'').trim(),status=String(b.forever_status||'Not set'),link=String(b.forever_link||'').trim(),notes=String(b.forever_notes||'');if(!['Not set','Account needed','Account ready','Delivered'].includes(status)||email.length>320||link.length>2048||notes.length>4000)return r.sendStatus(400);if(link){try{const u=new URL(link);if(u.protocol!=='https:'||!(u.hostname==='forever.com'||u.hostname.endsWith('.forever.com'))||u.username||u.password)return r.status(400).json({error:'Use an HTTPS forever.com link'});}catch{return r.status(400).json({error:'Invalid delivery link'})}}const result=await db.query('UPDATE clients SET forever_email=$1,forever_status=$2,forever_link=$3,forever_notes=$4 WHERE id=$5',[email,status,link,notes,q.params.id]);if(!result.rowCount)return r.sendStatus(404);await log(q,'Updated FOREVER account for client '+q.params.id);r.json({ok:true})}));
app.post('/api/orders',admin,wrap(async(q,r)=>{const b=q.body;if(!money(b.total||0))return r.sendStatus(400);const {rows}=await db.query('INSERT INTO orders(client_id,due,nas,notes,total,paid,ledger_initialized) VALUES($1,$2,$3,$4,$5,$6,true) RETURNING id',[b.client_id,b.due||null,b.nas||'',b.notes||'',b.total||0,0]);await log(q,'Created order '+rows[0].id);r.json(rows[0])}));
app.post('/api/orders/:id',admin,wrap(async(q,r)=>{const b=q.body;if(!money(b.total||0))return r.sendStatus(400);await db.query('UPDATE orders SET due=$1,nas=$2,notes=$3,total=$4,paid=paid+($5::numeric*0),delivered=$6,board_stage=CASE WHEN $6 THEN \'Completed\' WHEN delivered THEN NULL ELSE board_stage END WHERE id=$7',[b.due||null,b.nas||'',b.notes||'',b.total||0,0,!!b.delivered,q.params.id]);await log(q,'Updated order '+q.params.id);r.json({ok:true})}));
app.post('/api/media',admin,(q,r)=>r.status(410).json({error:'Use Log items on the order instead.'}));
app.post('/api/orders/:id/progress',wrap(async(q,r)=>{
  const id=Number(q.params.id), {kind,mode,count,unable_count,expected,expected_unable}=q.body;
  if(!Number.isSafeInteger(id)||id<1||!mediaKinds.includes(kind)||!['add','set'].includes(mode)||!validQuantity(count)||(unable_count!==undefined&&!validQuantity(unable_count)))
    return r.status(400).json({error:'Enter whole quantities from 0 to 10,000.'});
  if(mode==='set'&&q.session.user.role!=='admin')return r.sendStatus(403);
  const tx=await db.connect();
  try {
    await tx.query('BEGIN');
    const {rows:[o]}=await tx.query('SELECT id,delivered FROM orders WHERE id=$1 FOR UPDATE',[id]);
    if(!o||o.delivered){await tx.query('ROLLBACK');return r.status(409).json({error:'Order unavailable or completed'})}
    // Exact format matching preserves any existing generic Tape or CD/DVD rows.
    const {rows:ms}=await tx.query('SELECT id,status,source_key FROM media WHERE order_id=$1 AND kind=$2 ORDER BY id FOR UPDATE',[id,kind]);
    const before=countOutcomes(ms);
    let plan;
    try {
      plan=planProgress(ms,{
        mode,count:Number(count),
        unableCount:unable_count===undefined?(mode==='set'?before.unable:0):Number(unable_count),
        expected:Number(expected),
        expectedUnable:unable_count===undefined?before.unable:Number(expected_unable),
        isAdmin:q.session.user.role==='admin'
      });
    } catch(e) {await tx.query('ROLLBACK');return r.status(409).json({error:e.message})}
    for(const {status,count:quantity} of plan.inserts){
      await tx.query(`INSERT INTO media(order_id,kind,label,status,rate_first,rate_extra,unplanned)
        SELECT $1,$2,$2||' (logged)',$4,
        CASE WHEN $2 IN ('VHS','VHS-C','Hi8','Video8','MiniDV','Tape') THEN tape_first WHEN $2 IN ('DVD','CD','Audio disc','Video disc','Data disc') THEN disc WHEN $2='Photo' THEN photo WHEN $2='Slide' THEN slide END,
        CASE WHEN $2 IN ('VHS','VHS-C','Hi8','Video8','MiniDV','Tape') THEN tape_extra END,true
        FROM generate_series(1,$3::int) CROSS JOIN rates WHERE rates.id=1`,[id,kind,quantity,status]);
    }
    for(const status of ['Received','Digitized',unableStatus]){
      const ids=plan.updates.filter(m=>m.status===status).map(m=>m.id);
      if(ids.length)await tx.query('UPDATE media SET status=$1 WHERE id=ANY($2::int[])',[status,ids]);
    }
    if(plan.updates.length||plan.inserts.length){
      await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,`Order ${id}: ${kind} — digitized ${before.done} → ${plan.target.done}; unable ${before.unable} → ${plan.target.unable}`]);
    }
    await tx.query('COMMIT');r.json({ok:true});
  } catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}
}));
app.post('/api/orders/:id/format-finished',wrap(async(q,r)=>{const id=Number(q.params.id),k=q.body.kind;if(!mediaKinds.includes(k))return r.sendStatus(400);const tx=await db.connect();try{await tx.query('BEGIN');const {rows:[o]}=await tx.query('SELECT delivered FROM orders WHERE id=$1 FOR UPDATE',[id]);if(!o||o.delivered){await tx.query('ROLLBACK');return r.sendStatus(409)}if(q.body.finished===true)await tx.query('INSERT INTO finished_formats VALUES($1,$2) ON CONFLICT DO NOTHING',[id,k]);else await tx.query('DELETE FROM finished_formats WHERE order_id=$1 AND kind=$2',[id,k]);await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,`Order ${id}: ${k} ${q.body.finished===true?'finished':'reopened'}`]);await tx.query('COMMIT');r.json({ok:true})}catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}}));
app.post('/api/media/:id',wrap(async(q,r)=>{
  if(!statuses.includes(q.body.status))return r.sendStatus(400);
  // Preserve saved second-precision lengths during status/note updates.
  // The minutes option remains compatible with older clients.
  const hasMinutes=Object.prototype.hasOwnProperty.call(q.body,'minutes');
  const m=q.body.minutes===''||q.body.minutes==null?null:Number(q.body.minutes);
  if(hasMinutes&&m!==null&&(!Number.isInteger(m)||m<1||m>100000))return r.sendStatus(400);
  const id=Number(q.params.id);
  if(!Number.isSafeInteger(id)||id<1)return r.sendStatus(400);
  const tx=await db.connect();
  try{
    await tx.query('BEGIN');
    const {rows:[ref]}=await tx.query('SELECT order_id FROM media WHERE id=$1',[id]);
    if(!ref){await tx.query('ROLLBACK');return r.sendStatus(404)}
    const {rows:[o]}=await tx.query('SELECT delivered FROM orders WHERE id=$1 FOR UPDATE',[ref.order_id]);
    if(!o||o.delivered){await tx.query('ROLLBACK');return r.status(409).json({error:'Order unavailable or completed.'})}
    const {rows:[media]}=await tx.query('SELECT kind,label FROM media WHERE id=$1 AND order_id=$2 FOR UPDATE',[id,ref.order_id]);
    if(!media){await tx.query('ROLLBACK');return r.sendStatus(404)}
    const kind=q.body.kind;
    if(kind!==undefined&&(!TAPE_KINDS.includes(media.kind)||!TAPE_KINDS.includes(kind))){await tx.query('ROLLBACK');return r.status(400).json({error:'Choose a valid tape format.'})}
    const label=kind&&[media.kind,media.kind+' (logged)'].includes(media.label)?kind+' (logged)':media.label;
    const v=await tx.query('UPDATE media SET status=$1,notes=$2,minutes=CASE WHEN $4 THEN $5::integer ELSE minutes END,duration_seconds=CASE WHEN $4 THEN $5::integer*60 ELSE duration_seconds END,kind=coalesce($6,kind),label=$7 WHERE id=$3',[q.body.status,q.body.notes||'',id,hasMinutes,m,kind??null,label]);
    if(!v.rowCount){await tx.query('ROLLBACK');return r.sendStatus(404)}
    await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,'Updated media '+id+' '+q.body.status]);
    await tx.query('COMMIT');r.json({ok:true});
  }catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}
}));
const stages=['Received','Digitizing','Processing','Quality review','Ready for delivery','Completed'];
app.post('/api/orders/:id/stage',wrap(async(q,r)=>{const stage=q.body.stage;if(!stages.includes(stage))return r.sendStatus(400);if(stage==='Completed'&&q.session.user.role!=='admin')return r.sendStatus(403);const result=await db.query(`UPDATE orders SET board_stage=$1, delivered=($1='Completed') WHERE id=$2 AND ($3 OR NOT delivered)`,[stage,q.params.id,q.session.user.role==='admin']);if(!result.rowCount)return r.sendStatus(409);await log(q,'Moved order '+q.params.id+' to '+stage);r.json({ok:true})}));
for(const type of ['clients','orders'])app.post('/api/'+type+'/:id/delete',admin,wrap(async(q,r)=>{const id=Number(q.params.id);if(!Number.isSafeInteger(id)||id<1||q.body.confirm!==true)return r.sendStatus(400);const tx=await db.connect();try{await tx.query('BEGIN');const found=await tx.query(`SELECT id FROM ${type} WHERE id=$1 FOR UPDATE`,[id]);if(!found.rowCount){await tx.query('ROLLBACK');return r.sendStatus(404)}if(type==='clients'){await tx.query('SELECT id FROM orders WHERE client_id=$1 FOR UPDATE',[id]);const pay=await tx.query('SELECT 1 FROM payments JOIN orders ON orders.id=payments.order_id WHERE client_id=$1 LIMIT 1',[id]);if(pay.rowCount){await tx.query('ROLLBACK');return r.status(409).json({error:'Client has payment history and cannot be deleted.'})}await tx.query('DELETE FROM media WHERE order_id IN (SELECT id FROM orders WHERE client_id=$1)',[id]);await tx.query('DELETE FROM orders WHERE client_id=$1',[id]);}else {const pay=await tx.query('SELECT 1 FROM payments WHERE order_id=$1 LIMIT 1',[id]);if(pay.rowCount){await tx.query('ROLLBACK');return r.status(409).json({error:'Order has payment history and cannot be deleted.'})}await tx.query('DELETE FROM media WHERE order_id=$1',[id]);}await tx.query(`DELETE FROM ${type} WHERE id=$1`,[id]);await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,'Deleted '+type+' #'+id]);await tx.query('COMMIT');r.json({ok:true})}catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}}));
app.get('/api/finances',admin,wrap(async(q,r)=>r.json((await db.query('SELECT payments.*,orders.client_id FROM payments JOIN orders ON orders.id=payments.order_id ORDER BY paid_on DESC NULLS LAST,id DESC')).rows)));
app.post('/api/orders/:id/payment',admin,wrap(async(q,r)=>{const b=q.body;if(!money(b.amount)||Number(b.amount)<=0||!/^\d{4}-\d{2}-\d{2}$/.test(b.paid_on||'')||!['Cash','Check','Card','Bank transfer','Other'].includes(b.method))return r.status(400).json({error:'Enter a valid amount, date and method'});const tx=await db.connect();try{await tx.query('BEGIN');const o=await tx.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE',[q.params.id]);if(!o.rowCount){await tx.query('ROLLBACK');return r.sendStatus(404)}await tx.query('INSERT INTO payments(order_id,amount,paid_on,method,reference) VALUES($1,$2,$3,$4,$5)',[q.params.id,b.amount,b.paid_on,b.method,String(b.reference||'').slice(0,500)]);await tx.query('UPDATE orders SET paid=paid+$1 WHERE id=$2',[b.amount,q.params.id]);await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,'Recorded payment for order '+q.params.id]);await tx.query('COMMIT');r.json({ok:true})}catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}}));
app.post('/api/payments/:id/void',admin,wrap(async(q,r)=>{const tx=await db.connect();try{await tx.query('BEGIN');const {rows:[p]}=await tx.query('SELECT * FROM payments WHERE id=$1',[q.params.id]);if(!p){await tx.query('ROLLBACK');return r.sendStatus(404)}await tx.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE',[p.order_id]);const v=await tx.query('UPDATE payments SET voided=true WHERE id=$1 AND NOT voided RETURNING amount',[p.id]);if(v.rowCount){await tx.query('UPDATE orders SET paid=paid-$1 WHERE id=$2',[p.amount,p.order_id]);await tx.query('INSERT INTO audit(staff_id,action) VALUES($1,$2)',[q.session.user.id,'Voided payment '+p.id])}await tx.query('COMMIT');r.json({ok:true})}catch(e){await tx.query('ROLLBACK');throw e}finally{tx.release()}}));
app.post('/api/staff',admin,wrap(async(q,r)=>{const b=q.body;if(!b.email||String(b.password||'').length<8||!['admin','staff'].includes(b.role))return r.status(400).json({error:'Email, role and password of at least 8 characters required'});await db.query('INSERT INTO staff(email,password,role) VALUES($1,$2,$3)',[b.email.toLowerCase(),await bcrypt.hash(b.password,12),b.role]);await log(q,'Created staff account');r.json({ok:true})}));
app.get('/api/audit',admin,wrap(async(q,r)=>r.json((await db.query('SELECT audit.*,staff.email FROM audit LEFT JOIN staff ON staff.id=audit.staff_id ORDER BY audit.id DESC LIMIT 200')).rows)));
app.use(express.static('public'));app.use((e,q,r,n)=>{console.error(e.message);r.status(500).json({error:'Request failed. Check server logs.'})});app.listen(PORT,()=>console.log('OLL listening on '+PORT));
