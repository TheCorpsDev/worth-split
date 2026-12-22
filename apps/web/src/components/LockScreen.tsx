import { useEffect,useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePinExit } from '../lib/usePinExit';
import type { CurrentUser } from '../types';
import { BrandMark } from './BrandMark';
import { PinCheck } from './PinCheck';

/** Replaces the whole app until the PIN is right, and empties the data already loaded. */
export function LockScreen({user,onUnlock}:{user:CurrentUser;onUnlock:()=>void}){
  const qc=useQueryClient();
  const exit=usePinExit(user.id);
  const [forgot,setForgot]=useState(false);
  useEffect(()=>{qc.removeQueries({predicate:query=>query.queryKey[0]!=='me'})},[qc]);
  return <main className="lock-screen">
    <BrandMark className="brand-mark" label="WorthSplit"/>
    {forgot?<>
      <h1>PIN dimenticato</h1>
      <p className="sub-lead center">Esci e rientra con la password. Il PIN viene tolto da tutti i tuoi dispositivi.</p>
      {exit.isError&&<p className="form-error" role="alert">Uscita non riuscita. Controlla la connessione.</p>}
      <div className="lock-actions"><button type="button" className="btn" onClick={()=>exit.mutate('forgotten')} disabled={exit.isPending}>{exit.isPending?'Uscita…':'Esci e usa la password'}</button><button type="button" className="btn outline" onClick={()=>setForgot(false)} disabled={exit.isPending}>Torna al PIN</button></div>
    </>:<>
      <h1>Inserisci il PIN</h1>
      <PinCheck user={user} onCorrect={onUnlock}/>
      <button type="button" className="text-btn" onClick={()=>setForgot(true)}>PIN dimenticato?</button>
    </>}
  </main>;
}
