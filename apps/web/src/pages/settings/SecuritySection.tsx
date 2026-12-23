import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck,ShieldOff } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { pinActive,usePin,weakPin,type PinAttempt } from '../../lib/pin';
import { PinCheck } from '../../components/PinCheck';
import { PinPad } from '../../components/PinPad';
import type { CurrentUser } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { common } from '../../i18n/common';
import { settings as t } from '../../i18n/settings';

type Step='home'|'check-change'|'check-remove'|'new'|'repeat';

/** PIN of the account, asked on every device: turn on, change, turn off. */
export function SecurityPage({user}:{user:CurrentUser}){
  const qc=useQueryClient();
  const pinOf=usePin(user);
  const active=pinActive(user);
  const [chosenStep,setStep]=useState<Step>('home');
  // Turned off on another device meanwhile: there is nothing left to check.
  const step=!active&&chosenStep.startsWith('check')?'home':chosenStep;
  const [current,setCurrent]=useState<string>();
  const [first,setFirst]=useState('');
  const [error,setError]=useState('');
  const [done,setDone]=useState('');
  const [saving,setSaving]=useState(false);
  const go=(next:Step,message='')=>{setStep(next);setError(message);setDone('')};
  const reset=()=>{setFirst('');setCurrent(undefined);go('home')};
  const finish=(message:string)=>{reset();setDone(message)};

  function choose(pin:string){
    if(weakPin(pin)){setError(t.pinWeak);return}
    setFirst(pin);go('repeat');
  }
  async function repeat(pin:string){
    if(pin!==first){setFirst('');go('new',t.pinMismatch);return}
    await store(()=>pinOf.save(pin,current),active?t.pinChanged:t.pinSet);
  }
  async function store(send:()=>Promise<PinAttempt>,message:string){
    setSaving(true);
    try{
      const outcome=await send();
      if(outcome.result==='ok')finish(message);
      // The PIN was changed on another device after it was checked here.
      else{reset();setError(t.pinConflict)}
    }catch(caught){
      reset();
      if(caught instanceof ApiError&&caught.status===409){void qc.invalidateQueries({queryKey:['me']});setError(t.pinConflict)}
      else setError(t.pinFailed);
    }finally{setSaving(false)}
  }

  if(step!=='home')return <SettingsPanel section={t.security} title={t.pinSteps[step]} onBack={reset} closeIcon>
    <div className="pin-step">
      {step==='new'||step==='repeat'
        ?<><p className="pin-message" role={error?'alert':'status'}>{saving?common.saving:error}</p><PinPad key={step} label={t.pinSteps[step]} disabled={saving} onComplete={step==='new'?choose:pin=>void repeat(pin)}/></>
        :<PinCheck key={step} user={user} onCorrect={pin=>{if(step==='check-change'){setCurrent(pin);go('new')}else void store(()=>pinOf.remove(pin),t.pinRemoved)}}/>}
      <button type="button" className="text-btn center" onClick={reset} disabled={saving}>{common.cancel}</button>
    </div>
  </SettingsPanel>;

  return <SettingsPanel title={t.pinTitle} lead={t.pinLead}>
    <div className="sheet-card pin-card">{active?<ShieldCheck aria-hidden="true"/>:<ShieldOff aria-hidden="true"/>}<strong className="grow">{active?t.pinIsOn:t.pinIsOff}</strong></div>
    {done&&<p className="status-message" role="status">{done}</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <ul className="pin-rules">
      <li>{t.pinRule1}</li>
      <li>{t.pinRule2}</li>
      <li>{t.pinRule3}</li>
      <li>{t.pinRule4}</li>
      <li>{t.pinRule5}</li>
      <li>{t.pinRule6}</li>
    </ul>
    {active
      ?<div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>go('check-remove')}>{t.pinDisable}</button><button type="button" className="btn" onClick={()=>go('check-change')}>{t.pinChange}</button></div>
      :<button type="button" className="btn" onClick={()=>go('new')}>{t.pinEnable}</button>}
  </SettingsPanel>;
}
