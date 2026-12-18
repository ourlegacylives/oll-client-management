import test from 'node:test';
import assert from 'node:assert/strict';
import {billableTapeHours,tapeSeconds,estimateMedia,durationFromParts,formatDuration} from '../public/billing.js';

const t=(seconds,kind='VHS',overrides={})=>({kind,status:'Digitized',rate_first:'20.00',rate_extra:'10.00',duration_seconds:seconds,...overrides});
test('exact whole-minute grace boundaries: next hour starts at :11:00',()=>{
  for(const [seconds,hours] of [[1,1],[600,1],[3599,1],[3600,1],[4200,1],[4259,1],[4260,2],[7200,2],[7800,2],[7859,2],[7860,3],[11459,3],[11460,4]])
    assert.equal(billableTapeHours(seconds),hours,`${formatDuration(seconds)}`);
});
test('known and failed media are calculated separately with no combined rounding',()=>{
  const twoShortTapes=[t(4259),t(4259,'Hi8')];
  assert.deepEqual(estimateMedia(twoShortTapes),{total:40,missing:0});
  const mixed=[t(4259),t(4260),t(7860,'MiniDV'),t(null,'Tape',{status:'Unable to digitize'}),{kind:'Photo',status:'Ready',rate_first:'0.39'},{kind:'Audio disc',status:'Digitized',rate_first:'10.00'}];
  assert.deepEqual(estimateMedia(mixed),{total:100.39,missing:0});
});
test('old whole-minute records survive and seconds take precedence',()=>{
  assert.equal(tapeSeconds({minutes:70}),4200);
  assert.equal(tapeSeconds({minutes:71,duration_seconds:4259}),4259);
  assert.deepEqual(estimateMedia([t(null,'VHS',{minutes:70}),t(null,'Hi8',{minutes:71})]),{total:50,missing:0});
});
test('unknown duration or rates block price calculation; failed tapes need no duration',()=>{
  assert.deepEqual(estimateMedia([t(null),t(4260,'Hi8',{rate_extra:null}),t(null,'Tape',{rate_first:null,status:'Unable to digitize'})]),{total:0,missing:2});
});
test('duration input handles blank and exact hours minutes seconds',()=>{
  assert.equal(durationFromParts('1','10','59'),4259);
  assert.equal(durationFromParts('1','11','0'),4260);
  assert.equal(durationFromParts('','35',''),2100);
  assert.equal(durationFromParts('','',''),null);
  for(const bad of [['0','0','0'],['1','60','0'],['1','10','60'],['-1','5','3'],['1.5','0','0'],['1e2','0','0']])
    assert.throws(()=>durationFromParts(...bad));
});
