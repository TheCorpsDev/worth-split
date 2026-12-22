/**
 * PIN that covers the app on this device. It stops someone who picks up an
 * unlocked phone; it is not encryption and does not resist an attack on the
 * device itself. The server never sees it: only a salted fingerprint is kept,
 * in this browser, separately for each account.
 */
export const PIN_LENGTH=6;
export const LOCK_AFTER_MS=30_000;
export const MAX_FAILURES=5;
/** Pause after the first, second, third and fourth wrong PIN. */
const WAITS_MS=[2_000,5_000,15_000,30_000];
const ITERATIONS=600_000;

type PinRecord={salt:string;hash:string;iterations:number;failures:number;waitUntil:number};
export type PinAttempt={result:'ok'}|{result:'wrong';left:number}|{result:'wait'}|{result:'exhausted'};

const storageKey=(userId:string)=>`worth-split-pin:${userId}`;
const toBase64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const fromBase64=(value:string)=>Uint8Array.from(atob(value),char=>char.charCodeAt(0));

export const pinSupported=()=>Boolean(globalThis.crypto?.subtle);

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

export const hasPin=(userId:string)=>read(userId)!==null;
export const pinExhausted=(userId:string)=>(read(userId)?.failures??0)>=MAX_FAILURES;
/** Milliseconds before another attempt; never longer than the longest pause, even if the clock was moved. */
export function pinWait(userId:string,now=Date.now()):number{
  const waitUntil=read(userId)?.waitUntil??0;
  return Math.min(Math.max(waitUntil-now,0),WAITS_MS[WAITS_MS.length-1]!);
}

export async function savePin(userId:string,pin:string):Promise<void>{
  const salt=crypto.getRandomValues(new Uint8Array(16));
  write(userId,{salt:toBase64(salt),hash:await fingerprint(pin,salt,ITERATIONS),iterations:ITERATIONS,failures:0,waitUntil:0});
}
export function removePin(userId:string):void{
  try{window.localStorage.removeItem(storageKey(userId))}catch{/* nothing stored */}
}

const REMOVED_KEY='worth-split-pin-removed';
/** Lets the sign-in page explain, until the next access, that the PIN is gone. */
export function notePinRemoved():void{
  try{window.sessionStorage.setItem(REMOVED_KEY,'1')}catch{/* only a notice */}
}
export function pinWasRemoved():boolean{
  try{return window.sessionStorage.getItem(REMOVED_KEY)!==null}catch{return false}
}
export function clearPinRemoved():void{
  try{window.sessionStorage.removeItem(REMOVED_KEY)}catch{/* only a notice */}
}

export async function tryPin(userId:string,pin:string):Promise<PinAttempt>{
  const record=read(userId);
  if(!record||record.failures>=MAX_FAILURES)return {result:'exhausted'};
  if(pinWait(userId)>0)return {result:'wait'};
  // Counted before checking, so closing the app in the middle does not give a free attempt.
  const failures=record.failures+1;
  write(userId,{...record,failures,waitUntil:Date.now()+(WAITS_MS[failures-1]??0)});
  if(await fingerprint(pin,fromBase64(record.salt),record.iterations)===record.hash){
    write(userId,{...record,failures:0,waitUntil:0});
    return {result:'ok'};
  }
  return failures>=MAX_FAILURES?{result:'exhausted'}:{result:'wrong',left:MAX_FAILURES-failures};
}

/** Refuses the first ones anybody would try: 000000, 123456, 654321. */
export function weakPin(pin:string):boolean{
  const steps=[...pin].slice(1).map((digit,index)=>Number(digit)-Number(pin[index]));
  return steps.every(step=>step===steps[0])&&Math.abs(steps[0]??0)<=1;
}
