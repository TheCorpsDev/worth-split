import { useEffect } from 'react';
import { BrandMark } from './BrandMark';

/** Shown on opening when the server cannot say whether there is a session. */
export function ConnectionError({busy,onRetry}:{busy:boolean;onRetry:()=>void}){
  // React Query misses this when the app was opened offline: it had assumed a connection.
  useEffect(()=>{
    window.addEventListener('online',onRetry);
    return ()=>window.removeEventListener('online',onRetry);
  },[onRetry]);
  return <main className="lock-screen">
    <BrandMark className="brand-mark" label="WorthSplit"/>
    <h1>Impossibile collegarsi</h1>
    <p className="sub-lead center" role="alert">Controlla la connessione e riprova.</p>
    <div className="lock-actions"><button type="button" className="btn" onClick={onRetry} disabled={busy}>{busy?'Collegamento…':'Riprova'}</button></div>
  </main>;
}
