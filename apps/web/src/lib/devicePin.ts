import type { PinAttempt } from './pin';

/**
 * The PIN as it was before it belonged to the account: a salted fingerprint in
 * this browser. Kept only to recognise one chosen back then, which moves to
 * the account the first time it is typed right (`lib/pin.ts`). No new one is
 * written here.
 */
export const MAX_FAILURES=5;
/** Pause after the first, second, third and fourth wrong PIN. */
const WAITS_MS=[2_000,5_000,15_000,30_000];

type PinRecord={salt:string;hash:string;iterations:number;failures:number;waitUntil:number};

const storageKey=(userId:string)=>`worth-split-pin:${userId}`;
const toBase64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const fromBase64=(value:string)=>Uint8Array.from(atob(value),char=>char.charCodeAt(0));

function read(userId:string):PinRecord|null{
  let raw:string|null;
  try{raw=window.localStorage.getItem(storageKey(userId))}catch{return null}
  if(raw===null)return null;
  try{
    const value=JSON.parse(raw) as PinRecord;
    if(typeof value.salt==='string'&&typeof value.hash==='string'&&[value.iterations,value.failures,value.waitUntil].every(Number.isFinite))return value;
  }catch{/* handled below */}
  // A damaged record cannot be checked: it stays locked and only the password opens the app.
  return {salt:'',hash:'',iterations:1,failures:MAX_FAILURES,waitUntil:0};
}
const write=(userId:string,record:PinRecord)=>window.localStorage.setItem(storageKey(userId),JSON.stringify(record));

async function fingerprint(pin:string,salt:Uint8Array<ArrayBuffer>,iterations:number):Promise<string>{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return toBase64(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations},key,256)));
}

export const hasDevicePin=(userId:string)=>read(userId)!==null;
/** Milliseconds before another attempt; never longer than the longest pause, even if the clock was moved. */
function pinWait(userId:string,now=Date.now()):number{
  const waitUntil=read(userId)?.waitUntil??0;
  return Math.min(Math.max(waitUntil-now,0),WAITS_MS[WAITS_MS.length-1]!);
}

export function removeDevicePin(userId:string):void{
  try{window.localStorage.removeItem(storageKey(userId))}catch{/* nothing stored */}
}

export async function tryDevicePin(userId:string,pin:string):Promise<PinAttempt>{
  const record=read(userId);
  if(!record||record.failures>=MAX_FAILURES)return {result:'exhausted'};
  const pause=pinWait(userId);
  if(pause>0)return {result:'wait',waitMs:pause};
  // Counted before checking, so closing the app in the middle does not give a free attempt.
  const failures=record.failures+1;
  write(userId,{...record,failures,waitUntil:Date.now()+(WAITS_MS[failures-1]??0)});
  if(await fingerprint(pin,fromBase64(record.salt),record.iterations)===record.hash){
    write(userId,{...record,failures:0,waitUntil:0});
    return {result:'ok'};
  }
  return failures>=MAX_FAILURES?{result:'exhausted'}:{result:'wrong',left:MAX_FAILURES-failures,waitMs:WAITS_MS[failures-1]!};
}
