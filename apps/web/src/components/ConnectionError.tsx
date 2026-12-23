import { useEffect } from 'react';
import { BrandMark } from './BrandMark';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

/** Shown on opening when the server cannot say whether there is a session. */
export function ConnectionError({busy,onRetry}:{busy:boolean;onRetry:()=>void}){
  // React Query misses this when the app was opened offline: it had assumed a connection.
  useEffect(()=>{
    window.addEventListener('online',onRetry);
    return ()=>window.removeEventListener('online',onRetry);
  },[onRetry]);
  return <main className="lock-screen">
    <BrandMark className="brand-mark" label="WorthSplit"/>
    <h1>{t.offlineTitle}</h1>
    <p className="sub-lead center" role="alert">{common.checkConnection}</p>
    <div className="lock-actions"><button type="button" className="btn" onClick={onRetry} disabled={busy}>{busy?t.connecting:common.retry}</button></div>
  </main>;
}
