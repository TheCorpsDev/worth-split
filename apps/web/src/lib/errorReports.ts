import { ApiError } from './api';

type Kind='render'|'script'|'promise';
/** Per apertura dell'app: una schermata che sbaglia a ripetizione dice tutto alla prima volta. */
const MAX_REPORTS=5;
const sent=new Set<string>();

/** La forma dell'indirizzo, senza identificativi né ricerche: `/bucket/:id/valore`. */
export const routeShape=(path:string)=>path.split('/').map(part=>/^[a-z-]{0,30}$/.test(part)?part:':id').join('/').slice(0,100);

const missingScreen=/dynamically imported module|importing a module script/i;
const offline=/failed to fetch|load failed|networkerror|network connection/i;

/**
 * Ciò che si può raccontare di un errore: tipo, schermata e punto del nostro
 * codice. Il messaggio resta qui, perché può contenere importi o nomi. `null` =
 * non è un difetto dell'app: una risposta del server, la rete assente, un'attesa annullata.
 */
export function describeError(kind:Kind,error:unknown,path=window.location.pathname){
  if(!(error instanceof Error)||error instanceof ApiError||error.name==='AbortError')return null;
  const lostScreen=missingScreen.test(error.message);
  if(!lostScreen&&offline.test(error.message))return null;
  return {
    kind,
    name:lostScreen?'ChunkLoadError':/^[A-Za-z]{1,40}$/.test(error.name)?error.name:'Error',
    route:routeShape(path),
    location:/[\w.-]{1,60}\.js:\d{1,7}:\d{1,7}/.exec(error.stack??'')?.[0]??null,
    version:(import.meta.env.VITE_APP_REVISION as string|undefined)?.slice(0,7)||'dev',
  };
}

/** Segnala un errore al server, senza attendere e senza poterne causare altri. */
export function reportError(kind:Kind,error:unknown):void{
  const report=describeError(kind,error);
  if(!report||!navigator.onLine)return;
  const body=JSON.stringify(report);
  if(sent.has(body)||sent.size>=MAX_REPORTS)return;
  sent.add(body);
  // Non passa da `api()`: un rifiuto qui non deve far controllare la sessione.
  fetch('/api/client-errors',{method:'POST',credentials:'include',keepalive:true,headers:{'Content-Type':'application/json'},body}).catch(()=>{});
}

export function installErrorReports():void{
  window.addEventListener('error',event=>reportError('script',event.error));
  window.addEventListener('unhandledrejection',event=>reportError('promise',event.reason));
}
