import { useEffect,useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../lib/appUpdate';

/** Offers the new version of the app, so the installed copy never has to be removed and added again. */
export function UpdateBanner(){
  const {available,applying,apply}=useAppUpdate();
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{
    const on=()=>setOnline(true);
    const off=()=>setOnline(false);
    window.addEventListener('online',on);
    window.addEventListener('offline',off);
    return()=>{
      window.removeEventListener('online',on);
      window.removeEventListener('offline',off);
    };
  },[]);
  if(!available)return null;
  // The offline notice takes the top edge; the banner sits right below it.
  return <div className={`update-banner${online?'':' below-offline'}`} role="status">
    <RefreshCw aria-hidden="true"/>
    <span>È disponibile una nuova versione.</span>
    <button type="button" onClick={apply} disabled={applying}>{applying?'Aggiornamento…':'Aggiorna'}</button>
  </div>;
}
