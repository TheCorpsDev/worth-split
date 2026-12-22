import { useState } from 'react';
import { ShieldCheck,ShieldOff } from 'lucide-react';
import { hasPin,pinSupported,removePin,savePin,weakPin } from '../../lib/pinLock';
import { PinCheck } from '../../components/PinCheck';
import { PinPad } from '../../components/PinPad';
import type { CurrentUser } from '../../types';
import { SettingsPanel } from './SettingsPanel';

type Step='home'|'check-change'|'check-remove'|'new'|'repeat';
const titles:Record<Exclude<Step,'home'>,string>={'check-change':'Inserisci il PIN attuale','check-remove':'Inserisci il PIN attuale',new:'Scegli un PIN di 6 cifre',repeat:'Ripeti il nuovo PIN'};

/** PIN of this device: turn on, change, turn off. */
export function SecurityPage({user}:{user:CurrentUser}){
  const [active,setActive]=useState(()=>hasPin(user.id));
  const [step,setStep]=useState<Step>('home');
  const [first,setFirst]=useState('');
  const [error,setError]=useState('');
  const [done,setDone]=useState('');
  const [saving,setSaving]=useState(false);
  const go=(next:Step,message='')=>{setStep(next);setError(message);setDone('')};
  const finish=(message:string)=>{setFirst('');setActive(hasPin(user.id));go('home');setDone(message)};

  function choose(pin:string){
    if(weakPin(pin)){setError('Troppo facile da indovinare: evita cifre uguali o in fila.');return}
    setFirst(pin);go('repeat');
  }
  async function repeat(pin:string){
    if(pin!==first){setFirst('');go('new','I due PIN non coincidono. Scegline uno da capo.');return}
    setSaving(true);
    try{await savePin(user.id,pin);finish(active?'PIN cambiato.':'Fatto: alla prossima apertura ti chiederà il PIN.')}
    catch{setFirst('');go('new','Impossibile salvare il PIN su questo dispositivo.')}
    finally{setSaving(false)}
  }

  if(step!=='home')return <SettingsPanel section="Sicurezza" title={titles[step]} onBack={()=>{setFirst('');go('home')}} closeIcon>
    <div className="pin-step">
      {step==='new'||step==='repeat'
        ?<><p className="pin-message" role={error?'alert':'status'}>{saving?'Salvataggio…':error}</p><PinPad key={step} label={titles[step]} disabled={saving} onComplete={step==='new'?choose:pin=>void repeat(pin)}/></>
        :<PinCheck userId={user.id} onCorrect={()=>{if(step==='check-change')go('new');else{removePin(user.id);finish('PIN disattivato.')}}}/>}
      <button type="button" className="text-btn center" onClick={()=>{setFirst('');go('home')}} disabled={saving}>Annulla</button>
    </div>
  </SettingsPanel>;

  return <SettingsPanel title="PIN dell’app" lead="Protegge i tuoi importi se qualcuno prende il telefono già sbloccato.">
    <div className="sheet-card pin-card">{active?<ShieldCheck aria-hidden="true"/>:<ShieldOff aria-hidden="true"/>}<strong className="grow">{active?'Attivo su questo dispositivo':'Non attivo su questo dispositivo'}</strong></div>
    {done&&<p className="status-message" role="status">{done}</p>}
    <ul className="pin-rules">
      <li>Si chiede quando apri l’app, non dopo l’accesso con la password.</li>
      <li>Nell’app installata si chiede anche dopo 5 minuti in secondo piano. Quello che stavi scrivendo e non hai salvato si perde.</li>
      <li>Nel browser non si chiede passando da una scheda all’altra.</li>
      <li>Dopo 5 errori, o se lo dimentichi, rientri con la password.</li>
      <li>Vale solo su questo dispositivo: gli altri hanno il loro.</li>
    </ul>
    {!pinSupported()?<p className="form-error" role="alert">Questo browser non permette di salvare il PIN in modo sicuro.</p>
      :active?<div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>go('check-remove')}>Disattiva</button><button type="button" className="btn" onClick={()=>go('check-change')}>Cambia PIN</button></div>
      :<button type="button" className="btn" onClick={()=>go('new')}>Attiva il PIN</button>}
  </SettingsPanel>;
}
