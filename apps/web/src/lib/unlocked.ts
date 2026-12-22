/**
 * Remembers that the app was already opened, so the PIN is not asked again
 * for a reload or in another tab. The mark lives as long as this tab; the
 * other tabs are asked through a lock that the browser drops by itself when a
 * tab closes or crashes. Only marks and times are kept, never the PIN.
 */
export const AWAY_LIMIT_MS=5*60_000;

const KEY='worth-split-unlocked';
type Mark={userId:string;hiddenAt:number|null};

function save(mark:Mark):void{
  try{window.sessionStorage.setItem(KEY,JSON.stringify(mark))}catch{/* the PIN is simply asked again */}
}
/** Opened from the home screen or dock, not from a browser tab. */
export function installedApp():boolean{
  return window.matchMedia?.('(display-mode: standalone)').matches===true||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}
export const markUnlocked=(userId:string)=>save({userId,hiddenAt:null});
export const markHidden=(userId:string)=>save({userId,hiddenAt:Date.now()});
export function clearUnlocked():void{
  try{window.sessionStorage.removeItem(KEY)}catch{/* nothing stored */}
}
/** The installed app also locks after AWAY_LIMIT_MS in the background; a browser tab does not. */
export function stillUnlocked(userId:string):boolean{
  try{
    const mark=JSON.parse(window.sessionStorage.getItem(KEY)??'null') as Mark|null;
    if(mark?.userId!==userId)return false;
    if(!installedApp()||mark.hiddenAt===null)return true;
    const away=Date.now()-mark.hiddenAt;
    return away>=0&&away<AWAY_LIMIT_MS;
  }catch{return false}
}

// Browser and installed app may share their storage: the app never asks the tabs.
export const canAskTabs=()=>!installedApp()&&navigator.locks!==undefined;
const lockName=(userId:string)=>`worth-split-unlocked:${userId}`;

export async function unlockedInAnotherTab(userId:string):Promise<boolean>{
  try{return (await navigator.locks.query()).held?.some(lock=>lock.name===lockName(userId))===true}
  catch{return false}
}
/** Tells the other tabs that this one is open; returns how to stop. */
export function shareUnlocked(userId:string):()=>void{
  if(!canAskTabs())return ()=>undefined;
  let stop=()=>undefined as void;
  const stopped=new Promise<void>(resolve=>{stop=resolve});
  navigator.locks.request(lockName(userId),{mode:'shared'},()=>stopped).catch(()=>undefined);
  return stop;
}
