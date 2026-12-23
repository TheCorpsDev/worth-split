import { Lock } from 'lucide-react';
import { formatEuro } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import type { Withdrawal,WithdrawalAction } from '../lib/withdrawal';
import { Modal } from './Modal';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

/** One more question before money leaves a protected bucket. A brake against slips, not a lock. */
export function WithdrawalConfirm({withdrawals,action,onConfirm,onCancel}:{withdrawals:Withdrawal[];action:WithdrawalAction;onConfirm:()=>void;onCancel:()=>void}){
  const {hidden}=useAmountPrivacy();
  const single=withdrawals.length===1?withdrawals[0]:undefined;
  return <Modal title={t.protectedTitle} onClose={onCancel}><div className="confirm-sheet">
    <span className="confirm-icon"><Lock aria-hidden="true"/></span>
    {single
      ?<p>{t.protectedOne(action,single.name,formatEuro(single.cents,hidden))}</p>
      :<><p>{t.protectedMany(action)}</p>
        <ul className="withdrawal-list">{withdrawals.map(item=><li key={item.name}><span>{item.name}</span><b className="mono">{formatEuro(item.cents,hidden)}</b></li>)}</ul></>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onCancel}>{common.cancel}</button><button type="button" className="btn" onClick={onConfirm} autoFocus>{t.protectedConfirm[action]}</button></div>
  </div></Modal>;
}
