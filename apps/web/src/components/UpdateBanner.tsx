import { useEffect,useState } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../lib/appUpdate';
import { useLocale } from '../lib/language';
import { components as t } from '../i18n/components';

/** Offers the new version of the app, so the installed copy never has to be removed and added again. */
export function UpdateBanner(){
useLocale();
  const {available,applying,apply}=useAppUpdate();
  const {pathname}=useLocation();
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
  // Updating reloads the page, and this one has already taken the link out of the address: it would be lost.
  if(!available||pathname==='/reimposta-password')return null;
  // The offline notice takes the top edge; the banner sits right below it.
  return <div className={`update-banner${online?'':' below-offline'}`} role="status">
    <RefreshCw aria-hidden="true"/>
    <span>{t.updateAvailable}</span>
    <button type="button" onClick={apply} disabled={applying}>{applying?t.updating:t.update}</button>
  </div>;
}
