import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { EyeOff,History as HistoryIcon,Lock,MoreHorizontal,PencilLine,Power,Trash2,TrendingUp } from 'lucide-react';
import { Link,Navigate,useParams } from 'react-router-dom';
import { api,newKey } from '../lib/api';
import { formatEuro,formatPercent,percent,safeCents } from '../lib/money';
import { labels } from '../i18n/labels';
import { useGoBack } from '../lib/useGoBack';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { bucketLogo } from '../lib/bucketLogo';
import { placementParts } from '../lib/institutions';
import { Facts } from '../components/Facts';
import { needsUpdate } from '../lib/updateReminder';
import type { Bucket,Dashboard,FlowChoice } from '../types';
import { FlowHeader } from '../components/FlowHeader';
import { Money } from '../components/Money';
import { AmountEntry } from '../components/AmountEntry';
import { Keypad } from '../components/Keypad';
import { BucketSquare } from '../components/BucketSquare';
import { MarketValueLink } from '../components/MarketValue';
import { invitesMarketValue,marketValuePath } from '../lib/marketValue';
import { GoalProgress } from '../components/GoalProgress';
import { Modal } from '../components/Modal';
import { UpdateReminderNotice } from '../components/UpdateReminderNotice';
import { DeleteBucketModal } from '../components/DeleteBucketModal';
import { WithdrawalConfirm } from '../components/WithdrawalConfirm';
import { protectedWithdrawals } from '../lib/withdrawal';
import { FirstMoneySheet } from '../components/FirstMoneySheet';
import { isFirstMoney } from '../lib/flows';
import { bucket as t,type BucketMode as Mode } from '../i18n/bucket';
import { common } from '../i18n/common';

const modes:Mode[]=['add','subtract','set'];

export function BucketDetail(){
  const {id}=useParams();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  if(dashboard.isLoading)return <div className="flow"><div className="skeleton hero"/></div>;
  const bucket=dashboard.data?.buckets.find(item=>item.id===id);
  if(!bucket||!dashboard.data)return <Navigate to="/" replace/>;
  return <BucketDetailView key={bucket.id} bucket={bucket} totalCents={dashboard.data.totalCents}/>;
}

function BucketDetailView({bucket,totalCents}:{bucket:Bucket;totalCents:string}){
  const qc=useQueryClient();
  const goBack=useGoBack('/');
  const {hidden}=useAmountPrivacy();
  const [mode,setMode]=useState<Mode>(needsUpdate(bucket)&&!bucket.marketValue?'set':'add');
  const [amount,setAmount]=useState('');
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [sheet,setSheet]=useState<'actions'|'delete'|null>(null);
  const [confirming,setConfirming]=useState(false);
  const [asking,setAsking]=useState(false);
  const key=useRef(newKey());
  const logo=bucketLogo(bucket);
  const balance=BigInt(bucket.balanceCents);
  const plannedCents=BigInt(bucket.plannedExpenseCents??'0');
  const cents=safeCents(amount);
  const next=mode==='add'?balance+cents:mode==='subtract'?balance-cents:amount===''?balance:cents;
  const unchanged=mode==='set'?(amount===''||next===balance):cents<=0n;
  const adjust=useMutation({
    // JSON tralascia countsAs quando non si è chiesto nulla.
    mutationFn:(countsAs?:FlowChoice)=>api(`/buckets/${bucket.id}/adjust`,{method:'POST',body:JSON.stringify({mode,amountCents:cents.toString(),note:note.trim(),countsAs,idempotencyKey:key.current})}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
    onError:()=>setError(mode==='subtract'||next<0n?t.negativeRefused:common.failed),
  });
  const visibility=useMutation({
    mutationFn:(includeInTotal:boolean)=>api(`/buckets/${bucket.id}/total-visibility`,{method:'PATCH',body:JSON.stringify({includeInTotal})}),
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['dashboard']});void qc.invalidateQueries({queryKey:['trends']});setSheet(null)},
  });
  function change(value:string){key.current=newKey();setAmount(value);setError('')}
  function submit(event:FormEvent){
    event.preventDefault();
    if(unchanged)return;
    if(next<0n){setError(t.negative);return}
    // Money leaving a protected bucket needs one more yes.
    const loss=mode==='subtract'?cents:mode==='set'?balance-next:0n;
    if(protectedWithdrawals([{bucket,cents:loss}]).length){setConfirming(true);return}
    if(next>balance&&isFirstMoney([bucket])){setAsking(true);return}
    adjust.mutate(undefined);
  }
  const prefix=mode==='add'?'+':mode==='subtract'?'−':'';
  const followsValue=Boolean(bucket.marketValue)||invitesMarketValue(bucket);
  const share=percent(bucket.balanceCents,totalCents);

  return <><form className="flow bucket-detail" onSubmit={submit}>
    <FlowHeader to="/" title={<span className="cap">{bucket.type==='spending'?t.spendingType:labels.bucketType[bucket.type]}</span>} trailing={<button type="button" className="ib" onClick={()=>setSheet('actions')} aria-label={t.more}><MoreHorizontal aria-hidden="true"/></button>}/>
    <section className="bucket-hero" style={{background:`color-mix(in srgb, ${bucket.color} 74%, #000)`}}>
      <div className="row-between"><div className="bucket-hero-title">{logo&&<BucketSquare type={bucket.type} color={bucket.color} size={36} logo={logo}/>}<h1>{bucket.name}</h1>{bucket.withdrawalProtected&&<Lock className="protected-lock" aria-label={common.withdrawalProtected} role="img"/>}</div><span className="mono bucket-hero-chip">{bucket.includeInTotal?formatPercent(share):t.excluded}</span></div>
      <div className="bucket-hero-balance"><Money className="mono bucket-hero-amount" cents={bucket.balanceCents} hidden={hidden}/>{bucket.marketValue&&<span className="mono">{t.paidIn}</span>}</div>
      {(plannedCents>0n||!followsValue)&&<div className="mono bucket-hero-meta">{plannedCents>0n?<><span>{t.planned(hidden?'••••':`−${formatEuro(plannedCents).slice(1)}`)}</span><span>{t.after(formatEuro(balance-plannedCents,hidden))}</span></>:<span>{bucket.includeInTotal?t.counted:t.notCounted}</span>}</div>}
      <MarketValueLink bucket={bucket} hidden={hidden}/>
      {placementParts(bucket).length>0&&<div className="mono bucket-hero-meta"><span><Facts items={placementParts(bucket)}/></span></div>}
      {bucket.type==='goal'&&<GoalProgress bucket={bucket} hidden={hidden} variant="hero"/>}
    </section>
    {needsUpdate(bucket)&&<UpdateReminderNotice bucket={bucket}/>}
    <div className="pills" role="group" aria-label={t.changeType}>{modes.map(item=><button type="button" key={item} aria-pressed={mode===item} onClick={()=>{setMode(item);key.current=newKey();setError('')}}>{t.mode[item]}</button>)}</div>
    <AmountEntry label={mode==='set'?common.newBalance:common.amount} value={amount} onChange={change} prefix={prefix} autoFocus hint={<>{common.newBalance} <span className={next>balance?'pos':next<balance?'neg':''}>{formatEuro(next,hidden)}</span></>}/>
    <label className="pill-input"><PencilLine aria-hidden="true"/><input placeholder={common.addNote} aria-label={common.note} value={note} maxLength={300} onChange={event=>{key.current=newKey();setNote(event.currentTarget.value)}}/></label>
    <Keypad value={amount} onChange={change}/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <button className="btn" disabled={unchanged||adjust.isPending}>{adjust.isPending?common.saving:`${t.mode[mode]} ${formatEuro(cents,hidden)}`}</button>
    </div>
  </form>
    {confirming&&<WithdrawalConfirm withdrawals={protectedWithdrawals([{bucket,cents:mode==='subtract'?cents:balance-next}])} action={mode==='set'?'set':'withdraw'} onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);adjust.mutate(undefined)}}/>}
    {asking&&<FirstMoneySheet names={[bucket.name]} cents={next-balance} onCancel={()=>setAsking(false)} onChoose={countsAs=>{setAsking(false);adjust.mutate(countsAs)}}/>}

    {sheet==='actions'&&<Modal title={bucket.name} onClose={()=>setSheet(null)}><div className="sheet-list">
      <Link className="sheet-option" to={`/impostazioni/bucket/${bucket.id}`}><PencilLine aria-hidden="true"/><span>{common.editBucket}<small>{t.editHint}</small></span></Link>
      <button type="button" className="sheet-option" onClick={()=>visibility.mutate(!bucket.includeInTotal)} disabled={visibility.isPending}>{bucket.includeInTotal?<EyeOff aria-hidden="true"/>:<Power aria-hidden="true"/>}<span>{bucket.includeInTotal?t.exclude:t.include}<small>{bucket.includeInTotal?t.excludeHint:t.includeHint}</small></span></button>
      <Link className="sheet-option" to={`/storico?bucket=${bucket.id}`}><HistoryIcon aria-hidden="true"/><span>{t.operations}</span></Link>
      {(followsValue||bucket.valueTracking)&&<Link className="sheet-option" to={marketValuePath(bucket.id)}><TrendingUp aria-hidden="true"/><span>{common.marketValue}<small>{bucket.marketValue?t.valueHint:t.followHint}</small></span></Link>}
      <button type="button" className="sheet-option danger" onClick={()=>setSheet('delete')}><Trash2 aria-hidden="true"/><span>{common.deleteBucket}</span></button>
      {visibility.isError&&<p className="form-error">{t.updateFailed}</p>}
    </div></Modal>}
    {sheet==='delete'&&<DeleteBucketModal bucket={bucket} onClose={()=>setSheet(null)}/>}
  </>;
}
