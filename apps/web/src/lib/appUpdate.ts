import { useCallback,useEffect,useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

type Register=typeof registerSW;

/** An installed app can stay open for days, so it asks for a new version now and then. */
export const UPDATE_CHECK_INTERVAL_MS=60*60*1000;
/** If the worker has not reloaded the page by then, the page reloads itself onto the new version. */
export const RELOAD_FALLBACK_MS=4000;

/**
 * Watches for a new version of the app. The service worker downloads it in the
 * background but keeps serving the current one until the user accepts
 * (`apply`), so an update never reloads the page under someone's hands.
 * `register` is injectable for tests; the real worker only exists in production builds.
 */
export function useAppUpdate(register:Register=registerSW,enabled=import.meta.env.PROD){
  const [apply,setApply]=useState<(()=>Promise<void>)|null>(null);
  const [applying,setApplying]=useState(false);

  useEffect(()=>{
    if(!enabled)return;
    let registration:ServiceWorkerRegistration|undefined;
    const check=()=>{
      // Offline or hidden checks would only fail or waste a request.
      if(!navigator.onLine||document.visibilityState!=='visible')return;
      void registration?.update().catch(()=>undefined);
    };
    const update=register({
      onNeedRefresh:()=>setApply(()=>()=>update(true)),
      onRegisteredSW:(_url,current)=>{registration=current},
    });
    const timer=window.setInterval(check,UPDATE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    return()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('online',check);
    };
  },[register,enabled]);

  const run=useCallback(()=>{
    if(!apply)return;
    setApplying(true);
    // The page reloads once the new worker has taken over; on failure the button is usable again.
    void apply().then(()=>{
      // A worker that was already active (nothing left to wait for) never announces itself: reload by hand.
      window.setTimeout(()=>window.location.reload(),RELOAD_FALLBACK_MS);
    },()=>setApplying(false));
  },[apply]);

  return {available:apply!==null,applying,apply:run};
}
