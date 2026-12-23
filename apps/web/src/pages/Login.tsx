import { useState,type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api,ApiError } from '../lib/api';
import { clearPinExit,readPinExit } from '../lib/pin';
import { markUnlocked } from '../lib/unlocked';
import { PasswordInput } from '../components/PasswordInput';
import { useMobileLayout } from '../lib/useMobileLayout';
import type { CurrentUser } from '../types';
import { BrandMark } from '../components/BrandMark';
import { common } from '../i18n/common';
import { access as t } from '../i18n/access';

function loginErrorMessage(caught:unknown){
  if(caught instanceof ApiError&&caught.code==='ACCOUNT_DISABLED')return t.accountDisabled;
  if(caught instanceof ApiError&&caught.status===429)return t.tooManySignIns;
  // Only a refusal is about the credentials: no network or a server error says nothing about them.
  if(caught instanceof ApiError&&caught.status<500)return t.wrongCredentials;
  return t.unavailable;
}

export function Login(){
  const qc=useQueryClient();
  const mobile=useMobileLayout();
  const [pinExit]=useState(readPinExit);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [mode,setMode]=useState<'login'|'forgot'|'sent'>('login');
  const [email,setEmail]=useState('');

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setBusy(true);
    setError('');
    const data=new FormData(event.currentTarget);
    try{
      const result=await api<{user:CurrentUser}>('/auth/login',{method:'POST',body:JSON.stringify({email:data.get('email'),password:data.get('password'),...(pinExit?.reason==='forgotten'&&{forgetPinFor:pinExit.userId})})});
      qc.removeQueries({predicate:query=>query.queryKey[0]!=='me'});
      qc.getMutationCache().clear();
      clearPinExit();
      // The password was just typed: the PIN would ask the same question twice.
      markUnlocked(result.user.id);
      // A check sent before the password would answer that nobody is signed in.
      await qc.cancelQueries({queryKey:['me']});
      qc.setQueryData(['me'],result);
    }catch(caught){
      setError(loginErrorMessage(caught));
    }finally{
      setBusy(false);
    }
  }

  // The answer is the same whether or not the address has an account.
  async function requestReset(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    setBusy(true);
    setError('');
    try{
      await api('/auth/password-reset/request',{method:'POST',body:JSON.stringify({email})});
      setMode('sent');
    }catch(caught){
      setError(caught instanceof ApiError&&caught.status===429?t.tooManyRequests:t.requestFailed);
    }finally{
      setBusy(false);
    }
  }

  function showMode(next:typeof mode){setError('');setMode(next)}

  const form=mode==='sent'?<div className="login-card">
    <div><span className="cap">{t.recovery}</span><h2>{t.checkInbox}</h2></div>
    <p className="login-note left" role="status">{t.sent(email)}</p>
    <button type="button" className="btn outline" onClick={()=>showMode('login')}>{t.backToSignIn}</button>
  </div>:mode==='forgot'?<form className="login-card" onSubmit={requestReset}>
    <div><span className="cap">{t.recovery}</span><h2>{t.forgottenTitle}</h2></div>
    <p className="login-note left">{t.forgottenHint}</p>
    <label className="field"><span className="cap">{common.email}</span><span className="input"><input name="email" type="email" autoComplete="email" enterKeyHint="send" required value={email} onChange={event=>setEmail(event.target.value)}/></span></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="btn with-arrow" disabled={busy}>{busy?t.sending:t.sendLink}<span className="btn-arrow" aria-hidden="true"><ArrowRight/></span></button>
    <button type="button" className="text-btn center" onClick={()=>showMode('login')}>{t.backToSignIn}</button>
  </form>:<form className="login-card" onSubmit={submit}>
    {!mobile&&<div><span className="cap">{t.signIn}</span><h2>{t.welcomeBack}</h2></div>}
    {pinExit&&<p className="login-note left" role="status">{pinExit.reason==='forgotten'?t.pinRemoved:t.pinExhausted}</p>}
    <label className="field"><span className="cap">{common.email}</span><span className="input"><input name="email" type="email" autoComplete="email" enterKeyHint="next" required value={email} onChange={event=>setEmail(event.target.value)}/></span></label>
    <label className="field"><span className="cap">{common.password}</span><PasswordInput name="password" autoComplete="current-password" enterKeyHint="go" required/></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="btn with-arrow" disabled={busy}>{busy?t.signingIn:t.signInButton}<span className="btn-arrow" aria-hidden="true"><ArrowRight/></span></button>
    <button type="button" className="text-btn center" onClick={()=>showMode('forgot')}>{t.forgotten}</button>
    <p className="login-note">{mobile?t.byAdministrator:t.byAdministratorLong}</p>
  </form>;

  if(mobile)return <main className="login login-mobile">
    <div className="login-brand"><BrandMark className="brand-mark"/><span className="cap">WorthSplit</span></div>
    <h1>{t.yourMoney}<br/>{t.finally}<br/><span className="highlight">{t.clear}</span></h1>
    <p className="login-lead">{t.lead}</p>
    <div className="flow-spacer"/>
    {form}
  </main>;

  return <main className="login login-desktop">
    <section className="login-hero">
      <div className="login-hero-top"><span className="login-wordmark">WorthSplit</span><span className="cap">{common.privateByInvitation}</span></div>
      <h1>{t.yourMoney}<br/>{t.finally}<br/>{t.clear}</h1>
      <div className="login-features" aria-hidden="true">
        <div><span className="cap">{t.buckets}</span><p>{t.featureBuckets}</p></div>
        <div><span className="cap">{common.planned}</span><p>{t.featurePlanned}</p></div>
        <div><span className="cap">{common.trends}</span><p>{t.featureTrends}</p></div>
      </div>
    </section>
    <section className="login-form-side">{form}</section>
  </main>;
}
