import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Check,ChevronRight,Copy,KeyRound,LockKeyhole,Mail,Pencil,Plus,RefreshCw,Search,ShieldCheck,ShieldOff,Trash2,TriangleAlert,UserCheck,UserX } from 'lucide-react';
import { Link,Navigate,useParams } from 'react-router-dom';
import { api,ApiError } from '../../lib/api';
import { generatePassword,MIN_PASSWORD_LENGTH } from '../../lib/password';
import { useGoBack } from '../../lib/useGoBack';
import { accountStatus,countAccounts } from '../../lib/accountStatus';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { currentLocale,dateFormat,localeNames,locales,type Locale } from '../../lib/language';
import { displayName } from '../../lib/user';
import { Avatar } from '../../components/Avatar';
import { Modal } from '../../components/Modal';
import type { CurrentUser,ManagedUser } from '../../types';
import { SETTINGS_PATH,SettingsPanel } from './SettingsPanel';
import { common } from '../../i18n/common';
import { accounts as t } from '../../i18n/accounts';

const LIST_PATH='/impostazioni/account';
const avatarColors=['#8B7CF6','#3AAED8','#F27A65','#46C987','#E6A44A','#EA6F9A','#46B7A7'];
const dateFormatter=dateFormat({day:'2-digit',month:'2-digit',year:'numeric'});
type CopyStatus='idle'|'copied'|'error';

function mailErrorMessage(caught:unknown){
  if(caught instanceof ApiError&&caught.code==='MAIL_NOT_CONFIGURED')return t.mailNotConfigured;
  if(caught instanceof ApiError&&caught.code==='MAIL_DELIVERY_FAILED')return t.mailFailed;
  return t.sendFailed;
}

function useUsers(){
  return useQuery({queryKey:['admin-users'],queryFn:({signal})=>api<{users:ManagedUser[]}>('/admin/users',{signal})});
}

function avatarStyle(user:ManagedUser){
  if(!user.isActive)return {background:'var(--sf2)',color:'var(--mu)'};
  if(user.role==='admin')return {background:'var(--ac)',color:'var(--aci)'};
  const hash=[...user.id].reduce((sum,char)=>sum+char.charCodeAt(0),0);
  return {background:avatarColors[hash%avatarColors.length],color:'#fff'};
}

const dots={active:'on',waiting:'wait',expired:'wait',disabled:'off'} as const;
/** What to know at a glance next to the name; nothing for a plain account in use. */
function AccountTag({user}:{user:ManagedUser}){
  const {state,label}=accountStatus(user);
  if(state==='active')return user.role==='admin'?<span className="tag ink">{common.admin}</span>:null;
  return <span className={state==='disabled'?'tag':state==='expired'?'tag off':'tag est'}>{label}</span>;
}

/** How many accounts, and how many of them are in use, still to be activated or switched off. */
function AccountsSummary({users}:{users:ManagedUser[]}){
  const {active,waiting,disabled,admins}=countAccounts(users);
  const parts=[{key:'active',label:t.activeCount(active),count:active},{key:'waiting',label:t.waitingCount,count:waiting},{key:'disabled',label:t.disabledCount(disabled),count:disabled}];
  return <section className="hero-tile accounts-hero" aria-label={t.summary}>
    <div className="row-between bottom"><p className="accounts-total">{t.accounts(users.length)}</p><span className="cap">{t.administrators(admins)}</span></div>
    <div className="allocation" aria-hidden="true">{parts.filter(part=>part.count>0).map(part=><span key={part.key} className={part.key} style={{flex:part.count}}/>)}</div>
    <ul>{parts.map(part=><li key={part.key}><i className={part.key} aria-hidden="true"/><b className="mono">{part.count}</b> {part.label}</li>)}</ul>
  </section>;
}

export function UserAvatar({user,size=44}:{user:ManagedUser;size?:number}){
  return <span aria-hidden="true"><Avatar user={user} className="user-avatar-b" style={{...avatarStyle(user),width:size,height:size}}><i className={`status-dot ${dots[accountStatus(user).state]}`}/></Avatar></span>;
}

export function AccountsPage({currentUser}:{currentUser:CurrentUser}){
  const mobile=useMobileLayout();
  const users=useUsers();
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState<ManagedUser|null>(null);
  const list=users.data?.users??[];
  const needle=query.trim().toLowerCase();
  const visible=needle?list.filter(user=>`${displayName(user)} ${user.email}`.toLowerCase().includes(needle)):list;
  const newLink=<Link className={mobile?'ib lime':'btn sm'} to={`${LIST_PATH}/nuovo`} aria-label={mobile?t.newAccount:undefined}><Plus aria-hidden="true"/>{!mobile&&t.createAccount}</Link>;

  return <SettingsPanel title={t.title} action={mobile?newLink:undefined} footer={mobile?undefined:<><span className="foot-note">{t.footNote}</span>{newLink}</>}>
    {users.data&&<AccountsSummary users={list}/>}
    <label className="pill-input"><Search aria-hidden="true"/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder={t.searchHint} aria-label={t.search}/></label>
    {users.isLoading&&<div className="skeleton card"/>}
    {users.isError&&<p className="form-error">{t.loadFailed}</p>}
    <div className="manage-list">{visible.map(user=>{
      const {detail}=accountStatus(user);
      const self=user.id===currentUser.id;
      return <button type="button" className={`manage-row user-row${user.isActive?'':' muted'}`} key={user.id} onClick={()=>setSelected(user)} aria-label={t.actionsFor(displayName(user))}>
        <UserAvatar user={user}/>
        <span className="grow"><strong className="manage-name"><span>{displayName(user)}</span><AccountTag user={user}/></strong><small>{self?t.you(user.email):user.email}</small>{detail&&<small>{detail}</small>}</span>
        <ChevronRight className="row-chevron" aria-hidden="true"/>
      </button>;
    })}</div>
    {users.data&&visible.length===0&&<p className="sub-note">{t.noMatch}</p>}
    <p className="sub-note with-icon"><LockKeyhole aria-hidden="true"/>{t.privacyNote}</p>
    {selected&&<AccountActionsSheet user={selected} currentUser={currentUser} onClose={()=>setSelected(null)}/>}
  </SettingsPanel>;
}

function AccountActionsSheet({user,currentUser,onClose}:{user:ManagedUser;currentUser:CurrentUser;onClose:()=>void}){
  const [title,setTitle]=useState<string>(t.one);
  return <Modal title={title} onClose={onClose}><AccountActions user={user} currentUser={currentUser} onDone={onClose} onTitle={setTitle}/></Modal>;
}

/** Desktop drawer opened from the accounts table. */
export function AccountDetailPage({currentUser}:{currentUser:CurrentUser}){
  const {id}=useParams();
  const mobile=useMobileLayout();
  // On desktop the accounts are a table of the settings home, not a drawer to go back to.
  const back=mobile?LIST_PATH:SETTINGS_PATH;
  const goBack=useGoBack(back);
  const [title,setTitle]=useState<string>(t.one);
  const users=useUsers();
  if(users.isLoading)return <SettingsPanel title={t.one} back={back}><div className="skeleton card"/></SettingsPanel>;
  const user=users.data?.users.find(item=>item.id===id);
  if(!user)return <Navigate to={back} replace/>;
  return <SettingsPanel title={title} back={back}>
    <AccountActions key={user.id} user={user} currentUser={currentUser} onDone={goBack} onTitle={setTitle}/>
  </SettingsPanel>;
}

type ActionView='menu'|'edit'|'role'|'reset'|'link'|'link-done'|'status'|'delete'|{kind:'reset-done';password:string};

function AccountActions({user,currentUser,onDone,onTitle}:{user:ManagedUser;currentUser:CurrentUser;onDone:()=>void;onTitle?:(title:string)=>void}){
  const qc=useQueryClient();
  const [view,setViewState]=useState<ActionView>('menu');
  const [copy,setCopy]=useState<CopyStatus>('idle');
  const self=user.id===currentUser.id;
  const refresh=()=>qc.invalidateQueries({queryKey:['admin-users']});
  const canDelete=user.role==='user'&&!user.isActive;

  function setView(next:ActionView){
    setViewState(next);
    onTitle?.(next==='edit'?t.editData:next==='role'?(user.role==='admin'?t.makeUser:t.makeAdmin):next==='reset'?t.temporaryPassword:next==='link'||next==='link-done'?(linkPurpose==='invite'?t.resendInvite:t.resetPassword):next==='status'?(user.isActive?t.disable:t.enable):next==='delete'?t.deleteAccount:typeof next==='object'?t.passwordReset:t.one);
  }
  const reset=useMutation({
    mutationFn:async()=>{const password=generatePassword();await api(`/admin/users/${user.id}/reset-password`,{method:'POST',body:JSON.stringify({temporaryPassword:password})});return password},
    onSuccess:async password=>{await refresh();setCopy('idle');setView({kind:'reset-done',password})},
  });
  // An account that has not chosen its password yet gets the invitation
  // again; the others a reset link.
  const linkPurpose=user.mustChangePassword?'invite':'reset';
  const sendLink=useMutation({
    mutationFn:()=>api(`/admin/users/${user.id}/password-link`,{method:'POST',body:JSON.stringify({purpose:linkPurpose})}),
    onSuccess:()=>setView('link-done'),
  });
  const toggle=useMutation({mutationFn:()=>api(`/admin/users/${user.id}/status`,{method:'PATCH',body:JSON.stringify({isActive:!user.isActive})}),onSuccess:async()=>{await refresh();onDone()}});
  const remove=useMutation({mutationFn:()=>api(`/admin/users/${user.id}`,{method:'DELETE'}),onSuccess:async()=>{await refresh();onDone()}});
  const changeRole=useMutation({mutationFn:()=>api(`/admin/users/${user.id}/role`,{method:'PATCH',body:JSON.stringify({role:user.role==='admin'?'user':'admin'})}),onSuccess:async()=>{await refresh();onDone()}});
  const edit=useMutation({
    mutationFn:(body:{email:string;firstName:string|null;lastName:string|null})=>api(`/admin/users/${user.id}`,{method:'PATCH',body:JSON.stringify(body)}),
    onSuccess:async()=>{await refresh();onDone()},
  });
  function submitEdit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const text=(name:string)=>String(data.get(name)??'').trim()||null;
    edit.mutate({email:String(data.get('email')??'').trim(),firstName:text('firstName'),lastName:text('lastName')});
  }

  async function copyPassword(password:string){
    try{await navigator.clipboard.writeText(t.credentials(window.location.origin,user.email,password));setCopy('copied')}
    catch{setCopy('error')}
  }

  if(view==='edit')return <form className="sub-form" onSubmit={submitEdit}>
    <div className="grid-2">
      <label className="field"><span className="cap">{t.firstName}</span><span className="input"><input name="firstName" defaultValue={user.firstName??''} maxLength={60} autoComplete="off"/></span></label>
      <label className="field"><span className="cap">{t.lastName}</span><span className="input"><input name="lastName" defaultValue={user.lastName??''} maxLength={60} autoComplete="off"/></span></label>
    </div>
    <div className="field"><label className="cap" htmlFor="account-edit-email">{t.signInEmail}</label><span className="input"><input id="account-edit-email" name="email" type="email" defaultValue={user.email} required maxLength={254} autoComplete="off" aria-describedby="account-edit-email-note"/></span><small id="account-edit-email-note" className="field-note">{t.emailNote}</small></div>
    {edit.isError&&<p className="form-error" role="alert">{edit.error instanceof ApiError&&edit.error.code==='ALREADY_EXISTS'?t.alreadyExists:t.saveFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={edit.isPending}>{common.back}</button><button className="btn" disabled={edit.isPending}>{edit.isPending?common.saving:common.save}</button></div>
  </form>;
  if(view==='role')return <div className="confirm-sheet">
    <span className="confirm-icon">{user.role==='admin'?<ShieldOff aria-hidden="true"/>:<ShieldCheck aria-hidden="true"/>}</span>
    <p>{user.role==='admin'?t.demoteQuestion(displayName(user)):t.promoteQuestion(displayName(user))}</p>
    <small>{user.role==='admin'?t.demoteHint:t.promoteHint}</small>
    {changeRole.isError&&<p className="form-error" role="alert">{changeRole.error instanceof ApiError&&changeRole.error.code==='USER_MUST_BE_ACTIVE'?t.enableFirst:t.failed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={changeRole.isPending}>{common.back}</button><button type="button" className="btn" onClick={()=>changeRole.mutate()} disabled={changeRole.isPending}>{changeRole.isPending?common.saving:user.role==='admin'?t.makeUser:t.makeAdmin}</button></div>
  </div>;
  if(view==='reset')return <div className="confirm-sheet">
    <span className="confirm-icon"><KeyRound aria-hidden="true"/></span>
    <p>{t.newPasswordQuestion(user.email)}</p>
    <small>{t.newPasswordHint}</small>
    {reset.isError&&<p className="form-error" role="alert">{t.resetFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={reset.isPending}>{common.back}</button><button type="button" className="btn" onClick={()=>reset.mutate()} disabled={reset.isPending}>{reset.isPending?t.resetting:t.reset}</button></div>
  </div>;
  if(view==='link')return <div className="confirm-sheet">
    <span className="confirm-icon"><Mail aria-hidden="true"/></span>
    <p>{linkPurpose==='invite'?t.inviteQuestion(user.email):t.linkQuestion(user.email)}</p>
    <small>{linkPurpose==='invite'?t.inviteHint:t.linkHint}</small>
    {sendLink.isError&&<><p className="form-error" role="alert">{mailErrorMessage(sendLink.error)}</p><button type="button" className="text-btn" onClick={()=>{reset.reset();setView('reset')}}>{t.generateTemporary}</button></>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={sendLink.isPending}>{common.back}</button><button type="button" className="btn" onClick={()=>sendLink.mutate()} disabled={sendLink.isPending}>{sendLink.isPending?t.sending:t.send}</button></div>
  </div>;
  if(view==='link-done')return <div className="confirm-sheet">
    <span className="confirm-icon"><Check aria-hidden="true"/></span>
    <p role="status">{t.sentTo(user.email)}</p>
    <div className="confirm-actions"><button type="button" className="btn" onClick={onDone}>{common.done}</button></div>
  </div>;
  if(typeof view==='object')return <div className="confirm-sheet left">
    <div className="credential-card"><div><span className="cap">{common.email}</span><strong>{user.email}</strong></div><div><span className="cap">{t.temporaryPassword}</span><code className="mono">{view.password}</code></div></div>
    <p className="notice est"><TriangleAlert aria-hidden="true"/>{t.shownOnce}</p>
    {copy==='copied'&&<p className="status-message" role="status">{t.credentialsCopied}</p>}
    {copy==='error'&&<p className="form-error" role="alert">{t.copyFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>void copyPassword(view.password)}>{copy==='copied'?<Check aria-hidden="true"/>:<Copy aria-hidden="true"/>}{copy==='copied'?t.copied:t.copyCredentials}</button><button type="button" className="btn" onClick={onDone}>{common.done}</button></div>
  </div>;
  if(view==='status')return <div className="confirm-sheet">
    <span className={`confirm-icon${user.isActive?' danger':''}`}>{user.isActive?<UserX aria-hidden="true"/>:<UserCheck aria-hidden="true"/>}</span>
    <p>{user.isActive?t.disableQuestion(user.email):t.enableQuestion(user.email)}</p>
    <small>{user.isActive?t.disableHint:t.enableHint}</small>
    {toggle.isError&&<p className="form-error" role="alert">{t.failed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={toggle.isPending}>{common.back}</button><button type="button" className={user.isActive?'btn danger':'btn'} onClick={()=>toggle.mutate()} disabled={toggle.isPending}>{toggle.isPending?common.saving:user.isActive?t.disableShort:t.enableShort}</button></div>
  </div>;
  if(view==='delete')return <div className="confirm-sheet">
    <span className="confirm-icon danger"><Trash2 aria-hidden="true"/></span>
    <p>{t.deleteQuestion(user.email)}</p>
    <small>{t.deleteHint}</small>
    {remove.isError&&<p className="form-error" role="alert">{remove.error instanceof ApiError&&remove.error.code==='USER_MUST_BE_DISABLED'?t.disableFirst:t.deleteFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setView('menu')} disabled={remove.isPending}>{common.back}</button><button type="button" className="btn danger" onClick={()=>remove.mutate()} disabled={remove.isPending}>{remove.isPending?common.deleting:t.deleteForever}</button></div>
  </div>;

  return <div className="account-actions">
    <div className="account-who"><UserAvatar user={user} size={52}/><span className="grow"><strong className="manage-name"><span>{displayName(user)}</span><AccountTag user={user}/></strong><small>{user.email}</small>{accountStatus(user).detail&&<small>{accountStatus(user).detail}</small>}</span></div>
    <dl className="kv-list">
      <div><dt className="cap">{t.role}</dt><dd>{user.role==='admin'?t.administrator:t.user}</dd></div>
      <div><dt className="cap">{t.created}</dt><dd className="mono">{dateFormatter.format(new Date(user.createdAt))}</dd></div>
      <div><dt className="cap">{t.financialData}</dt><dd className="mu with-icon"><LockKeyhole aria-hidden="true"/>{t.notVisible}</dd></div>
    </dl>
    {self?<p className="sub-note">{t.ownAccount}</p>:user.role==='admin'?<div className="option-list">
      <button type="button" className="option" onClick={()=>{changeRole.reset();setView('role')}}><span className="option-icon"><ShieldOff aria-hidden="true"/></span><span className="grow"><strong>{t.makeUser}</strong><small>{t.makeUserHint}</small></span><ChevronRight aria-hidden="true"/></button>
      <p className="sub-note with-icon"><ShieldCheck aria-hidden="true"/>{t.adminLocked}</p>
    </div>:<div className="option-list">
      <button type="button" className="option" onClick={()=>{edit.reset();setView('edit')}}><span className="option-icon"><Pencil aria-hidden="true"/></span><span className="grow"><strong>{t.editData}</strong><small>{t.editHint}</small></span><ChevronRight aria-hidden="true"/></button>
      {user.isActive&&<button type="button" className="option" onClick={()=>{sendLink.reset();setView('link')}}><span className="option-icon">{linkPurpose==='invite'?<Mail aria-hidden="true"/>:<KeyRound aria-hidden="true"/>}</span><span className="grow"><strong>{linkPurpose==='invite'?t.resendInvite:t.resetPassword}</strong><small>{t.linkOption}</small></span><ChevronRight aria-hidden="true"/></button>}
      {user.isActive&&<button type="button" className="option" onClick={()=>{changeRole.reset();setView('role')}}><span className="option-icon"><ShieldCheck aria-hidden="true"/></span><span className="grow"><strong>{t.makeAdmin}</strong><small>{t.makeAdminHint}</small></span><ChevronRight aria-hidden="true"/></button>}
      <button type="button" className={`option${user.isActive?' neg':''}`} onClick={()=>setView('status')}><span className="option-icon">{user.isActive?<UserX aria-hidden="true"/>:<UserCheck aria-hidden="true"/>}</span><span className="grow"><strong>{user.isActive?t.disable:t.enable}</strong><small>{user.isActive?t.disableOption:t.enableOption}</small></span><ChevronRight aria-hidden="true"/></button>
      {canDelete&&<button type="button" className="option neg" onClick={()=>{remove.reset();setView('delete')}}><span className="option-icon"><Trash2 aria-hidden="true"/></span><span className="grow"><strong>{t.deleteForever}</strong><small>{t.deleteOption}</small></span><ChevronRight aria-hidden="true"/></button>}
    </div>}
  </div>;
}

export function AccountCreatePage(){
  const qc=useQueryClient();
  const goBack=useGoBack(LIST_PATH);
  const [email,setEmail]=useState('');
  const [firstName,setFirstName]=useState('');
  const [lastName,setLastName]=useState('');
  const [role,setRole]=useState<ManagedUser['role']>('user');
  const [locale,setLocale]=useState<Locale>(currentLocale);
  const [delivery,setDelivery]=useState<'invite'|'password'>('invite');
  const [password,setPassword]=useState(()=>generatePassword());
  const [error,setError]=useState('');
  const [created,setCreated]=useState<{user:ManagedUser;password:string}|null>(null);
  const [invited,setInvited]=useState<{user:ManagedUser;sent:boolean}|null>(null);
  const [copy,setCopy]=useState<CopyStatus>('idle');
  const create=useMutation({
    mutationFn:()=>api<{user:ManagedUser;inviteSent?:boolean}>('/admin/users',{method:'POST',body:JSON.stringify({email,...(delivery==='password'?{temporaryPassword:password}:{}),firstName:firstName.trim()||null,lastName:lastName.trim()||null,role,locale})}),
    onSuccess:async result=>{
      await qc.invalidateQueries({queryKey:['admin-users']});setCopy('idle');
      if(delivery==='invite')setInvited({user:result.user,sent:result.inviteSent===true});
      else setCreated({user:result.user,password});
    },
    onError:caught=>setError(caught instanceof ApiError&&caught.code==='ALREADY_EXISTS'?t.alreadyExists:caught instanceof ApiError&&caught.code==='MAIL_NOT_CONFIGURED'?mailErrorMessage(caught):t.createFailed),
  });

  function submit(event:FormEvent){
    event.preventDefault();setError('');
    if(delivery==='password'&&password.length<MIN_PASSWORD_LENGTH){setError(t.passwordTooShort(MIN_PASSWORD_LENGTH));return}
    create.mutate();
  }
  async function copyCredentials(target:'all'|'email'|'password'){
    if(!created)return;
    const text=target==='email'?created.user.email:target==='password'?created.password:t.credentials(window.location.origin,created.user.email,created.password);
    try{await navigator.clipboard.writeText(text);setCopy('copied')}catch{setCopy('error')}
  }

  if(invited)return <SettingsPanel section={t.title} title={t.accountCreated} back={LIST_PATH} closeIcon footer={<button type="button" className="btn" onClick={goBack}>{common.done}</button>}>
    <span className="success-badge" aria-hidden="true">{invited.sent?<Mail/>:<Check/>}</span>
    {invited.sent
      ?<p className="sub-lead center" role="status">{t.invited(invited.user.email,invited.user.firstName)}</p>
      :<p className="notice est" role="alert"><TriangleAlert aria-hidden="true"/>{t.inviteNotSent}</p>}
  </SettingsPanel>;

  if(created)return <SettingsPanel section={t.title} title={t.accountCreated} back={LIST_PATH} closeIcon footer={<div className="foot-stack"><button type="button" className="btn outline" onClick={()=>void copyCredentials('all')}>{copy==='copied'?<Check aria-hidden="true"/>:<Copy aria-hidden="true"/>}{copy==='copied'?t.allCopied:t.copyAll}</button><button type="button" className="btn" onClick={goBack}>{common.done}</button></div>}>
    <span className="success-badge" aria-hidden="true"><Check/></span>
    <p className="sub-lead center">{t.handOver(created.user.firstName)}</p>
    <div className="credential-card" aria-label={t.newCredentials}>
      <div><span className="cap">{common.email}</span><strong>{created.user.email}</strong><button type="button" className="act-btn" onClick={()=>void copyCredentials('email')} aria-label={t.copyEmail}><Copy aria-hidden="true"/></button></div>
      <div><span className="cap">{t.temporaryPassword}</span><code className="mono">{created.password}</code><button type="button" className="act-btn" onClick={()=>void copyCredentials('password')} aria-label={t.copyPassword}><Copy aria-hidden="true"/></button></div>
      <div><span className="cap">{t.role}</span><strong>{created.user.role==='admin'?t.administrator:t.user}</strong></div>
    </div>
    <p className="notice est"><TriangleAlert aria-hidden="true"/>{t.shownOnceLong}</p>
    {copy==='copied'&&<p className="status-message" role="status">{t.copiedToClipboard}</p>}
    {copy==='error'&&<p className="form-error" role="alert">{t.copyFailedLong}</p>}
  </SettingsPanel>;

  return <SettingsPanel section={t.title} title={t.newAccount} back={LIST_PATH} closeIcon lead={t.createLead} footer={<button type="submit" form="account-form" className="btn" disabled={create.isPending}>{create.isPending?t.creating:delivery==='invite'?t.createAndInvite:t.createAccount}</button>}>
    <form id="account-form" className="sub-form" onSubmit={submit}>
      <div className="grid-2">
        <label className="field"><span className="cap">{t.firstName}</span><span className="input on-surface"><input name="firstName" value={firstName} onChange={event=>setFirstName(event.target.value)} maxLength={60} autoComplete="off"/></span></label>
        <label className="field"><span className="cap">{t.lastName}</span><span className="input on-surface"><input name="lastName" value={lastName} onChange={event=>setLastName(event.target.value)} maxLength={60} autoComplete="off"/></span></label>
      </div>
      <label className="field"><span className="cap">{t.signInEmail}</span><span className="input on-surface"><input name="email" type="email" autoComplete="off" required value={email} onChange={event=>{setEmail(event.target.value);setError('')}} placeholder={t.emailExample}/></span></label>
      <div className="field"><span className="cap" id="account-delivery">{t.access}</span><div className="role-cards" role="radiogroup" aria-labelledby="account-delivery">
        <button type="button" role="radio" aria-checked={delivery==='invite'} className="role-card" onClick={()=>{setDelivery('invite');setError('')}}><strong>{t.inviteOption}</strong><small>{t.inviteOptionHint}</small></button>
        <button type="button" role="radio" aria-checked={delivery==='password'} className="role-card" onClick={()=>{setDelivery('password');setError('')}}><strong>{t.temporaryPassword}</strong><small>{t.passwordOptionHint}</small></button>
      </div></div>
      {delivery==='password'&&<div className="field"><label className="cap" htmlFor="temporary-password">{t.temporaryPassword}</label><span className="input on-surface"><KeyRound aria-hidden="true"/><input id="temporary-password" name="temporaryPassword" className="mono" autoComplete="off" spellCheck={false} minLength={MIN_PASSWORD_LENGTH} maxLength={128} required value={password} onChange={event=>{setPassword(event.target.value);setError('')}}/><button type="button" className="act-btn" onClick={()=>{setPassword(generatePassword());setError('')}} aria-label={t.generate} title={t.generateShort}><RefreshCw aria-hidden="true"/></button></span><small className="field-note">{t.passwordNote(MIN_PASSWORD_LENGTH)}</small></div>}
      <div className="field"><span className="cap" id="account-language">{common.appLanguage}</span><div className="pills" role="radiogroup" aria-labelledby="account-language">{locales.map(item=><button key={item} type="button" role="radio" lang={item} aria-checked={locale===item} onClick={()=>setLocale(item)}>{localeNames[item]}</button>)}</div><small className="field-note">{t.languageNote}</small></div>
      <div className="field"><span className="cap" id="account-role">{t.role}</span><div className="role-cards" role="radiogroup" aria-labelledby="account-role">
        <button type="button" role="radio" aria-checked={role==='user'} className="role-card" onClick={()=>setRole('user')}><strong>{t.user}</strong><small>{t.userHint}</small></button>
        <button type="button" role="radio" aria-checked={role==='admin'} className="role-card" onClick={()=>setRole('admin')}><strong>{common.admin}</strong><small>{t.adminHint}</small></button>
      </div><small className="field-note">{t.emptyNote}</small></div>
      {error&&<p className="form-error" role="alert">{error}</p>}
    </form>
  </SettingsPanel>;
}
