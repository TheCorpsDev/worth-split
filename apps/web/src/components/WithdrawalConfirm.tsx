import { Lock } from 'lucide-react';
import { formatEuro } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import type { Withdrawal } from '../lib/withdrawal';
import { Modal } from './Modal';

/** One more question before money leaves a protected bucket. A brake against slips, not a lock. */
export function WithdrawalConfirm({withdrawals,verb='togliere',confirmLabel='Sì, procedi',onConfirm,onCancel}:{withdrawals:Withdrawal[];verb?:string;confirmLabel?:string;onConfirm:()=>void;onCancel:()=>void}){
  const {hidden}=useAmountPrivacy();
  const single=withdrawals.length===1?withdrawals[0]:undefined;
  return <Modal title="Bucket protetto" onClose={onCancel}><div className="confirm-sheet">
    <span className="confirm-icon"><Lock aria-hidden="true"/></span>
    {single
      ?<p>Il bucket «{single.name}» è protetto. Vuoi davvero {verb} {formatEuro(single.cents,hidden)}?</p>
      :<><p>Questi bucket sono protetti. Vuoi davvero {verb} questi importi?</p>
        <ul className="withdrawal-list">{withdrawals.map(item=><li key={item.name}><span>{item.name}</span><b className="mono">{formatEuro(item.cents,hidden)}</b></li>)}</ul></>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onCancel}>Annulla</button><button type="button" className="btn" onClick={onConfirm} autoFocus>{confirmLabel}</button></div>
  </div></Modal>;
}
