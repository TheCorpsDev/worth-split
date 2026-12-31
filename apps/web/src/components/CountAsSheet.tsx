import { directionOf,flowChoices,movementName } from '../lib/flows';
import { formatEuro } from '../lib/money';
import { dayInText } from '../lib/flowDays';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import type { FlowChoice,FlowMovement } from '../types';
import { common } from '../i18n/common';
import { flows as t } from '../i18n/flows';
import { ChoiceOption } from './ChoiceOption';
import { Modal } from './Modal';

/** Come un movimento entra nei totali di Andamento. Il saldo del suo bucket non cambia mai. */
export function CountAsSheet({movement,busy,failed,onChoose,onClose}:{movement:FlowMovement;busy:boolean;failed:boolean;onChoose:(choice:FlowChoice)=>void;onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const direction=directionOf(movement);
  const place=movement.plannedExpense?t.plannedExpenseInText:movement.bucketName??t.inBucketsInText(movement.bucketCount);
  return <Modal title={movementName(movement)} onClose={onClose}><div className="choice-sheet">
    <p>{dayInText(movement.day)}, {place}</p>
    <div className={`mono choice-amount ${direction==='in'?'pos':'neg'}`}>{formatEuro(movement.amountCents,hidden,{sign:true})}</div>
    <div className="choice-list" role="group" aria-label={t.howToCount}>
      <strong>{t.howToCount}</strong>
      {flowChoices(movement).map(choice=>{const [title,hint]=t.options[direction][choice];return <ChoiceOption key={choice} title={title} hint={hint} on={movement.countsAs===choice} disabled={busy} onChoose={()=>onChoose(choice)}/>})}
    </div>
    {failed&&<p className="form-error" role="alert">{common.failed}</p>}
    <p>{t.balanceUnchanged}</p>
  </div></Modal>;
}
