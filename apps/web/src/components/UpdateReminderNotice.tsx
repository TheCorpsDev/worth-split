import { useMutation,useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { api } from '../lib/api';
import type { Bucket } from '../types';

/** Shown while a reminder waits for an answer: correct the balance below, or say it is already right. */
export function UpdateReminderNotice({bucket}:{bucket:Bucket}){
  const qc=useQueryClient();
  const confirm=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/confirm-balance`,{method:'POST'}),
    onSuccess:()=>qc.invalidateQueries({queryKey:['dashboard']}),
  });
  return <div className="notice est reminder-notice" role="status">
    <BellRing aria-hidden="true"/>
    <span>{confirm.isError?'Non salvato. Riprova.':'Il saldo è ancora giusto?'}</span>
    <button type="button" className="text-btn" onClick={()=>confirm.mutate()} disabled={confirm.isPending}>{confirm.isPending?'Salvataggio…':'Sì, confermo'}</button>
  </div>;
}
