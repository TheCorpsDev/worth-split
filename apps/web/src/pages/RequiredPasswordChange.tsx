import { useState,type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight,LogOut } from 'lucide-react';
import { PasswordInput } from '../components/PasswordInput';
import { api,ApiError } from '../lib/api';
import { MIN_PASSWORD_LENGTH } from '../lib/password';
import { closeSession } from '../lib/queryInvalidation';
import { useMobileLayout } from '../lib/useMobileLayout';
import type { CurrentUser } from '../types';
import { BrandMark } from '../components/BrandMark';
import { common } from '../i18n/common';
import { access as t } from '../i18n/access';

export function RequiredPasswordChange({user}:{user:CurrentUser}){
  const qc=useQueryClient();
  const mobile=useMobileLayout();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const currentPassword=String(data.get('currentPassword')??'');
    const newPassword=String(data.get('newPassword')??'');
    const confirmation=String(data.get('confirmation')??'');
    if(newPassword!==confirmation){setError(t.newMismatch);return}
    setBusy(true);setError('');
    try{
      await api('/profile/password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})});
      qc.setQueryData<{user:CurrentUser}>(['me'],current=>current?{user:{...current.user,mustChangePassword:false}}:current);
    }catch(caught){
      setError(caught instanceof ApiError&&caught.code==='CURRENT_PASSWORD_INVALID'
        ?t.wrongTemporary
        :caught instanceof ApiError&&caught.code==='PASSWORD_UNCHANGED'
          ?t.sameAsTemporary
          :t.passwordNotUpdated);
    }finally{setBusy(false)}
  }

  async function logout(){
    await api('/auth/logout',{method:'POST'});
    await closeSession(qc);
  }

  const form=<form className="login-card" onSubmit={submit}>
    <div><span className="cap">{t.firstSignIn}</span><h2>{t.createPassword}</h2><p className="login-note left">{user.email}</p></div>
    <label className="field"><span className="cap">{t.temporaryPassword}</span><PasswordInput name="currentPassword" autoComplete="current-password" required/></label>
    <label className="field"><span className="cap">{t.newPassword}</span><PasswordInput name="newPassword" autoComplete="new-password" minLength={12} maxLength={128} required/><small className="mu">{t.atLeast(MIN_PASSWORD_LENGTH)}</small></label>
    <label className="field"><span className="cap">{t.repeatNew}</span><PasswordInput name="confirmation" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="btn with-arrow" disabled={busy}>{busy?common.saving:t.setAndContinue}<span className="btn-arrow" aria-hidden="true"><ArrowRight/></span></button>
    <button className="btn outline" type="button" onClick={logout}><LogOut/>{t.signOut}</button>
  </form>;

  if(mobile)return <main className="login login-mobile">
    <div className="login-brand"><BrandMark className="brand-mark"/><span className="cap">WorthSplit</span></div>
    <h1>{t.secureYour}<br/><span className="highlight">{t.account}</span></h1>
    <p className="login-lead">{t.replaceTemporary}</p>
    <div className="flow-spacer"/>
    {form}
  </main>;

  return <main className="login login-desktop">
    <section className="login-hero">
      <div className="login-hero-top"><span className="login-wordmark">WorthSplit</span><span className="cap">{common.privateByInvitation}</span></div>
      <h1>{t.secureYour}<br/>{t.newAccount}</h1>
      <p className="login-hero-lead">{t.replaceTemporaryLong}</p>
    </section>
    <section className="login-form-side">{form}</section>
  </main>;
}
