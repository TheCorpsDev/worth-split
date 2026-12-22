import { useEffect,useState } from 'react';
import { flushSync } from 'react-dom';
import { hasPin,LOCK_AFTER_MS } from './pinLock';

/**
 * Whether the PIN screen must replace the app. A session found when the app
 * opens starts locked; one just opened with the password does not. In the
 * background the page is hidden at once, and locked after LOCK_AFTER_MS.
 */
export function usePinLock(userId:string|undefined,signedOut:boolean):{locked:boolean;unlock:()=>void}{
  const [pending,setPending]=useState(true);
  const protectedUser=userId!==undefined&&hasPin(userId);
  // Only a session the server refused proves that the password will be asked:
  // a network error must not open the app when the connection comes back.
  if(pending&&(signedOut||(userId!==undefined&&!protectedUser)))setPending(false);

  useEffect(()=>{
    if(userId===undefined)return;
    let hiddenAt:number|null=null;
    const cover=(on:boolean)=>document.documentElement.toggleAttribute('data-covered',on);
    const change=()=>{
      if(document.visibilityState==='hidden'){
        if(!hasPin(userId))return;
        hiddenAt??=Date.now();
        cover(true);
        return;
      }
      if(hiddenAt!==null){
        const away=Date.now()-hiddenAt;
        hiddenAt=null;
        // The amounts must be gone before the page shows again.
        if((away<0||away>=LOCK_AFTER_MS)&&hasPin(userId))flushSync(()=>setPending(true));
      }
      cover(false);
    };
    document.addEventListener('visibilitychange',change);
    return ()=>{document.removeEventListener('visibilitychange',change);cover(false)};
  },[userId]);

  return {locked:pending&&protectedUser,unlock:()=>setPending(false)};
}
