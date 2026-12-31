import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ArrowRight,Check,Landmark,Pencil,Scale,Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api,newKey } from '../../lib/api';
import { refreshFinancialData } from '../../lib/queryInvalidation';
import { bucketLogo } from '../../lib/bucketLogo';
import { groupByInstitution } from '../../lib/institutions';
import { dateFormat } from '../../lib/language';
import { labels } from '../../i18n/labels';
import { centsToInput,eurosToCents,formatEuro,sanitizeDecimalInput,shownDecimal } from '../../lib/money';
import { WithdrawalConfirm } from '../../components/WithdrawalConfirm';
import { protectedWithdrawals } from '../../lib/withdrawal';
import { FirstMoneySheet } from '../../components/FirstMoneySheet';
import { isFirstMoney } from '../../lib/flows';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { BucketSquare } from '../../components/BucketSquare';
import { Modal } from '../../components/Modal';
import type { Bucket,Dashboard,FlowChoice,Institution } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';
import { common } from '../../i18n/common';
import { institutions as t } from '../../i18n/institutions';

const dateFormatter=dateFormat({day:'numeric',month:'short'});

/** Buckets grouped by where the money is kept, with a check against the balance read there. */
export function InstitutionsPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const institutions=useQuery({queryKey:['institutions'],queryFn:({signal})=>api<{institutions:Institution[]}>('/institutions',{signal})});
  const [checking,setChecking]=useState<Institution|null>(null);
  const [aligning,setAligning]=useState<{institution:Institution;buckets:Bucket[]}|null>(null);
  const loading=dashboard.isLoading||institutions.isLoading;
  const failed=dashboard.isError||institutions.isError;
  const {groups,unassigned}=groupByInstitution(institutions.data?.institutions??[],dashboard.data?.buckets??[]);

  return <SettingsPanel title={t.title} lead={t.lead} footer={mobile?undefined:<span className="foot-note">{t.footNote}</span>}>
    {loading?<div className="skeleton hero"/>:failed?<p className="form-error" role="alert">{t.loadFailed}</p>:groups.length===0?<div className="empty"><span className="empty-icon"><Landmark/></span><h3>{t.none}</h3><p>{t.noneHint}</p><Link className="btn sm" to="/impostazioni/bucket">{t.goToBuckets}</Link></div>:<>
      <div className="manage-list">{groups.map(({institution,buckets})=><InstitutionCard key={institution.name} institution={institution} buckets={buckets} hidden={hidden} onCheck={()=>setChecking(institution)} onAlign={()=>setAligning({institution,buckets})}/>)}</div>
      {unassigned.length>0&&<section className="institution-card" aria-label={t.unassigned}>
        <div className="institution-head"><span className="institution-mark"><Landmark aria-hidden="true"/></span><span className="grow"><strong className="manage-name">{labels.noInstitution}</strong><small>{t.toPlace(unassigned.length)}</small></span></div>
        <ul className="institution-buckets">{unassigned.map(bucket=><li key={bucket.id}><Link to={`/impostazioni/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogo(bucket)}/><span className="grow">{bucket.name}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
      </section>}
      {mobile&&<p className="sub-note">{t.mobileNote}</p>}
    </>}
    {checking&&<CheckSheet institution={checking} onClose={()=>setChecking(null)}/>}
    {aligning&&<AlignSheet institution={aligning.institution} buckets={aligning.buckets} onClose={()=>setAligning(null)}/>}
  </SettingsPanel>;
}

function InstitutionCard({institution,buckets,hidden,onCheck,onAlign}:{institution:Institution;buckets:Bucket[];hidden:boolean;onCheck:()=>void;onAlign:()=>void}){
  const qc=useQueryClient();
  const remove=useMutation({
    mutationFn:()=>api('/institutions/check',{method:'PUT',body:JSON.stringify({institution:institution.name,actualBalanceCents:null})}),
    onSuccess:()=>void qc.invalidateQueries({queryKey:['institutions']}),
  });
  const logoOwner=buckets.find(bucket=>bucket.logoVersion);
  const products=[...new Set(buckets.map(bucket=>bucket.productType).filter(Boolean))].map(type=>labels.productType[type!]);
  const difference=institution.differenceCents===null?null:BigInt(institution.differenceCents);
  return <article className="institution-card">
    <div className="institution-head">
      {logoOwner?<BucketSquare type={logoOwner.type} color={logoOwner.color} size={40} logo={bucketLogo(logoOwner)}/>:<span className="institution-mark"><Landmark aria-hidden="true"/></span>}
      <span className="grow"><strong className="manage-name"><span>{institution.name}</span></strong><small><Facts items={[labels.buckets(buckets.length),products.join(', ')]}/></small></span>
      <span className="mono manage-amount">{formatEuro(institution.balanceCents,hidden)}</span>
    </div>
    <ul className="institution-buckets">{buckets.map(bucket=><li key={bucket.id}><Link to={`/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogo(bucket)}/><span className="grow">{bucket.name}{bucket.accountReference&&<small>{bucket.accountReference}</small>}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
    {institution.actualBalanceCents===null||difference===null
      ?<button type="button" className="text-btn" onClick={onCheck}><Check aria-hidden="true"/>{t.verify}</button>
      :<div className="institution-check">
        <div className="row-between"><span><span className="cap">{t.bankBalance}</span><span className="mono institution-actual">{formatEuro(institution.actualBalanceCents,hidden)}</span></span>
          <span className={`status-chip mono${difference===0n?' on':' neg'}`} role="status">{difference===0n?t.matches:`${difference>0n?'+':'−'}${hidden?'••••':formatEuro(difference<0n?-difference:difference).slice(1)}`}</span></div>
        <small className="field-note">{difference===0n?t.equal:difference>0n?t.bankHasMore:t.bankHasLess}{institution.checkedAt&&t.checkedOn(dateFormatter.format(new Date(institution.checkedAt)))}</small>
        <span className="institution-actions">{difference!==0n&&<button type="button" className="small-action" onClick={onAlign}><Scale aria-hidden="true"/>{t.align}</button>}<button type="button" className="text-btn" onClick={onCheck}><Pencil aria-hidden="true"/>{t.update}</button><button type="button" className="text-btn" onClick={()=>remove.mutate()} disabled={remove.isPending}><Trash2 aria-hidden="true"/>{t.remove}</button></span>
        {remove.isError&&<p className="form-error" role="alert">{t.removeFailed}</p>}
      </div>}
  </article>;
}

function CheckSheet({institution,onClose}:{institution:Institution;onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const [value,setValue]=useState(institution.actualBalanceCents?centsToInput(institution.actualBalanceCents):'');
  const [error,setError]=useState('');
  const save=useMutation({
    mutationFn:(actualBalanceCents:string)=>api('/institutions/check',{method:'PUT',body:JSON.stringify({institution:institution.name,actualBalanceCents})}),
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['institutions']});onClose()},
    onError:()=>setError(t.saveFailed),
  });
  function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    try{save.mutate(eurosToCents(value))}catch(cause){setError((cause as Error).message)}
  }
  return <Modal title={t.balanceIn(institution.name)} onClose={onClose}><form className="stack" onSubmit={submit} noValidate>
    <label>{t.balanceRead}<input inputMode="decimal" enterKeyHint="done" placeholder={shownDecimal('0,00')} autoComplete="off" value={shownDecimal(value)} onChange={event=>{setValue(sanitizeDecimalInput(event.currentTarget.value));setError('')}} aria-invalid={Boolean(error)} required data-auto-focus/></label>
    <small className="field-note">{t.bucketsHold(formatEuro(institution.balanceCents,hidden))}</small>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="edit-actions"><button type="button" className="secondary" onClick={onClose}>{common.cancel}</button><button className="primary" disabled={save.isPending||!value}>{save.isPending?common.saving:t.saveBalance}</button></div>
  </form></Modal>;
}

/**
 * Turns the difference found by a check into an ordinary adjustment on one
 * bucket. The check itself stays read-only: nothing changes until this is confirmed.
 */
function AlignSheet({institution,buckets,onClose}:{institution:Institution;buckets:Bucket[];onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const key=useRef(newKey());
  const difference=BigInt(institution.differenceCents??'0');
  const amount=difference<0n?-difference:difference;
  const adding=difference>0n;
  // Balances cannot go below zero, so a bucket that holds less than what must be taken out is not offered.
  const eligible=(bucket:Bucket)=>adding||BigInt(bucket.balanceCents)>=amount;
  const [selectedId,setSelectedId]=useState(buckets.length===1&&eligible(buckets[0]!)?buckets[0]!.id:'');
  const [error,setError]=useState('');
  const [confirming,setConfirming]=useState(false);
  const [asking,setAsking]=useState(false);
  const selected=buckets.find(bucket=>bucket.id===selectedId);
  const next=selected?BigInt(selected.balanceCents)+difference:0n;
  const save=useMutation({
    mutationFn:(countsAs?:FlowChoice)=>api(`/buckets/${selectedId}/adjust`,{method:'POST',body:JSON.stringify({mode:adding?'add':'subtract',amountCents:amount.toString(),note:t.alignNote,countsAs,idempotencyKey:key.current})}),
    onSuccess:()=>{refreshFinancialData(qc);onClose()},
    onError:()=>setError(t.adjustFailed),
  });
  const withdrawals=protectedWithdrawals([{bucket:selected,cents:-difference}]);
  function record(countsAs?:FlowChoice){setError('');setConfirming(false);setAsking(false);save.mutate(countsAs)}
  function confirm(){
    if(withdrawals.length)setConfirming(true);
    else if(selected&&adding&&isFirstMoney([selected]))setAsking(true);
    else record();
  }
  function choose(id:string){key.current=newKey();setSelectedId(id);setError('')}
  if(confirming)return <WithdrawalConfirm withdrawals={withdrawals} action="align" onConfirm={()=>record()} onCancel={()=>setConfirming(false)}/>;
  if(asking&&selected)return <FirstMoneySheet names={[selected.name]} cents={amount} onChoose={record} onCancel={()=>setAsking(false)}/>;
  return <Modal title={t.alignTitle(institution.name)} onClose={onClose}><div className="stack">
    <p className="align-lead">{t.alignLead(formatEuro(amount,hidden),adding)}</p>
    <div className="sheet-list" role="group" aria-label={t.bucketToAdjust}>{buckets.map(bucket=><button key={bucket.id} type="button" className="sheet-option" aria-pressed={bucket.id===selectedId} disabled={!eligible(bucket)} onClick={()=>choose(bucket.id)}>
      <BucketSquare type={bucket.type} color={bucket.color} logo={bucketLogo(bucket)}/>
      <span>{bucket.name}<small><Facts items={[formatEuro(bucket.balanceCents,hidden),!eligible(bucket)&&t.notEnough]}/></small></span>
    </button>)}</div>
    {selected&&<div className="align-preview" role="status">
      <span className="cap">{t.afterAlign}</span>
      <span className="align-change mono"><span>{formatEuro(selected.balanceCents,hidden)}</span><ArrowRight aria-hidden="true"/><strong>{formatEuro(next,hidden)}</strong></span>
      <small className="field-note">{t.recordsAdjustment(`${adding?'+':'−'}${formatEuro(amount,hidden)}`,t.alignNote)}</small>
      {selected.marketValue&&<small className="field-note">{t.countsAsPaidIn}</small>}
    </div>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="edit-actions"><button type="button" className="secondary" onClick={onClose}>{common.cancel}</button><button type="button" className="primary" disabled={!selected||save.isPending} onClick={confirm}>{save.isPending?common.saving:t.record}</button></div>
  </div></Modal>;
}
