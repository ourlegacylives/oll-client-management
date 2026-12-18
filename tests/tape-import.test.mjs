import test from 'node:test';
import assert from 'node:assert/strict';
import {inferTapeKind,validFileMetadata,filenameKey} from '../public/tape-files.js';
import {planTapeFile} from '../tape-import.mjs';
import {estimateMedia} from '../public/billing.js';
import {planProgress} from '../media-progress.mjs';

const f=(name='Family_VHS_123.mp4',seconds=4259,size=100000)=>({name,seconds,size});
const placeholder=(id,kind,status='Digitized',overrides={})=>({id,kind,status,label:kind+' (logged)',duration_seconds:null,minutes:null,rate_first:20,rate_extra:10,...overrides});

test('format inference recognizes actual suite names and does not confuse VHS-C with VHS',()=>{
  for(const [name,kind] of [
    ['Smith_VHS_123.mp4','VHS'],['Smith_VHS-C_123.mp4','VHS-C'],['Name_VHSC_2.mp4','VHS-C'],
    ['Name_Hi8_2-mp4-processed.mp4','Hi8'],['Family video 8.mov','Video8'],
    ['Name_Mini-DV_2.mp4','MiniDV'],['Family_123.mp4','Tape'],['VHS and Hi8.mp4','Tape']
  ])assert.equal(inferTapeKind(name),kind,name);
});
test('new import auto logs filename, length and kind, without a starting count',()=>{
  const a=planTapeFile([],f());
  assert.equal(a.status,'logged');
  assert.equal(a.action.mediaId,null);
  assert.equal(a.action.label,'Family_VHS_123.mp4');
  assert.equal(a.action.duration_seconds,4259);
  assert.equal(a.kind,'VHS');assert.equal(a.action.status,'Digitized');
  assert.deepEqual(estimateMedia([{...a.action,rate_first:20,rate_extra:10}]),{total:20,missing:0});
});
test('whole-minute cutoff retained for file-derived duration',()=>{
  const a=planTapeFile([],f('Family_VHS_2.mp4',4260));
  assert.deepEqual(estimateMedia([{...a.action,rate_first:20,rate_extra:10}]),{total:30,missing:0});
});
test('same filename, case-insensitively, cannot be logged twice; changed metadata needs review',()=>{
  const item={id:1,...planTapeFile([],f()).action};
  assert.equal(planTapeFile([item],f('FAMILY_VHS_123.MP4')).status,'duplicate');
  assert.equal(planTapeFile([item],f('Family_VHS_123.mp4',4260)).status,'review');
  assert.equal(planTapeFile([item],f('Family_VHS_123.mp4',4259,100001)).status,'review');
  assert.equal(planTapeFile([{...item,status:'Unable to digitize'}],f()).status,'review');
});
test('attach to prior compatible unnamed success without increasing count',()=>{
  const a=planTapeFile([placeholder(8,'VHS'),placeholder(9,'Hi8')],f());
  assert.equal(a.action.mediaId,8);assert.equal(a.kind,'VHS');
  const b=planTapeFile([placeholder(8,'Tape')],f());
  assert.equal(b.action.mediaId,8);assert.equal(b.kind,'VHS');
});
test('reuse matching manually measured placeholder, but do not guess if measured lengths differ',()=>{
  const row=placeholder(3,'VHS','Digitized',{minutes:70});
  assert.equal(planTapeFile([row],f()).action.mediaId,3);
  assert.equal(planTapeFile([row],f('Another_VHS.mp4',5000)).status,'review');
  assert.equal(planTapeFile([row],f('Another_VHS.mp4',5000),{newOnly:true}).action.mediaId,null);
});
test('unknown format with old mixed counts needs review or explicit chosen format',()=>{
  const rows=[placeholder(1,'VHS'),placeholder(2,'Hi8')];
  assert.equal(planTapeFile(rows,f('Family.mp4')).status,'review');
  assert.equal(planTapeFile(rows,{...f('Family.mp4'),kind:'Hi8'}).action.mediaId,2);
  assert.equal(planTapeFile([placeholder(2,'Hi8')],f('Family.mp4')).kind,'Hi8');
});
test('named legacy record matches filename stem and keeps reviewed status and kind',()=>{
  const existing=placeholder(1,'VHS','Ready',{label:'Family_VHS_123'});
  const a=planTapeFile([existing],f());
  assert.equal(a.action.mediaId,1);assert.equal(a.action.status,'Ready');
  assert.equal(planTapeFile([{...existing,status:'Issue'}],f()).status,'review');
});
test('invalid and nonvideo metadata is rejected; filenames are not filesystem paths',()=>{
  for(const name of ['../abc.mp4','bad\\name.mp4','sound.mp3','', 'bad\x00.mp4'])
    assert.equal(validFileMetadata(f(name)),false);
  assert.equal(validFileMetadata(f('OK.mp4',0)),false);
  assert.equal(validFileMetadata(f('OK.mp4',10,0)),false);
  assert.equal(validFileMetadata(f('OK.mp4',10,200)),true);
  assert.equal(filenameKey('Sample.MP4'),'sample.mp4');
});
test('bulk count correction cannot silently release a file-linked tape',()=>{
  const ms=[{id:1,...planTapeFile([],f()).action}];
  assert.throws(()=>planProgress(ms,{mode:'set',count:0,unableCount:0,expected:1,expectedUnable:0,isAdmin:true}),/file-linked/);
});
