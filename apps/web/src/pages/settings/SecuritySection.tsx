import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck,ShieldOff } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { pinActive,usePin,weakPin,type PinAttempt } from '../../lib/pin';
import { PinCheck } from '../../components/PinCheck';
import { PinPad } from '../../components/PinPad';
import type { CurrentUser } from '../../types';
import { SettingsPanel } from './SettingsPanel';

type Step='home'|'check-change'|'check-remove'|'new'|'repeat';
const titles:Record<Exclude<Step,'home'>,string>={'check-change':'Inserisci il PIN attuale','check-remove':'Inserisci il PIN attuale',new:'Scegli un PIN di 6 cifre',repeat:'Ripeti il nuovo PIN'};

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
    if(weakPin(pin)){setError('Troppo facile da indovinare: evita cifre uguali o in fila.');return}
    setFirst(pin);go('repeat');
  }
  async function repeat(pin:string){
    if(pin!==first){setFirst('');go('new','I due PIN non coincidono. Scegline uno da capo.');return}
    await store(()=>pinOf.save(pin,current),active?'PIN cambiato.':'Fatto: d’ora in poi l’app chiederà il PIN su tutti i tuoi dispositivi.');
  }
  async function store(send:()=>Promise<PinAttempt>,message:string){
    setSaving(true);
    try{
      const outcome=await send();
      if(outcome.result==='ok')finish(message);
      // The PIN was changed on another device after it was checked here.
      else{reset();setError('Il PIN è stato appena impostato o cambiato su un altro dispositivo. Riprova.')}
    }catch(caught){
      reset();
      if(caught instanceof ApiError&&caught.status===409){void qc.invalidateQueries({queryKey:['me']});setError('Il PIN è stato appena impostato o cambiato su un altro dispositivo. Riprova.')}
      else setError('Operazione non riuscita. Controlla la connessione e riprova.');
    }finally{setSaving(false)}
  }

  if(step!=='home')return <SettingsPanel section="Sicurezza" title={titles[step]} onBack={reset} closeIcon>
    <div className="pin-step">
      {step==='new'||step==='repeat'
        ?<><p className="pin-message" role={error?'alert':'status'}>{saving?'Salvataggio…':error}</p><PinPad key={step} label={titles[step]} disabled={saving} onComplete={step==='new'?choose:pin=>void repeat(pin)}/></>
        :<PinCheck key={step} user={user} onCorrect={pin=>{if(step==='check-change'){setCurrent(pin);go('new')}else void store(()=>pinOf.remove(pin),'PIN disattivato su tutti i tuoi dispositivi.')}}/>}
      <button type="button" className="text-btn center" onClick={reset} disabled={saving}>Annulla</button>
    </div>
  </SettingsPanel>;

  return <SettingsPanel title="PIN dell’app" lead="Protegge i tuoi importi se qualcuno usa il tuo telefono o computer già sbloccato.">
    <div className="sheet-card pin-card">{active?<ShieldCheck aria-hidden="true"/>:<ShieldOff aria-hidden="true"/>}<strong className="grow">{active?'Attivo':'Non attivo'}</strong></div>
    {done&&<p className="status-message" role="status">{done}</p>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <ul className="pin-rules">
      <li>Vale per il tuo account: è lo stesso su telefono, computer e ogni altro dispositivo.</li>
      <li>Si chiede quando apri l’app, non dopo l’accesso con la password.</li>
      <li>Nell’app installata si chiede anche dopo 5 minuti in secondo piano. Quello che stavi scrivendo e non hai salvato si perde.</li>
      <li>Nel browser non si chiede passando da una scheda all’altra.</li>
      <li>Dopo 5 errori esci da quel dispositivo e rientri con la password; il PIN resta.</li>
      <li>Se lo dimentichi, tocca «PIN dimenticato?» quando te lo chiede: rientri con la password e il PIN viene tolto.</li>
    </ul>
    {active
      ?<div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>go('check-remove')}>Disattiva</button><button type="button" className="btn" onClick={()=>go('check-change')}>Cambia PIN</button></div>
      :<button type="button" className="btn" onClick={()=>go('new')}>Attiva il PIN</button>}
  </SettingsPanel>;
}
