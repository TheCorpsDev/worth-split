import { labels } from '../i18n/labels';
import type { HoldingMovement } from '../types';
import { formatPrice,formatQuantity } from './holdings';

export type MovementEvent={id:string;kind:HoldingMovement['kind'];createdAt:string;totalCents:bigint;lines:HoldingMovement[]};

/**
 * One purchase is several lines with the same instant: together they are one event.
 * While older lines are still to be loaded the last event may be cut, so it waits.
 */
export function groupMovements(movements:HoldingMovement[],more=false):MovementEvent[]{
  const events:MovementEvent[]=[];
  for(const line of movements){
    const last=events[events.length-1];
    if(last&&last.createdAt===line.createdAt&&last.kind===line.kind){last.lines.push(line);last.totalCents+=BigInt(line.amountCents)}
    else events.push({id:line.id,kind:line.kind,createdAt:line.createdAt,totalCents:BigInt(line.amountCents),lines:[line]});
  }
  return more&&events.length>1?events.slice(0,-1):events;
}

/** "12,34567 quote a €50,00"; the price only where the shares were bought at it. Shares by price is the amount, so they hide with it. */
export function movementShares({kind,quantity,priceEur}:Pick<HoldingMovement,'kind'|'quantity'|'priceEur'>,hidden=false):string{
  if(!/[1-9]/.test(quantity))return labels.sharesUnchanged;
  const size=hidden?'••••':formatQuantity(quantity.replace('-',''));
  const sign=quantity.startsWith('-')?'−':kind==='edited'?'+':'';
  return labels.shares(`${sign}${size}`,priceEur&&(kind==='purchase'||kind==='cashback')?formatPrice(priceEur):undefined);
}
