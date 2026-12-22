import { useQueryClient,type QueryClient } from '@tanstack/react-query';
import { api,ApiError } from './api';
import { hasDevicePin,removeDevicePin,tryDevicePin } from './devicePin';
import type { Session } from './session';
import type { CurrentUser } from '../types';

/**
 * PIN that covers the app, one per account and asked on every device. The
 * server keeps it and counts the mistakes; this is only a cover for a phone or
 * a computer left open: the session, not the PIN, gives access to the data.
 */
export const PIN_LENGTH=6;

export type PinAttempt=
  |{result:'ok'}
  |{result:'wrong';left:number;waitMs:number}
  |{result:'wait';waitMs:number}
  /** Too many mistakes: only the password opens the app again. */
  |{result:'exhausted'}
  /** The account has no PIN any more: it was turned off on another device. */
  |{result:'none'};

/** Also true for a PIN chosen when it lived on the device and not yet moved to the account. */
export const pinActive=(user:CurrentUser)=>Boolean(user.hasPin)||hasDevicePin(user.id);

async function rememberPin(qc:QueryClient,hasPin:boolean){
  // An older answer still on its way would undo it.
  await qc.cancelQueries({queryKey:['me']});
  qc.setQueryData<Session>(['me'],current=>current?{user:{...current.user,hasPin}}:current);
}

const send=(method:'POST'|'PUT',path:string,body:object)=>api<PinAttempt>(path,{method,body:JSON.stringify(body)});

/** The PIN of the account: check it, choose or change it, turn it off. A failed request is thrown. */
export function usePin(user:CurrentUser){
  const qc=useQueryClient();

  // The first time the PIN of this device is typed right, it becomes the one of the account.
  async function moveToAccount(pin:string){
    try{await send('PUT','/pin',{pin,adopt:true})}
    catch(caught){
      // Kept for the next time, unless the account already decided: it has a
      // PIN, or had one and turned it off.
      if(!(caught instanceof ApiError&&caught.code==='PIN_ALREADY_SET'))return;
      removeDevicePin(user.id);
      await qc.invalidateQueries({queryKey:['me']});
      return;
    }
    removeDevicePin(user.id);
    await rememberPin(qc,true);
  }

  return {
    async check(pin:string):Promise<PinAttempt>{
      if(!user.hasPin&&hasDevicePin(user.id)){
        const attempt=await tryDevicePin(user.id,pin);
        if(attempt.result==='ok')await moveToAccount(pin);
        return attempt;
      }
      const attempt=await send('POST','/pin/verify',{pin});
      if(attempt.result==='none')await rememberPin(qc,false);
      return attempt;
    },
    /** `currentPin` is needed when the account already has one. */
    async save(pin:string,currentPin?:string):Promise<PinAttempt>{
      const outcome=await send('PUT','/pin',{pin,...(currentPin!==undefined&&{currentPin})});
      if(outcome.result==='ok'){removeDevicePin(user.id);await rememberPin(qc,true)}
      return outcome;
    },
    async remove(currentPin:string):Promise<PinAttempt>{
      const outcome=await send('POST','/pin/remove',{currentPin});
      if(outcome.result!=='ok'&&outcome.result!=='none')return outcome;
      removeDevicePin(user.id);
      await rememberPin(qc,false);
      return {result:'ok'};
    },
  };
}

const EXIT_KEY='worth-split-pin-exit';
export type PinExit={reason:'forgotten'|'exhausted';userId:string};
/** Tells the sign-in page why the app closed; a forgotten PIN goes once the password is right. */
export function notePinExit(exit:PinExit):void{
  try{window.sessionStorage.setItem(EXIT_KEY,JSON.stringify(exit))}catch{/* the PIN simply stays */}
}
export function readPinExit():PinExit|null{
  try{
    const exit=JSON.parse(window.sessionStorage.getItem(EXIT_KEY)??'null') as PinExit|null;
    return exit&&(exit.reason==='forgotten'||exit.reason==='exhausted')&&typeof exit.userId==='string'?exit:null;
  }catch{return null}
}
export function clearPinExit():void{
  try{window.sessionStorage.removeItem(EXIT_KEY)}catch{/* nothing stored */}
}

/** Refuses the first ones anybody would try: 000000, 123456, 654321. */
export function weakPin(pin:string):boolean{
  const steps=[...pin].slice(1).map((digit,index)=>Number(digit)-Number(pin[index]));
  return steps.every(step=>step===steps[0])&&Math.abs(steps[0]??0)<=1;
}
