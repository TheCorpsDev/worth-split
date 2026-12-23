import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Navigate,useParams } from 'react-router-dom';
import { AmountEntry } from '../components/AmountEntry';
import { FlowHeader } from '../components/FlowHeader';
import { Keypad } from '../components/Keypad';
import { PaidIn } from '../components/MarketValue';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { api } from '../lib/api';
import { formatGain,gainTenths,gainTone,marketValuePath } from '../lib/marketValue';
import { safeCents } from '../lib/money';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { useGoBack } from '../lib/useGoBack';
import type { Bucket,Dashboard } from '../types';
import { common } from '../i18n/common';
import { market as t } from '../i18n/market';

/** Typing what a bucket is worth today: only the amount and the keypad. */
export function ValueEntry(){
  const {id}=useParams();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  if(dashboard.isLoading)return <div className="flow"><div className="skeleton hero"/></div>;
  const bucket=dashboard.data?.buckets.find(item=>item.id===id);
  if(!bucket)return <Navigate to="/" replace/>;
  // A value that follows the exchange is never typed.
  if(bucket.valueTracking==='automatic')return <Navigate to={marketValuePath(bucket.id)} replace/>;
  return <ValueForm key={bucket.id} bucket={bucket}/>;
}

function ValueForm({bucket}:{bucket:Bucket}){
  const qc=useQueryClient();
  const back=marketValuePath(bucket.id);
  const goBack=useGoBack(back);
  const {hidden}=useAmountPrivacy();
  const [amount,setAmount]=useState('');
  const paid=BigInt(bucket.balanceCents);
  const cents=safeCents(amount);
  const tenths=amount===''?null:gainTenths(cents,paid);
  const save=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/valuation`,{method:'PUT',body:JSON.stringify({valueCents:cents.toString()})}),
    onSuccess:async()=>{
      refreshFinancialData(qc);
      // The first value also settles the choice: going back earlier would show the question again.
      if(!bucket.valueTracking)await qc.invalidateQueries({queryKey:['dashboard']});
      goBack();
    },
  });
  function change(value:string){setAmount(value);save.reset()}
  function submit(event:FormEvent){event.preventDefault();if(amount!==''&&!save.isPending)save.mutate()}
  return <form className="flow value-entry" onSubmit={submit}>
    <FlowHeader to={back} kind="close" title={<span className="cap">{bucket.name}</span>}/>
    <div className="value-entry-amount">
      <h1 className="cap">{t.worthNow}</h1>
      <AmountEntry label={common.marketValue} value={amount} onChange={change} autoFocus hint={<PaidIn bucket={bucket} hidden={hidden}>{tenths!==null&&<strong className={gainTone(cents-paid)}>{formatGain(tenths)}</strong>}</PaidIn>}/>
    </div>
    <Keypad value={amount} onChange={change}/>
    {save.isError&&<p className="form-error" role="alert">{t.notSaved}</p>}
    <div className="flow-foot"><button className="btn" disabled={amount===''||save.isPending}>{save.isPending?common.saving:t.saveValue}</button></div>
  </form>;
}
