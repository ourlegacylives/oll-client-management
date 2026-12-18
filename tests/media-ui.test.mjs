import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Test the actual frontend functions using fake DOM controls. No live database.
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split("$('#logout').onclick=")[0];
function setup(){
  const els=new Map();
  const get=id=>{if(!els.has(id))els.set(id,{value:'',textContent:''});return els.get(id)};
  const form=get('#form');form.elements={namedItem:n=>get('input-'+n)};
  const context=vm.createContext({document:{querySelector:get,querySelectorAll:()=>[]},console});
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
