import { useState } from 'react';
import { useMutation,useQueryClient } from '@tanstack/react-query';
import { Check,SlidersHorizontal } from 'lucide-react';
import type { TrendBucket,TrendMonth } from '../types';
import { api } from '../lib/api';
import { formatEuro } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { common } from '../i18n/common';
import { trends as t } from '../i18n/trends';
import { Modal } from './Modal';

type Choice={id:string;inTrends:boolean};
const SAVING=['trend-buckets'];

/** Quali bucket contano in Andamento: il pulsante che dice quanti sono e l'elenco da spuntare. */
export function TrendBuckets({buckets}:{buckets:TrendBucket[]}){
  const [open,setOpen]=useState(false);
  const shown=buckets.filter(bucket=>bucket.inTrends).length;
  // Con un solo bucket non c'è nulla da scegliere, a meno che sia nascosto.
  if(buckets.length<2&&shown===buckets.length)return null;
  return <>
    <button type="button" className="trend-buckets" aria-haspopup="dialog" onClick={()=>setOpen(true)}><SlidersHorizontal aria-hidden="true"/>{t.bucketsShown(shown,buckets.length)}</button>
    {open&&<TrendBucketsSheet buckets={buckets} onClose={()=>setOpen(false)}/>}
  </>;
}

/** Cosa manca dalle cifre, per nome quando è un bucket solo. */
export function HiddenBuckets({buckets}:{buckets:TrendBucket[]}){
  const hidden=buckets.filter(bucket=>!bucket.inTrends);
  return hidden.length?<p className="trend-note">{t.without(hidden.length,hidden[0]!.name)}</p>:null;
}

function TrendBucketsSheet({buckets,onClose}:{buckets:TrendBucket[];onClose:()=>void}){
  const qc=useQueryClient();
  const {hidden}=useAmountPrivacy();
  const [keepOne,setKeepOne]=useState(false);
  const write=({id,inTrends}:Choice)=>qc.setQueryData<{months:TrendMonth[]}>(['trends'],data=>data&&{...data,months:data.months.map(month=>({...month,buckets:month.buckets.map(bucket=>bucket.id===id?{...bucket,inTrends}:bucket)}))});
  // Una spunta si vede subito. Si salvano una alla volta, nell'ordine in cui sono state premute.
  const save=useMutation({
    mutationKey:SAVING,scope:{id:SAVING[0]!},
    mutationFn:({id,inTrends}:Choice)=>api(`/buckets/${id}/trends-visibility`,{method:'PATCH',body:JSON.stringify({inTrends})}),
    onMutate:async choice=>{await qc.cancelQueries({queryKey:['trends'],exact:true});write(choice)},
    onError:(_error,choice)=>{write({...choice,inTrends:!choice.inTrends})},
    // Solo dopo l'ultima: rileggere prima farebbe sparire per un attimo le spunte ancora da salvare.
    onSettled:()=>{if(qc.isMutating({mutationKey:SAVING})===1)void qc.invalidateQueries({queryKey:['trends']})},
  });
  function toggle({id,inTrends}:TrendBucket){
    const last=inTrends&&buckets.filter(bucket=>bucket.inTrends).length===1;
    setKeepOne(last);
    if(!last)save.mutate({id,inTrends:!inTrends});
  }
  return <Modal title={t.bucketsTitle} onClose={onClose}><div className="choice-sheet">
    <p>{t.bucketsHint}</p>
    <div className="bucket-ticks" role="group" aria-label={t.bucketsTitle}>{buckets.map(bucket=><button key={bucket.id} type="button" className="bucket-tick" aria-pressed={bucket.inTrends} onClick={()=>toggle(bucket)}>
      <i className="tick"><Check aria-hidden="true"/></i>
      <i className="dot" style={{background:bucket.color}}/>
      <span>{bucket.name}{bucket.archived?<small>{t.deletedBucket}</small>:!bucket.includeInTotal&&<small>{t.outOfHome}</small>}</span>
      <span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span>
    </button>)}</div>
    <div role="status">{keepOne?<p className="form-error">{t.keepOne}</p>:save.isError&&<p className="form-error">{common.failed}</p>}</div>
  </div></Modal>;
}
