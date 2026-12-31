import { useEffect,useState } from 'react';
import { useMutation,useQueryClient } from '@tanstack/react-query';
import type { FlowChoice,FlowMovement } from '../types';
import { CountAsSheet } from '../components/CountAsSheet';
import { common } from '../i18n/common';
import { flows as t } from '../i18n/flows';
import { api } from './api';
import { directionOf } from './flows';

const NOTICE_MS=6000;
type Notice={text:string;undo?:{id:string;countsAs:FlowChoice|null}};

/**
 * La scelta di come contare un movimento, con la via del ritorno: il foglio da
 * aprire da una riga e l'avviso che segue. La scelta vale subito e non tocca mai
 * il saldo.
 */
export function useFlowCounting(){
  const qc=useQueryClient();
  const [movement,setMovement]=useState<FlowMovement|null>(null);
  const [notice,setNotice]=useState<Notice|null>(null);
  const save=useMutation({
    mutationFn:({id,countsAs}:{id:string;countsAs:FlowChoice|null})=>api(`/operations/${id}/counts-as`,{method:'PUT',body:JSON.stringify({countsAs})}),
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['trends']})},
  });
  useEffect(()=>{
    if(!notice)return;
    const timer=window.setTimeout(()=>setNotice(null),NOTICE_MS);
    return()=>window.clearTimeout(timer);
  },[notice]);
  function open(next:FlowMovement){save.reset();setMovement(next)}
  function choose(chosen:FlowMovement,countsAs:FlowChoice){
    if(countsAs===chosen.countsAs){setMovement(null);return}
    save.mutate({id:chosen.id,countsAs},{onSuccess:()=>{
      setMovement(null);
      setNotice({text:t.nowCounts[directionOf(chosen)][countsAs],undo:{id:chosen.id,countsAs:chosen.choice}});
    }});
  }
  function undo(before:NonNullable<Notice['undo']>){
    setNotice(null);
    save.mutate(before,{onError:()=>setNotice({text:common.failed,undo:before})});
  }
  return {open,element:<>
    {movement&&<CountAsSheet movement={movement} busy={save.isPending} failed={save.isError} onChoose={countsAs=>choose(movement,countsAs)} onClose={()=>setMovement(null)}/>}
    <div className="notice-slot" role="status">{notice&&<div className="undo-notice"><span>{notice.text}</span>{notice.undo&&<button type="button" onClick={()=>undo(notice.undo!)}>{t.undo}</button>}</div>}</div>
  </>};
}
