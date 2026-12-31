import { directionOf,movementName,movementPlace } from '../lib/flows';
import { formatEuro } from '../lib/money';
import { dayInText } from '../lib/flowDays';
import { shortMonthInText } from '../lib/planned';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import type { FlowMovement } from '../types';
import { flows as t } from '../i18n/flows';

/** Un movimento tra le entrate o le uscite. Premendolo si sceglie come contarlo. */
export function FlowRow({movement,onOpen}:{movement:FlowMovement;onOpen:(movement:FlowMovement)=>void}){
  const {hidden}=useAmountPrivacy();
  const amount=formatEuro(movement.amountCents,hidden,{sign:true});
  const spare=movement.countsAs==='none';
  const name=movementName(movement);
  return <button type="button" className={`flow-row${spare?' spare':''}`} onClick={()=>onOpen(movement)} aria-label={t.openMovement(name,amount,dayInText(movement.day))}>
    <span className="flow-day"><span className="mono">{movement.day.slice(8)}</span><span className="cap">{shortMonthInText(movement.day.slice(0,7))}</span></span>
    <span className="flow-what"><strong>{name}</strong><small>{movementPlace(movement)}</small></span>
    <span className={`mono flow-amount ${spare?'mu':directionOf(movement)==='in'?'pos':'neg'}`}>{amount}</span>
  </button>;
}
