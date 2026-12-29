import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Bot,Check,Copy,Eye,Plus,ShieldCheck,Trash2,TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api,ApiError } from '../../lib/api';
import { dateFormat } from '../../lib/language';
import { useGoBack } from '../../lib/useGoBack';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { Facts } from '../../components/Facts';
import { Modal } from '../../components/Modal';
import { PasswordInput } from '../../components/PasswordInput';
import type { AgentKey } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { common } from '../../i18n/common';
import { agents as t } from '../../i18n/agents';

const LIST_PATH='/impostazioni/agenti';
/** The server refuses more. */
const MAX_KEYS=10;
const lifetimes=['90_days','1_year','never'] as const;
const dayFormatter=dateFormat({day:'2-digit',month:'2-digit',year:'numeric'});
const momentFormatter=dateFormat({day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

type Credential='key'|'command'|'address';

function useAgentKeys(){
  return useQuery({queryKey:['agent-keys'],queryFn:({signal})=>api<{keys:AgentKey[]}>('/agent-keys',{signal})});
}

/** What an assistant can do and what leaves the server: shown before a key exists, not after. */
function AgentFacts(){
  return <div className="agent-facts">
    <p className="sub-note with-icon"><ShieldCheck aria-hidden="true"/>{t.readOnly}</p>
    <p className="sub-note with-icon"><Eye aria-hidden="true"/>{t.privacy}</p>
  </div>;
}

/** Personal keys that let an AI assistant read this account. */
export function AgentsPage(){
  const mobile=useMobileLayout();
  const keys=useAgentKeys();
  const [revoking,setRevoking]=useState<AgentKey|null>(null);
  const list=keys.data?.keys??[];
  const full=list.length>=MAX_KEYS;
  const newLink=keys.data&&!full&&list.length>0&&<Link className={mobile?'ib lime':'btn sm'} to={`${LIST_PATH}/nuova`} aria-label={mobile?t.new:undefined}><Plus aria-hidden="true"/>{!mobile&&t.new}</Link>;

  return <SettingsPanel title={t.title} lead={t.lead} action={mobile?newLink:undefined} footer={mobile||!list.length?undefined:<><span className="foot-note">{t.footNote}</span>{newLink}</>}>
    {keys.isLoading?<div className="skeleton card"/>:keys.isError?<p className="form-error" role="alert">{t.loadFailed}</p>:list.length===0
      ?<div className="empty"><span className="empty-icon"><Bot aria-hidden="true"/></span><h3>{t.none}</h3><p>{t.noneHint}</p><Link className="btn sm" to={`${LIST_PATH}/nuova`}>{t.create}</Link></div>
      :<ul className="manage-list agent-keys">{list.map(key=><AgentKeyRow key={key.id} item={key} onRevoke={()=>setRevoking(key)}/>)}</ul>}
    {full&&<p className="sub-note" role="status">{t.limit(MAX_KEYS)}</p>}
    <AgentFacts/>
    {mobile&&list.length>0&&<p className="sub-note">{t.footNote}</p>}
    {revoking&&<RevokeSheet item={revoking} onClose={()=>setRevoking(null)}/>}
  </SettingsPanel>;
}

function AgentKeyRow({item,onRevoke}:{item:AgentKey;onRevoke:()=>void}){
  const [now]=useState(()=>Date.now());
  const expired=item.expiresAt!==null&&Date.parse(item.expiresAt)<=now;
  const day=item.expiresAt&&dayFormatter.format(new Date(item.expiresAt));
  return <li className={`manage-row${expired?' muted':''}`}>
    <span className="grow">
      <strong className="manage-name"><span>{item.name}</span></strong>
      <small>{item.lastUsedAt?t.lastUsed(momentFormatter.format(new Date(item.lastUsedAt))):t.neverUsed}</small>
      <small><Facts items={[day?expired?t.expired(day):t.expires(day):t.noExpiry,t.endsWith(item.lastFour)]}/></small>
    </span>
    <button type="button" className="act-btn neg" onClick={onRevoke} aria-label={t.revokeKey(item.name)} title={t.revoke}><Trash2 aria-hidden="true"/></button>
  </li>;
}

function RevokeSheet({item,onClose}:{item:AgentKey;onClose:()=>void}){
  const qc=useQueryClient();
  const revoke=useMutation({
    mutationFn:async()=>{
      try{await api(`/agent-keys/${item.id}`,{method:'DELETE'})}
      // Already revoked from another device: there is nothing left to do.
      catch(caught){if(!(caught instanceof ApiError&&caught.status===404))throw caught}
    },
    onSuccess:()=>{
      qc.setQueryData<{keys:AgentKey[]}>(['agent-keys'],current=>current&&{keys:current.keys.filter(key=>key.id!==item.id)});
      void qc.invalidateQueries({queryKey:['agent-keys']});
      onClose();
    },
  });
  return <Modal title={t.revokeTitle} onClose={onClose}><div className="confirm-sheet">
    <span className="confirm-icon danger"><Trash2 aria-hidden="true"/></span>
    <p>{t.revokeQuestion(item.name)}</p>
    <small>{t.revokeHint}</small>
    {revoke.isError&&<p className="form-error" role="alert">{t.revokeFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onClose} disabled={revoke.isPending}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>revoke.mutate()} disabled={revoke.isPending}>{revoke.isPending?t.revoking:t.revoke}</button></div>
  </div></Modal>;
}

function createError(caught:unknown){
  if(!(caught instanceof ApiError))return t.createFailed;
  if(caught.code==='CURRENT_PASSWORD_INVALID')return t.wrongPassword;
  if(caught.code==='AGENT_KEY_LIMIT')return t.limit(MAX_KEYS);
  return caught.status===429?t.tooMany:t.createFailed;
}

export function AgentKeyCreatePage(){
  const qc=useQueryClient();
  const goBack=useGoBack(LIST_PATH);
  const [name,setName]=useState('');
  const [lifetime,setLifetime]=useState<typeof lifetimes[number]>('1_year');
  const [password,setPassword]=useState('');
  const create=useMutation({
    mutationFn:()=>api<{key:AgentKey;token:string}>('/agent-keys',{method:'POST',body:JSON.stringify({name:name.trim(),expiresIn:lifetime,password})}),
    // The key is in the answer: it must not outlive this page in memory.
    gcTime:0,
    onSuccess:()=>{setPassword('');void qc.invalidateQueries({queryKey:['agent-keys']})},
  });
  function submit(event:FormEvent){event.preventDefault();create.mutate()}

  if(create.data)return <AgentKeyCreated token={create.data.token} onDone={goBack}/>;

  return <SettingsPanel section={t.title} title={t.new} back={LIST_PATH} closeIcon lead={t.createLead} footer={<button type="submit" form="agent-key-form" className="btn" disabled={create.isPending}>{create.isPending?t.creating:t.create}</button>}>
    <form id="agent-key-form" className="sub-form" onSubmit={submit} aria-busy={create.isPending}>
      <label className="field"><span className="cap">{common.name}</span><span className="input on-surface"><input name="agentName" value={name} onChange={event=>setName(event.target.value)} required pattern=".*\S.*" maxLength={60} autoComplete="off" placeholder={t.nameExample}/></span></label>
      <div className="field"><span className="cap" id="agent-lifetime">{t.lifetime}</span><div className="pills" role="radiogroup" aria-labelledby="agent-lifetime">{lifetimes.map(item=><button key={item} type="button" role="radio" aria-checked={lifetime===item} onClick={()=>setLifetime(item)}>{t.lifetimes[item]}</button>)}</div></div>
      <div className="field agent-password"><label className="cap" htmlFor="agent-password">{common.password}</label><PasswordInput id="agent-password" name="password" autoComplete="current-password" required maxLength={128} value={password} onChange={event=>{setPassword(event.target.value);if(create.isError)create.reset()}} aria-describedby="agent-password-note"/><small id="agent-password-note" className="field-note">{t.passwordNote}</small></div>
      {create.isError&&<p className="form-error" role="alert">{createError(create.error)}</p>}
      <AgentFacts/>
    </form>
  </SettingsPanel>;
}

function AgentKeyCreated({token,onDone}:{token:string;onDone:()=>void}){
  const [copied,setCopied]=useState<{what:Credential;ok:boolean}|null>(null);
  const address=`${window.location.origin}/api/mcp`;
  const texts:Record<Credential,string>={key:token,address,command:`claude mcp add --transport http --scope user worth-split ${address} --header "Authorization: Bearer ${token}"`};
  async function copy(what:Credential){
    try{await navigator.clipboard.writeText(texts[what]);setCopied({what,ok:true})}catch{setCopied({what,ok:false})}
  }
  // The outcome stays next to the button: at the end of the page the footer would cover it.
  const credential=(what:Credential,title:string,copyLabel:string,hint?:string)=>{
    const outcome=copied?.what===what?copied:null;
    return <div>
      <span className="cap">{title}</span><code className="mono">{texts[what]}</code>
      <button type="button" className="act-btn" onClick={()=>void copy(what)} aria-label={copyLabel} title={copyLabel}>{outcome?.ok?<Check aria-hidden="true"/>:<Copy aria-hidden="true"/>}</button>
      <small className={`copy-result${outcome?.ok===false?' failed':''}`} role="status">{outcome&&(outcome.ok?t.copied[what]:t.copyFailed)}</small>
      {hint&&<small className="field-note">{hint}</small>}
    </div>;
  };

  return <SettingsPanel section={t.title} title={t.created} back={LIST_PATH} closeIcon footer={<button type="button" className="btn" onClick={onDone}>{common.done}</button>}>
    <p className="notice est"><TriangleAlert aria-hidden="true"/>{t.shownOnce}</p>
    <div className="credential-card agent-credentials">
      {credential('key',t.key,t.copyKey)}
      {credential('command',t.claudeCode,t.copyCommand,t.claudeCodeHint)}
      {credential('address',t.address,t.copyAddress,t.addressHint)}
    </div>
  </SettingsPanel>;
}
