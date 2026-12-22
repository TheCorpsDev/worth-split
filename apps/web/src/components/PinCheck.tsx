import { useEffect,useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api';
import { usePin,type PinAttempt } from '../lib/pin';
import { usePinExit } from '../lib/usePinExit';
import type { CurrentUser } from '../types';
import { PinPad } from './PinPad';

/** Asks for the current PIN, with growing pauses; after the last wrong one it signs out. */
export function PinCheck({user,onCorrect}:{user:CurrentUser;onCorrect:(pin:string)=>void}){
  const qc=useQueryClient();
  const pinOf=usePin(user);
  const exit=usePinExit(user.id);
  const [exhausted,setExhausted]=useState(false);
  const [checking,setChecking]=useState(false);
  const [until,setUntil]=useState(0);
  const [seconds,setSeconds]=useState(0);
  const [left,setLeft]=useState<number|null>(null);
  const [failure,setFailure]=useState('');
  const leave=exit.mutate;
  useEffect(()=>{if(exhausted)leave('exhausted')},[exhausted,leave]);
  useEffect(()=>{
    if(until===0)return;
    const tick=()=>{
      const rest=Math.max(0,Math.ceil((until-Date.now())/1000));
      setSeconds(rest);
      if(rest===0)setUntil(0);
    };
    tick();
    const timer=setInterval(tick,250);
    return ()=>clearInterval(timer);
  },[until]);

  function pause(attempt:PinAttempt&{waitMs:number}){
    setSeconds(Math.ceil(attempt.waitMs/1000));
    setUntil(Date.now()+attempt.waitMs);
  }
  async function check(pin:string){
    setChecking(true);
    setFailure('');
    try{
      const attempt=await pinOf.check(pin);
      if(attempt.result==='ok')onCorrect(pin);
      else if(attempt.result==='exhausted')setExhausted(true);
      else if(attempt.result==='wrong'){setLeft(attempt.left);pause(attempt)}
      else if(attempt.result==='wait')pause(attempt);
    }catch(caught){
      // The session ended meanwhile: asking again who is signed in shows the login.
      if(caught instanceof ApiError&&caught.status===401)void qc.refetchQueries({queryKey:['me']});
      setLeft(null);
      setFailure(caught instanceof ApiError&&caught.status===429?'Troppe richieste. Riprova tra un minuto.':'Serve la connessione per controllare il PIN.');
    }finally{setChecking(false)}
  }

  if(exhausted)return <div className="pin-status">
    <p role="alert">{exit.isError?'Troppi tentativi. Serve la connessione per uscire dall’account.':'Troppi tentativi: uscita dall’account…'}</p>
    {exit.isError&&<button type="button" className="btn" onClick={()=>leave('exhausted')}>Riprova</button>}
  </div>;
  const mistakes=left===null?'':`PIN errato, ${left===1?'ultimo tentativo':`${left} tentativi rimasti`}. `;
  return <>
    <p className="pin-message" role="status">{failure||`${mistakes}${seconds>0?`Riprova tra ${seconds} s.`:''}`}</p>
    <PinPad label="PIN" disabled={checking||seconds>0} onComplete={pin=>void check(pin)}/>
  </>;
}
