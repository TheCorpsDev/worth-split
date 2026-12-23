import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { PencilLine } from 'lucide-react';
import { Navigate,useParams,useSearchParams } from 'react-router-dom';
import { api,newKey } from '../lib/api';
import { centsToInput,eurosToCents,formatEuro,formatEuroCompact } from '../lib/money';
import { useGoBack } from '../lib/useGoBack';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { asMonth,pendingAmount,todayMonth } from '../lib/planned';
import { labels } from '../i18n/labels';
import type { PlannedExpense,PlannedExpensesResponse } from '../types';
import { FlowHeader } from '../components/FlowHeader';
import { AmountEntry } from '../components/AmountEntry';
import { Keypad } from '../components/Keypad';
import { Facts } from '../components/Facts';
import { common } from '../i18n/common';
import { planned as t } from '../i18n/planned';

export function PlannedPayment(){
  const {id}=useParams();
  const [searchParams]=useSearchParams();
  const month=asMonth(searchParams.get('mese'))||todayMonth();
  const planned=useQuery({queryKey:['planned-expenses',month],queryFn:({signal})=>api<PlannedExpensesResponse>(`/planned-expenses?${new URLSearchParams({month})}`,{signal})});
  if(planned.isLoading)return <div className="flow"><div className="skeleton card"/></div>;
  const expense=planned.data?.expenses.find(item=>item.id===id);
  if(!expense||expense.status!=='open'||!expense.includedInEstimatedTotal)return <Navigate to={`/previsioni?mese=${month}`} replace/>;
  return <PaymentForm key={expense.id} expense={expense} month={month}/>;
}

export function PaymentForm({expense,month,onDone}:{expense:PlannedExpense;month:string;onDone?:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const goBack=useGoBack(`/previsioni?mese=${month}`);
  const fixed=expense.amountMode==='fixed';
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const paymentKey=useRef(newKey());
  const alreadyPaid=BigInt(expense.actualAmountCents);
  const planned=BigInt(expense.amountCents);
  const residual=pendingAmount(expense);
  // A fixed expense that was reopened: what is left is no longer its whole amount.
  const partial=!fixed||alreadyPaid>0n;
  const [amount,setAmount]=useState(fixed&&residual>0n?centsToInput(residual.toString()):'');
  const done=()=>{if(onDone)onDone();else goBack()};
  const mutation=useMutation({
    mutationFn:({amountCents,idempotencyKey}:{amountCents:string;idempotencyKey:string})=>api(`/planned-expenses/${expense.id}/payments`,{method:'POST',body:JSON.stringify({month,amountCents,complete:fixed,idempotencyKey,...(note.trim()?{note:note.trim()}:{})})}),
    onSuccess:()=>{refreshFinancialData(qc);void qc.invalidateQueries({queryKey:['planned-expenses']});done()},
    onError:()=>setError(t.chargeFailed),
  });
  const completeWithoutPayment=useMutation({
    mutationFn:()=>api(`/planned-expenses/${expense.id}/complete`,{method:'POST',body:JSON.stringify({month})}),
    onSuccess:()=>{
      // Completing an estimate changes the reservation shown on the home page,
      // even though it does not create a further ledger operation.
      void qc.invalidateQueries({queryKey:['dashboard']});
      void qc.invalidateQueries({queryKey:['planned-expenses']});
      done();
    },
    onError:()=>setError(t.completeFailed),
  });
  let cents:bigint|null=null;
  try{cents=amount?BigInt(eurosToCents(amount)):null}catch{cents=null}
  function change(value:string){paymentKey.current=newKey();setAmount(value);setError('')}
  function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    try{
      const amountCents=eurosToCents(amount);
      if(BigInt(amountCents)<=0n){setError(t.amountPositive);return}
      mutation.mutate({amountCents,idempotencyKey:paymentKey.current});
    }catch(cause){setError((cause as Error).message)}
  }
  const busy=mutation.isPending||completeWithoutPayment.isPending;
  const label=fixed?(cents&&cents>0n?t.settleAmount(formatEuro(cents,hidden)):t.settleShort):(cents&&cents>0n?t.recordAmount(formatEuro(cents,hidden)):t.recordCharge);
  const paidShare=planned>0n?Number((alreadyPaid>planned?planned:alreadyPaid)*1000n/planned)/10:0;

  return <form className="flow payment" onSubmit={submit}>
    <FlowHeader to={`/previsioni?mese=${month}`} kind="close" title={<span className="cap"><Facts items={[fixed?common.fixed:common.estimated,labels.frequency[expense.frequency]]}/></span>}/>
    <section className="tile payment-card">
      <div className="row-between"><h1>{expense.name}</h1><span className="payment-bucket"><i className="dot" style={{background:expense.bucketColor??'var(--ink)'}}/>{expense.bucketName}</span></div>
      {!partial
        ?<div className="row-between mono payment-meta"><span className="mu">{common.fixedAmount}</span><span>{formatEuro(planned,hidden)}</span></div>
        :<><div className="split-bar" aria-hidden="true">{paidShare>0&&<span className="paid" style={{flex:paidShare}}/>}{paidShare<100&&<span style={{flex:100-paidShare}}/>}</div><div className="row-between mono payment-meta"><span className="pos">● {t.recordedSoFar(formatEuro(alreadyPaid,hidden))}</span><span className="mu">{fixed?t.ofAmount(formatEuro(planned,hidden)):t.ofEstimate(formatEuro(planned,hidden))}</span></div></>}
    </section>
    <div className="payment-amount"><div className="cap center">{t.charge}</div><AmountEntry label={fixed?t.amountToCharge:t.realAmount} value={amount} onChange={change} autoFocus/></div>
    <div className="chip-center">{!partial
      ?<button type="button" className="chip mono" aria-pressed={cents===planned} onClick={()=>change(centsToInput(planned.toString()))}>{t.chipFixed(formatEuroCompact(planned,hidden))}</button>
      :<><button type="button" className="chip mono" aria-pressed={cents===residual&&residual>0n} onClick={()=>change(centsToInput(residual.toString()))} disabled={residual<=0n}>{t.chipRest(formatEuroCompact(residual,hidden))}</button><button type="button" className="chip mono" aria-pressed={cents===planned} onClick={()=>change(centsToInput(planned.toString()))}>{fixed?t.chipFixed(formatEuroCompact(planned,hidden)):t.chipEstimate(formatEuroCompact(planned,hidden))}</button></>}</div>
    <label className="pill-input"><PencilLine aria-hidden="true"/><input placeholder={t.noteOptional} aria-label={common.note} value={note} maxLength={300} onChange={event=>{paymentKey.current=newKey();setNote(event.currentTarget.value)}}/></label>
    <Keypad value={amount} onChange={change} disabled={busy}/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <button className="btn" disabled={busy}>{mutation.isPending?t.recording:label}</button>
      {alreadyPaid>0n&&<button type="button" className="btn outline" onClick={()=>completeWithoutPayment.mutate()} disabled={busy}>{completeWithoutPayment.isPending?t.closing:t.closeWithoutCharge}</button>}
    </div>
  </form>;
}
