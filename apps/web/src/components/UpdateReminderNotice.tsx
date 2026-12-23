import { useMutation,useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { marketValuePath } from '../lib/marketValue';
import type { Bucket } from '../types';

/** Shown while a reminder waits for an answer: correct the balance below, or say it is already right. */
export function UpdateReminderNotice({bucket}:{bucket:Bucket}){
  const qc=useQueryClient();
  const confirm=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/confirm-balance`,{method:'POST'}),
    onSuccess:()=>qc.invalidateQueries({queryKey:['dashboard']}),
  });
  // Where the value is followed, a new value is the update: the balance only counts what was paid in.
  if(bucket.marketValue)return <div className="notice est reminder-notice" role="status">
    <BellRing aria-hidden="true"/>
    <span>Quanto vale adesso?</span>
    <Link className="text-btn" to={marketValuePath(bucket.id)}>Aggiorna il valore</Link>
  </div>;
  return <div className="notice est reminder-notice" role="status">
    <BellRing aria-hidden="true"/>
    <span>{confirm.isError?'Non salvato. Riprova.':'Il saldo è ancora giusto?'}</span>
    <button type="button" className="text-btn" onClick={()=>confirm.mutate()} disabled={confirm.isPending}>{confirm.isPending?'Salvataggio…':'Sì, confermo'}</button>
  </div>;
}
