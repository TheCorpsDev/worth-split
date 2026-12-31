import { lazy,Suspense,useEffect,useLayoutEffect } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { Navigate,Route,Routes,useLocation } from 'react-router-dom';
import { applyLanguage,useLocale } from './lib/language';
import { sessionQuery } from './lib/session';
import { SESSION_REFUSED } from './lib/sessionRefused';
import { usePinLock } from './lib/usePinLock';
import { LockScreen } from './components/LockScreen';
import { Layout } from './components/Layout';
import { AsyncBoundary,reloadApplication } from './components/AsyncBoundary';
import { AmountPrivacyProvider } from './lib/amountPrivacy';
import { BrandMark } from './components/BrandMark';
import { ConnectionError } from './components/ConnectionError';
import { components as t } from './i18n/components';

const Login=lazy(()=>import('./pages/Login').then(module=>({default:module.Login})));
const Home=lazy(()=>import('./pages/Home').then(module=>({default:module.Home})));
const History=lazy(()=>import('./pages/History').then(module=>({default:module.History})));
const Trends=lazy(()=>import('./pages/Trends').then(module=>({default:module.Trends})));
const FlowList=lazy(()=>import('./pages/FlowList').then(module=>({default:module.FlowList})));
const Settings=lazy(()=>import('./pages/Settings').then(module=>({default:module.Settings})));
const PlannedExpenses=lazy(()=>import('./pages/PlannedExpenses').then(module=>({default:module.PlannedExpenses})));
const MarketValue=lazy(()=>import('./pages/MarketValue').then(module=>({default:module.MarketValue})));
const HoldingEditor=lazy(()=>import('./pages/Holdings').then(module=>({default:module.HoldingEditor})));
const ValueEntry=lazy(()=>import('./pages/ValueEntry').then(module=>({default:module.ValueEntry})));
const HoldingMovements=lazy(()=>import('./pages/HoldingMovements').then(module=>({default:module.HoldingMovements})));
const HoldingCashback=lazy(()=>import('./pages/Holdings').then(module=>({default:module.HoldingCashback})));
const HoldingPurchase=lazy(()=>import('./pages/Holdings').then(module=>({default:module.HoldingPurchase})));
const BucketDetail=lazy(()=>import('./pages/BucketDetail').then(module=>({default:module.BucketDetail})));
const MoveMoney=lazy(()=>import('./pages/MoveMoney').then(module=>({default:module.MoveMoney})));
const PlannedPayment=lazy(()=>import('./pages/PlannedPayment').then(module=>({default:module.PlannedPayment})));
const PlannedWizard=lazy(()=>import('./pages/PlannedWizard').then(module=>({default:module.PlannedWizard})));
const RequiredPasswordChange=lazy(()=>import('./pages/RequiredPasswordChange').then(module=>({default:module.RequiredPasswordChange})));
const ResetPassword=lazy(()=>import('./pages/ResetPassword').then(module=>({default:module.ResetPassword})));

/** Fetched in the background once the app is open, so changing screen never waits for its code. */
function preloadScreens(){
  void Promise.allSettled([import('./pages/Home'),import('./pages/History'),import('./pages/Trends'),import('./pages/FlowList'),import('./pages/Settings'),import('./pages/PlannedExpenses'),import('./pages/BucketDetail'),import('./pages/MarketValue'),import('./pages/MoveMoney'),import('./pages/PlannedPayment'),import('./pages/PlannedWizard')]);
}

function RouteFallback(){return <div className="screen"><div className="skeleton card"/></div>}
function RouteLoadError(){return <div className="screen"><div className="state"><h2>{t.screenFailed}</h2><p>{t.screenFailedHint}</p><button className="primary" onClick={reloadApplication}>{t.reload}</button></div></div>}
function withFallback(element:React.ReactNode){return <AsyncBoundary fallback={<RouteLoadError/>}><Suspense fallback={<RouteFallback/>}>{element}</Suspense></AsyncBoundary>}

export function App(){
  const qc=useQueryClient();
  const location=useLocation();
  // Cambiando lingua si ridisegna tutto da qui: le schermate rileggono testi e formati, senza ripartire da capo.
  useLocale();
  const me=useQuery(sessionQuery);
  const session=me.data;
  const signedOut=session===null;
  useEffect(()=>{
    if(!signedOut)return;
    qc.removeQueries({type:'inactive',predicate:query=>query.queryKey[0]!=='me'});
  },[signedOut,qc]);
  useEffect(()=>{
    // The answer of /auth/me decides, never the refusal of another request alone.
    const check=()=>{if(qc.getQueryData(sessionQuery.queryKey))void qc.refetchQueries({queryKey:sessionQuery.queryKey},{cancelRefetch:false})};
    window.addEventListener(SESSION_REFUSED,check);
    return()=>window.removeEventListener(SESSION_REFUSED,check);
  },[qc]);
  const {locked,checking,unlock}=usePinLock(session?.user,signedOut);
  const signedIn=Boolean(session);
  // Il link di un'email resta nella lingua di chi l'ha ricevuta, anche se qui è entrato qualcun altro.
  const fromEmail=location.pathname==='/reimposta-password';
  const accountLocale=session?.user.locale;
  useLayoutEffect(()=>{if(accountLocale&&!fromEmail)applyLanguage(accountLocale)},[accountLocale,fromEmail]);
  useEffect(()=>{
    if(!signedIn)return;
    const timer=window.setTimeout(preloadScreens,1200);
    return()=>window.clearTimeout(timer);
  },[signedIn]);
  // Links from invitation and reset e-mails work with or without a session.
  if(fromEmail)return withFallback(<ResetPassword/>);
  if(session===undefined&&me.isFetched)return <ConnectionError busy={me.isFetching} onRetry={()=>void me.refetch()}/>;
  if(session===undefined||checking)return <div className="splash"><BrandMark className="brand-mark" label="WorthSplit"/></div>;
  if(session===null)return <Routes><Route path="/login" element={withFallback(<Login/>)}/><Route path="*" element={<Navigate to="/login" replace/>}/></Routes>;
  if(session.user.mustChangePassword)return withFallback(<RequiredPasswordChange user={session.user}/>);
  if(locked)return <LockScreen user={session.user} onUnlock={unlock}/>;
  return <AmountPrivacyProvider><Routes><Route element={<Layout user={session.user}/>}><Route index element={withFallback(<Home/>)}/><Route path="previsioni" element={withFallback(<PlannedExpenses/>)}/><Route path="previsioni/nuova" element={withFallback(<PlannedWizard/>)}/><Route path="previsioni/:id/modifica" element={withFallback(<PlannedWizard/>)}/><Route path="previsioni/:id/pagamento" element={withFallback(<PlannedPayment/>)}/><Route path="bucket/:id" element={withFallback(<BucketDetail/>)}/><Route path="bucket/:id/valore" element={withFallback(<MarketValue/>)}/><Route path="bucket/:id/valore/titoli/nuovo" element={withFallback(<HoldingEditor/>)}/><Route path="bucket/:id/valore/titoli/acquisto" element={withFallback(<HoldingPurchase/>)}/><Route path="bucket/:id/valore/aggiorna" element={withFallback(<ValueEntry/>)}/><Route path="bucket/:id/valore/movimenti" element={withFallback(<HoldingMovements/>)}/><Route path="bucket/:id/valore/titoli/cashback" element={withFallback(<HoldingCashback/>)}/><Route path="bucket/:id/valore/titoli/:holdingId" element={withFallback(<HoldingEditor/>)}/><Route path="sposta/:mode" element={withFallback(<MoveMoney/>)}/><Route path="andamento" element={withFallback(<Trends/>)}/><Route path="andamento/entrate" element={withFallback(<FlowList key="income" side="income"/>)}/><Route path="andamento/uscite" element={withFallback(<FlowList key="expense" side="expense"/>)}/><Route path="storico" element={withFallback(<History/>)}/><Route path="impostazioni/*" element={withFallback(<Settings user={session.user}/>)}/></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes></AmountPrivacyProvider>;
}
