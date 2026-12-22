import { useEffect,useState } from 'react';
import { flushSync } from 'react-dom';
import { hasPin } from './pinLock';
import { canAskTabs,clearUnlocked,installedApp,markHidden,markUnlocked,shareUnlocked,stillUnlocked,unlockedInAnotherTab } from './unlocked';

/**
 * Whether the PIN screen must replace the app. A session found when the app is
 * opened anew starts locked; not after signing in with the password, not on a
 * reload and not while another tab is open. The installed app also locks after
 * AWAY_LIMIT_MS in the background. `checking` lasts while the other tabs are asked.
 */
export function usePinLock(userId:string|undefined,signedOut:boolean):{locked:boolean;checking:boolean;unlock:()=>void}{
  const [pending,setPending]=useState(true);
  const [asked,setAsked]=useState(false);
  const protectedUser=userId!==undefined&&hasPin(userId);
  // Only a session the server refused proves that the password will be asked:
  // a network error must not open the app when the connection comes back.
  if(pending&&(signedOut||(userId!==undefined&&(!protectedUser||stillUnlocked(userId)))))setPending(false);
  const locked=pending&&protectedUser;
  const checking=locked&&!asked&&canAskTabs();

  useEffect(()=>{
    if(!checking||userId===undefined)return;
    let current=true;
    void unlockedInAnotherTab(userId).then(open=>{
      if(!current)return;
      if(open)setPending(false);
      setAsked(true);
    });
    return ()=>{current=false};
  },[checking,userId]);

  useEffect(()=>{
    if(signedOut)clearUnlocked();
    if(signedOut||locked||userId===undefined)return;
    markUnlocked(userId);
    const stopSharing=shareUnlocked(userId);
    const cover=(on:boolean)=>document.documentElement.toggleAttribute('data-covered',on);
    const change=()=>{
      if(document.visibilityState==='hidden'){
        markHidden(userId);
        cover(hasPin(userId));
        return;
      }
      if(installedApp()&&hasPin(userId)&&!stillUnlocked(userId)){
        // The mark goes first, or the next render would open the app again.
        clearUnlocked();
        // The amounts must be gone before the page shows again.
        flushSync(()=>setPending(true));
      }else markUnlocked(userId);
      cover(false);
    };
    document.addEventListener('visibilitychange',change);
    return ()=>{document.removeEventListener('visibilitychange',change);cover(false);stopSharing()};
  },[userId,locked,signedOut]);

  return {locked,checking,unlock:()=>setPending(false)};
}
