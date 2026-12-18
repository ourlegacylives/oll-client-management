import test from 'node:test';
import assert from 'node:assert/strict';
import {planProgress,countOutcomes,validQuantity,mediaKinds,unableStatus,successfulStatuses} from '../media-progress.mjs';

const rows=(...statuses)=>statuses.map((status,i)=>({id:i+1,status}));
const apply=(ms,plan)=>{
  const map=new Map(plan.updates.map(m=>[m.id,m.status]));
  let next=ms.length+1;
  return [...ms.map(m=>({...m,status:map.get(m.id)||m.status})),...plan.inserts.flatMap(m=>Array.from({length:m.count},()=>({id:next++,status:m.status})))];
};
const plan=(ms,overrides)=>planProgress(ms,{mode:'add',count:0,unableCount:0,isAdmin:true,...overrides});
test('new order: separate quantities, no starting inventory needed',()=>{
  const p=plan([],{count:3,unableCount:2});
  assert.deepEqual(p.inserts,[{status:'Digitized',count:3},{status:unableStatus,count:2}]);
  assert.deepEqual(countOutcomes(apply([],p)),{done:3,unable:2});
});
test('reuses pending records once and creates only the remainder',()=>{
  const ms=rows('Received','Digitizing','Received','Issue','Ready');
  const p=plan(ms,{count:2,unableCount:2});
  const result=apply(ms,p);
  assert.deepEqual(countOutcomes(result),{done:3,unable:2});
  assert.equal(result.length,6);
  assert.equal(result[3].status,'Issue');
  assert.equal(result[4].status,'Ready');
  assert.equal(new Set(p.updates.map(x=>x.id)).size,p.updates.length);
});
test('admin can correct digitized to unable without creating extra records',()=>{
  const ms=rows('Digitized','Digitized','Ready',unableStatus);
  const p=plan(ms,{mode:'set',count:2,unableCount:2,expected:3,expectedUnable:1});
  assert.deepEqual(countOutcomes(apply(ms,p)),{done:2,unable:2});
  assert.equal(p.inserts.length,0);
});
test('admin can correct unable to digitized without creating extra records',()=>{
  const ms=rows('Digitized',unableStatus,unableStatus,'Received');
  const p=plan(ms,{mode:'set',count:3,unableCount:0,expected:1,expectedUnable:2});
  assert.deepEqual(countOutcomes(apply(ms,p)),{done:3,unable:0});
  assert.equal(p.inserts.length,0);
});
test('staff cannot replace totals; administrator cannot undo reviewed work',()=>{
  const ms=rows('Processing','Quality review','Ready');
  assert.throws(()=>plan(ms,{mode:'set',count:3,unableCount:0,expected:3,expectedUnable:0,isAdmin:false}),/administrators/);
  assert.throws(()=>plan(ms,{mode:'set',count:2,unableCount:1,expected:3,expectedUnable:0}),/reviewed/);
});
test('stale failed or successful counts reject replacement',()=>{
  const ms=rows('Digitized',unableStatus);
  assert.throws(()=>plan(ms,{mode:'set',count:1,unableCount:1,expected:0,expectedUnable:1}),/another computer/);
  assert.throws(()=>plan(ms,{mode:'set',count:1,unableCount:1,expected:1,expectedUnable:0}),/another computer/);
});
test('zero entries are a no-op; previously logged failures do not become successes',()=>{
  const ms=rows('Digitized',unableStatus,'Issue');
  const p=plan(ms,{});
  assert.deepEqual(p.updates,[]);assert.deepEqual(p.inserts,[]);
  const next=plan(ms,{count:1});assert.equal(next.inserts[0].count,1);
});
test('input validation rejects noninteger/negative/missing/excess values',()=>{
  for(const x of [null,undefined,'',false,[],{},'1.5','-1',-1,10001,Infinity,NaN])assert.equal(validQuantity(x),false);
  for(const x of [0,10000,'0',' 4 ',12])assert.equal(validQuantity(x),true);
});
test('failure is not a billable successful status; media format keys remain distinct',()=>{
  assert.equal(successfulStatuses.includes(unableStatus),false);
  for(const key of ['VHS','VHS-C','Video8','Hi8','MiniDV','Tape','Photo','Slide','Audio disc','Video disc','Data disc','CD','DVD','Other'])assert(mediaKinds.includes(key));
  assert.equal(new Set(mediaKinds).size,mediaKinds.length);
});
