import { flows as t } from '../i18n/flows';
import { labels } from '../i18n/labels';
import type { Bucket,FlowChoice,FlowMovement,FlowSide,MonthlyFlow } from '../types';

export type Uncounted={count:number;cents:bigint};
export type FlowTotals={income:bigint;expense:bigint;/** Messi da parte: entrate meno uscite, più ciò che è passato dai bucket non mostrati. */saved:bigint;/** Arrivati dai bucket non mostrati; negativo se ci sono andati. */moved:bigint;uncounted:Record<FlowSide,Uncounted>};

/** Entrate e uscite di uno o più mesi insieme. Un mese senza movimenti non c'è. */
export function sumFlows(months:(MonthlyFlow|undefined)[]):FlowTotals{
  const total:FlowTotals={income:0n,expense:0n,saved:0n,moved:0n,uncounted:{income:{count:0,cents:0n},expense:{count:0,cents:0n}}};
  for(const month of months){
    if(!month)continue;
    total.income+=BigInt(month.incomeCents);
    total.expense+=BigInt(month.expenseCents);
    total.moved+=BigInt(month.movedCents);
    for(const [side,flow] of [['income',month.uncountedIn],['expense',month.uncountedOut]] as const){
      total.uncounted[side].count+=flow.count;
      total.uncounted[side].cents+=BigInt(flow.cents);
    }
  }
  total.saved=total.income-total.expense+total.moved;
  return total;
}

/** I centesimi interi più vicini alla media, le metà lontano da zero. */
export function averageOf(total:bigint,count:number):bigint{
  if(count<=0)return 0n;
  const half=BigInt(count)*(total<0n?-1n:1n);
  return (total*2n+half)/(BigInt(count)*2n);
}

export const directionOf=(movement:Pick<FlowMovement,'amountCents'>)=>BigInt(movement.amountCents)>0n?'in':'out' as const;
/** Come si può contare un movimento: soldi usciti non sono mai un'entrata. */
export const flowChoices=(movement:Pick<FlowMovement,'amountCents'>):FlowChoice[]=>directionOf(movement)==='in'?['income','expense','none']:['expense','none'];

/** Cos'era un movimento: la spesa prevista, la sua nota o il tipo di operazione. */
export function movementName(movement:FlowMovement):string{
  const note=movement.note?.trim().replace(/^Template:\s*/,'');
  if(movement.plannedExpense)return movement.plannedExpense;
  if(note)return note;
  if(movement.kind==='adjustment')return directionOf(movement)==='in'?labels.added:labels.subtracted;
  return labels.operation[movement.kind];
}

/** Dov'è avvenuto, preceduto da come si conta quando non è ciò che dice il segno. */
export function movementPlace(movement:FlowMovement):string{
  const inText=movement.plannedExpense?t.plannedExpenseInText:movement.bucketName??t.inBucketsInText(movement.bucketCount);
  const incoming=directionOf(movement)==='in';
  if(movement.countsAs==='none')return incoming?t.alreadyHad(inText):t.notSpent(inText);
  if(movement.countsAs==='expense'&&incoming)return t.refund(inText);
  return movement.plannedExpense?t.plannedExpense:movement.bucketName??t.inBuckets(movement.bucketCount);
}

/**
 * I primi soldi di un bucket potevano esserci già da prima, quindi si chiede. Non
 * quando uno stipendio arriva anche in un bucket nuovo: lì la risposta si sa.
 */
export const isFirstMoney=(receiving:Pick<Bucket,'hasMovements'>[])=>receiving.length>0&&receiving.every(bucket=>bucket.hasMovements===false);
