import {TAPE_KINDS,validTapeSeconds} from './billing.js';
export const VIDEO_FILE_EXTENSION=/\.(mp4|mov|m4v|mkv|avi|webm|mpg|mpeg|wmv|mts|m2ts|ts|3gp|asf|mod)$/i;
export const normalizedName=name=>String(name??'').normalize('NFKC').trim().toLowerCase();
export const filenameKey=name=>normalizedName(name);
export const filenameStem=name=>normalizedName(name).replace(VIDEO_FILE_EXTENSION,'');
// Recognize the suite's names (Client_VHS_123.mp4), spaces, and hyphens.
export function inferTapeKind(name){
  const s=filenameStem(name);
  const rules=[
    ['VHS-C',/(?<![a-z0-9])vhs[ _-]*c(?![a-z0-9])/i],
    ['Video8',/(?<![a-z0-9])video[ _-]*8(?![a-z0-9])/i],
    ['Hi8',/(?<![a-z0-9])hi[ _-]*8(?![a-z0-9])/i],
    ['MiniDV',/(?<![a-z0-9])mini[ _-]*dv(?![a-z0-9])/i]
  ];
  const detected=rules.filter(([,re])=>re.test(s)).map(([k])=>k);
  const notVhsC=s.replace(/(?<![a-z0-9])vhs[ _-]*c(?![a-z0-9])/ig,' ');
  if(/(?<![a-z0-9])vhs(?![a-z0-9])/i.test(notVhsC))detected.push('VHS');
  return detected.length===1?detected[0]:'Tape';
}
export function validFileMetadata(f){
  return !!f&&typeof f.name==='string'&&f.name.length<=255&&f.name.trim()===f.name&&
    !/[\\/\x00-\x1f\x7f]/.test(f.name)&&VIDEO_FILE_EXTENSION.test(f.name)&&
    Number.isSafeInteger(f.size)&&f.size>0&&validTapeSeconds(f.seconds)&&
    (f.kind===undefined||TAPE_KINDS.includes(f.kind));
}
