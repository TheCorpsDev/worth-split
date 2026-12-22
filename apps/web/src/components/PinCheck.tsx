import { useEffect,useState } from 'react';
import { pinExhausted,pinWait,tryPin } from '../lib/pinLock';
import { usePinExit } from '../lib/usePinExit';
import { PinPad } from './PinPad';

/** Asks for the current PIN, with growing pauses; after the last wrong one it signs out. */
export function PinCheck({userId,onCorrect}:{userId:string;onCorrect:()=>void}){
  const exit=usePinExit(userId);
  const [exhausted,setExhausted]=useState(()=>pinExhausted(userId));
  const [checking,setChecking]=useState(false);
  const [seconds,setSeconds]=useState(()=>Math.ceil(pinWait(userId)/1000));
  const [left,setLeft]=useState<number|null>(null);
  const leave=exit.mutate;
  useEffect(()=>{if(exhausted)leave()},[exhausted,leave]);
  useEffect(()=>{
    if(seconds<=0)return;
    const timer=setInterval(()=>setSeconds(Math.ceil(pinWait(userId)/1000)),250);
    return ()=>clearInterval(timer);
  },[seconds,userId]);

  async function check(pin:string){
    setChecking(true);
    try{
      const attempt=await tryPin(userId,pin);
      if(attempt.result==='ok'){onCorrect();return}
      if(attempt.result==='exhausted'){setExhausted(true);return}
      if(attempt.result==='wrong')setLeft(attempt.left);
      setSeconds(Math.ceil(pinWait(userId)/1000));
    }finally{setChecking(false)}
  }

  if(exhausted)return <div className="pin-status">
    <p role="alert">{exit.isError?'Troppi tentativi. Serve la connessione per uscire dall’account.':'Troppi tentativi: uscita dall’account…'}</p>
    {exit.isError&&<button type="button" className="btn" onClick={()=>leave()}>Riprova</button>}
  </div>;
  return <>
    <p className="pin-message" role="status">{left===null&&seconds<=0?'':`${left===null?'':`PIN errato, ${left===1?'ultimo tentativo':`${left} tentativi rimasti`}. `}${seconds>0?`Riprova tra ${seconds} s.`:''}`}</p>
    <PinPad label="PIN" disabled={checking||seconds>0} onComplete={pin=>void check(pin)}/>
  </>;
}
