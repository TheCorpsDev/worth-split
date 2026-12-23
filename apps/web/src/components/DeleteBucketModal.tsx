import { useMutation,useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { deletion } from '../i18n/deletion';
import type { Bucket } from '../types';
import { Modal } from './Modal';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

/** Conferma prima di eliminare un bucket: si può solo con il saldo a zero. */
export function DeleteBucketModal({bucket,onClose}:{bucket:Bucket;onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const cannotDelete=BigInt(bucket.balanceCents)!==0n;
  const remove=useMutation({mutationFn:()=>api(`/buckets/${bucket.id}`,{method:'DELETE'}),onSuccess:()=>{
    refreshFinancialData(qc);
    void qc.invalidateQueries({queryKey:['templates']});
    onClose();
  }});
  return <Modal title={t.deleteBucketTitle} onClose={onClose}><div className="delete-confirmation">
    <span className="delete-confirmation-icon"><Trash2/></span>
    <p>{deletion.about(bucket.name)}</p>
    <small>{cannotDelete?deletion.notEmpty(formatMoney(bucket.balanceCents,hidden)):deletion.keepsHistory}</small>
    {cannotDelete&&<p className="form-error">{deletion.mustBeZero(formatMoney('0'))}</p>}
    {remove.isError&&<p className="form-error">{t.deleteBucketFailed}</p>}
    <div className="delete-confirmation-actions"><button className="secondary" onClick={onClose} disabled={remove.isPending}>{common.cancel}</button><button className="danger-button" onClick={()=>remove.mutate()} disabled={remove.isPending||cannotDelete}>{remove.isPending?common.deleting:common.deleteBucket}</button></div>
  </div></Modal>;
}
