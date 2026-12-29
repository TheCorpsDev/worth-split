import { useRef,useState,type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera,Check,ChevronRight,KeyRound,LockKeyhole,X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api,ApiError } from '../../lib/api';
import { MIN_PASSWORD_LENGTH,passwordStrength } from '../../lib/password';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { displayName } from '../../lib/user';
import { prepareAvatar } from '../../lib/avatarImage';
import { Avatar } from '../../components/Avatar';
import { PasswordInput } from '../../components/PasswordInput';
import type { CurrentUser } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { profile as t } from '../../i18n/profile';

const genders=['male','female',null] as const;

export function ProfilePage({user}:{user:CurrentUser}){
  const qc=useQueryClient();
  const mobile=useMobileLayout();
  const [gender,setGender]=useState<CurrentUser['gender']>(user.gender);
  const [firstName,setFirstName]=useState(user.firstName??'');
  const [lastName,setLastName]=useState(user.lastName??'');
  const [busy,setBusy]=useState(false);
  const [saved,setSaved]=useState(false);
  // Nothing to save, nothing to press: the button also says when it is done, so the page never moves.
  const changed=firstName.trim()!==(user.firstName??'')||lastName.trim()!==(user.lastName??'')||gender!==user.gender;
  const [message,setMessage]=useState<{text:string;error?:boolean}|null>(null);
  const [photoBusy,setPhotoBusy]=useState(false);
  const fileInput=useRef<HTMLInputElement>(null);

  async function changePhoto(request:()=>Promise<{user:CurrentUser}>,done:string){
    setPhotoBusy(true);setMessage(null);
    try{
      qc.setQueryData(['me'],await request());
      void qc.invalidateQueries({queryKey:['admin-users']});
      setMessage({text:done});
    }catch(caught){
      const text=caught instanceof ApiError
        ?caught.code==='AVATAR_TOO_LARGE'?t.photoTooLarge:caught.code==='AVATAR_INVALID'?t.photoInvalid:t.photoFailed
        :(caught as Error).message||t.photoFailed;
      setMessage({text,error:true});
    }finally{setPhotoBusy(false)}
  }
  function upload(file:File){
    void changePhoto(async()=>api<{user:CurrentUser}>('/profile/avatar',{method:'PUT',body:JSON.stringify({image:await prepareAvatar(file)})}),t.photoUpdated);
  }
  function removePhoto(){
    void changePhoto(()=>api<{user:CurrentUser}>('/profile/avatar',{method:'DELETE'}),t.photoRemoved);
  }

  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!changed)return;
    setBusy(true);
    try{
      const result=await api<{user:CurrentUser}>('/profile',{method:'PATCH',body:JSON.stringify({
        firstName,lastName,gender,
      })});
      qc.setQueryData(['me'],result);
      void qc.invalidateQueries({queryKey:['admin-users']});
      setMessage(null);setSaved(true);
    }catch{setMessage({text:t.updateFailed,error:true})}finally{setBusy(false)}
  }

  return <SettingsPanel title={mobile?t.profile:t.profileAndSecurity} footer={<button type="submit" form="profile-form" className="btn" disabled={busy||!changed} aria-busy={busy}>{saved&&!changed?<><Check aria-hidden="true"/>{t.saved}</>:t.saveProfile}</button>}>
    <section className="hero-tile profile-hero">
      <button type="button" className="avatar-button" onClick={()=>fileInput.current?.click()} disabled={photoBusy} aria-label={user.avatarVersion?t.changePhotoLabel:t.addPhotoLabel}>
        <Avatar user={user} className="settings-avatar big"/>
        <span className="avatar-badge" aria-hidden="true"><Camera/></span>
      </button>
      <div className="settings-profile-text">
        <strong>{displayName(user)}</strong><small>{user.role==='admin'?t.administrator:t.user}</small>
        <span className="photo-actions"><button type="button" onClick={()=>fileInput.current?.click()} disabled={photoBusy}>{photoBusy?t.loading:user.avatarVersion?t.changePhoto:t.addPhoto}</button>{user.avatarVersion&&<button type="button" onClick={removePhoto} disabled={photoBusy}>{t.remove}</button>}</span>
      </div>
      <input ref={fileInput} hidden type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)upload(file)}}/>
    </section>
    <form id="profile-form" className="sub-form" onSubmit={save}>
      <div className="grid-2">
        <label className="field"><span className="cap">{t.firstName}</span><span className="input on-surface"><input name="firstName" value={firstName} onChange={event=>setFirstName(event.target.value)} maxLength={60} autoComplete="given-name"/></span></label>
        <label className="field"><span className="cap">{t.lastName}</span><span className="input on-surface"><input name="lastName" value={lastName} onChange={event=>setLastName(event.target.value)} maxLength={60} autoComplete="family-name"/></span></label>
      </div>
      <div className="field"><label className="cap" htmlFor="profile-email">{t.signInEmail}</label><span className="input locked"><LockKeyhole aria-hidden="true"/><input id="profile-email" value={user.email} disabled aria-describedby="profile-email-note"/></span><small id="profile-email-note" className="field-note">{t.emailNote}</small></div>
      <div className="field"><span className="cap" id="profile-gender">{t.gender}</span><div className="pills" role="radiogroup" aria-labelledby="profile-gender">{genders.map(option=><button key={option??'unspecified'} type="button" role="radio" aria-checked={gender===option} onClick={()=>setGender(option)}>{t.genders[option??'unspecified']}</button>)}</div></div>
      <span className="sr-only" role="status">{saved&&!changed?t.updated:''}</span>
      {message&&<p className={message.error?'form-error':'status-message'} role={message.error?'alert':'status'}>{message.text}</p>}
    </form>
    {mobile
      ?<Link className="link-tile" to="/impostazioni/password"><span className="link-tile-icon"><KeyRound aria-hidden="true"/></span><span className="grow"><strong>{t.changePassword}</strong><small>{t.otherSessions}</small></span><ChevronRight aria-hidden="true"/></Link>
      :<><div className="cap sub-section">{t.changePassword}</div><PasswordForm embedded/></>}
  </SettingsPanel>;
}

export function PasswordPage(){
  return <SettingsPanel title={t.changePassword} back="/impostazioni/profilo" lead={t.passwordLead}>
    <PasswordForm/>
  </SettingsPanel>;
}

function PasswordForm({embedded=false}:{embedded?:boolean}){
  const qc=useQueryClient();
  const [current,setCurrent]=useState('');
  const [next,setNext]=useState('');
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const strength=passwordStrength(next);
  const rules=[
    {ok:next.length>=MIN_PASSWORD_LENGTH,label:t.atLeast(MIN_PASSWORD_LENGTH)},
    {ok:next.length>0&&next!==current,label:t.different},
    {ok:next.length>0&&next===confirmation,label:t.matching},
  ];

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(next!==confirmation){setError(t.mismatch);return}
    setBusy(true);setError('');setMessage('');
    try{
      await api('/profile/password',{method:'POST',body:JSON.stringify({currentPassword:current,newPassword:next})});
      setCurrent('');setNext('');setConfirmation('');
      setMessage(t.passwordUpdated);
      // The server has just revoked them.
      void qc.invalidateQueries({queryKey:['agent-keys']});
    }catch(caught){
      if(caught instanceof ApiError&&caught.code==='CURRENT_PASSWORD_INVALID')setError(t.wrongCurrent);
      else if(caught instanceof ApiError&&caught.code==='PASSWORD_UNCHANGED')setError(t.sameAsCurrent);
      else setError(t.passwordFailed);
    }finally{setBusy(false)}
  }

  const button=<button className={embedded?'btn ink sm':'btn'} disabled={busy}>{busy?t.updating:t.updatePassword}</button>;
  return <form className={`sub-form${embedded?' tile':' fill'}`} onSubmit={submit} aria-busy={busy}>
    <label className="field"><span className="cap">{t.currentPassword}</span><PasswordInput name="currentPassword" autoComplete="current-password" required value={current} onChange={event=>{setCurrent(event.target.value);setError('')}}/></label>
    <label className="field"><span className="cap">{t.newPassword}</span><PasswordInput name="newPassword" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} maxLength={128} required value={next} onChange={event=>{setNext(event.target.value);setError('')}}/></label>
    <label className="field"><span className="cap">{t.repeatPassword}</span><PasswordInput name="confirmation" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} maxLength={128} required value={confirmation} onChange={event=>{setConfirmation(event.target.value);setError('')}}/></label>
    <div className="strength" aria-live="polite"><span className="strength-bar" data-score={strength.score} aria-hidden="true"><i/><i/><i/><i/></span><span className="mono">{next?strength.label:'—'}</span></div>
    <ul className="rule-list">{rules.map(rule=><li key={rule.label} className={rule.ok?'ok':''}><span className="rule-dot" aria-hidden="true">{rule.ok?<Check/>:<X/>}</span>{rule.label}<span className="visually-hidden">{rule.ok?t.ruleMet:t.ruleMissing}</span></li>)}</ul>
    {error&&<p className="form-error" role="alert">{error}</p>}
    {message&&<p className="status-message" role="status">{message}</p>}
    {!embedded&&<div className="flow-spacer"/>}
    {embedded?button:<div className="flow-foot">{button}</div>}
  </form>;
}
