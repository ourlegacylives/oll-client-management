import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as billing from '../public/billing.js';
import * as tapeFiles from '../public/tape-files.js';

// Test the actual frontend functions using fake DOM controls. No live database.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split("$('#logout').onclick=")[0].replace(/^import .*?;\n/gm,'');
function setup(){
  const els=new Map();
  const get=id=>{if(!els.has(id))els.set(id,{value:'',textContent:''});return els.get(id)};
  const form=get('#form');form.elements={namedItem:n=>get('input-'+n)};form.querySelector=get;form.querySelectorAll=()=>[];
  const context=vm.createContext({...billing,...tapeFiles,document:{querySelector:get,querySelectorAll:()=>[]},console});
  vm.runInContext(source,context);
  vm.runInContext(`user={role:'admin'};data={finished:[]};`,context);
  return {context,get,run:code=>vm.runInContext(code,context)};
}
test('per-format rendering keeps generic tape and specific VHS counts separate',()=>{
  const {run}=setup();
  const html=run(`bulk({id:1,delivered:false},[
    {kind:'VHS',status:'Digitized'},{kind:'Tape',status:'Digitized'},
    {kind:'Hi8',status:'Unable to digitize'}])`);
  assert.match(html,/data-kind="VHS" data-count="1" data-unable="0"/);
  assert.match(html,/data-kind="Tape" data-count="1" data-unable="0"/);
  assert.match(html,/data-kind="Hi8" data-count="0" data-unable="1"/);
  assert.match(html,/Tape \(unspecified\)/);
  for(const kind of ['VHS-C','Video8','MiniDV','Photo','Slide','Audio disc','Video disc','Data disc','CD','DVD','Other'])
    assert(html.includes('data-kind="'+kind+'"'));
});
test('log dialog submits both counts and supports admin correction',async()=>{
  const {run,get,context}=setup();
  run(`edit=(title,html,save)=>globalThis.dialog={title,html,save};api=(path,body)=>globalThis.request={path,body};logItems({dataset:{bulk:'10',kind:'VHS',count:'4',unable:'2'}})`);
  assert.match(context.dialog.html,/Successfully digitized/);
  assert.match(context.dialog.html,/Unable to digitize/);
  assert.match(context.dialog.html,/Correct existing totals/);
  await context.dialog.save({mode:'Add new quantities',count:'3',unable_count:'1'});
  assert.deepEqual(JSON.parse(JSON.stringify(context.request)),{path:'orders/10/progress',body:{kind:'VHS',mode:'add',count:'3',unable_count:'1',expected:4,expected_unable:2}});
  get('input-mode').value='Correct existing totals';get('input-mode').onchange();
  assert.equal(get('input-count').value,4);assert.equal(get('input-unable_count').value,2);
});
test('staff only see additive logging; delivered orders have no log buttons',()=>{
  const {run,context}=setup();
  run(`user.role='staff';edit=(title,html,save)=>globalThis.dialog={title,html,save};logItems({dataset:{bulk:'10',kind:'VHS',count:'0',unable:'0'}})`);
  assert(!context.dialog.html.includes('Correct existing totals'));
  assert(!run(`bulk({id:10,delivered:true},[])`).includes('data-bulk'));
});
test('failed tape with no duration or rate does not affect price or missing-rate warning',()=>{
  const {run}=setup();
  const estimate=run(`estimate([{kind:'VHS',status:'Digitized',minutes:90,rate_first:20,rate_extra:10},{kind:'Hi8',status:'Unable to digitize',minutes:null,rate_first:null}])`);
  assert.deepEqual(JSON.parse(JSON.stringify(estimate)),{total:30,missing:0});
});

test('tape summary identifies missing lengths and computes each grace period separately',()=>{
  const {run}=setup();
  const html=run(`tapeLengthPanel({id:1,delivered:false},[
    {id:1,kind:'VHS',status:'Digitized',duration_seconds:4259},
    {id:2,kind:'Hi8',status:'Digitized',duration_seconds:4260},
    {id:3,kind:'VHS-C',status:'Digitized'},
    {id:4,kind:'MiniDV',status:'Unable to digitize'}
  ])`);
  assert.match(html,/2 of 3 lengths recorded/);
  assert.match(html,/1 needed/);
  assert.match(html,/>3<\/b> billable hours/);
  assert.match(html,/Enter tape lengths/);
});
test('tape lengths dialog sends only changed quantities, with original duration for conflict detection',async()=>{
  const {run,context}=setup();
  run(`data={orders:[{id:1,delivered:false}],media:[
    {id:10,order_id:1,kind:'VHS',status:'Digitized',duration_seconds:4259},
    {id:11,order_id:1,kind:'Hi8',status:'Ready'},
    {id:12,order_id:1,kind:'MiniDV',status:'Unable to digitize'}]};
    edit=(title,html,save)=>globalThis.dialog={title,html,save};
    api=(path,body)=>globalThis.request={path,body};openTapeLengths(1)`);
  assert.match(context.dialog.html,/Tape #10/);
  assert.match(context.dialog.html,/Tape #11/);
  assert(!context.dialog.html.includes('Tape #12'));
  assert.match(context.dialog.html,/1:10:59/);
  assert.match(context.dialog.html,/Read length from video file/);
  assert.match(context.dialog.html,/type="file"[^>]+data-video-file/);
  await context.dialog.save({tape_10_0:'1',tape_10_1:'10',tape_10_2:'59',tape_11_0:'1',tape_11_1:'11',tape_11_2:'0'});
  assert.deepEqual(JSON.parse(JSON.stringify(context.request)),{
    path:'orders/1/tape-lengths',body:{changes:[{id:11,seconds:4260,expected_seconds:null}]}
  });
});
test('logging successful tapes opens lengths entry, but failure-only logging does not',()=>{
  const {run,context}=setup();
  run(`edit=(title,html,save,afterSave)=>globalThis.dialog={title,html,save,afterSave};openTapeLengths=id=>globalThis.opened=id;logItems({dataset:{bulk:'10',kind:'VHS',count:'0',unable:'0'}})`);
  context.dialog.afterSave({count:'0',unable_count:'1'});
  assert.equal(context.opened,undefined);
  context.dialog.afterSave({count:'1',unable_count:'0'});
  assert.equal(context.opened,'10');
});

test('file-first panel allows importing without first logging tape counts',()=>{
  const {run}=setup();
  const html=run(`tapeLengthPanel({id:1,delivered:false},[])`);
  assert.match(html,/Select tape files/);
  assert.match(html,/data-tape-input="1"[^>]*multiple/);
  assert.match(html,/No video is uploaded/);
  assert(!run(`tapeLengthPanel({id:1,delivered:true},[])`).includes('Select tape files'));
});
test('batch import automatically sends only measured metadata and displays outcomes',async()=>{
  const {run,context,get}=setup();
  get('#modal').showModal=()=>{};
  get('#modal').close=()=>{};
  run(`data={orders:[{id:1,client_id:2,delivered:false}],media:[]};
    measureVideoFile=async f=>{if(f.bad)throw Error('Unreadable');return f.duration};
    api=async (path,body)=>{globalThis.request={path,body};return {results:body.files.map(f=>({...f,status:'logged',kind:inferTapeKind(f.name),message:'New tape logged.'}))}};
    refresh=async()=>{};
    globalThis.finished=importTapeFiles(1,[{name:'Family_VHS_1.mp4',size:1000,duration:4259.9,secret:'video bytes'},{name:'Family_Hi8_2.mp4',size:4000,duration:4260.4},{name:'broken.mp4',size:20,bad:true}]);`);
  await context.finished;
  assert.deepEqual(JSON.parse(JSON.stringify(context.request)),{path:'orders/1/tape-files',body:{files:[{name:'Family_VHS_1.mp4',size:1000,seconds:4259},{name:'Family_Hi8_2.mp4',size:4000,seconds:4260}],newOnly:false}});
  assert.match(get('#import-progress-text').textContent,/2 logged · 0 already logged · 1 need attention/);
  assert.match(get('#import-results').innerHTML,/Family_VHS_1.mp4/);
  assert.match(get('#import-results').innerHTML,/1:10:59/);
  assert.match(get('#import-results').innerHTML,/1:11:00/);
  assert.match(get('#import-results').innerHTML,/Unreadable/);
});
