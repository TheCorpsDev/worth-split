import { labels } from '../i18n/labels';
import type { PlannedExpense,PlannedExpenseBase } from '../types';
import { dateFormat } from './language';

const monthFormatter=dateFormat({month:'long',year:'numeric'});
const monthNameFormatter=dateFormat({month:'long'});
const shortMonthFormatter=dateFormat({month:'short'});
const dateFormatter=dateFormat({day:'numeric',month:'short'});

export function todayMonth(){const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`}
/** The month of an address ("?mese=2027-03"), or empty when it is not one. */
export function asMonth(value:string|null|undefined){return value&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value)?value:''}
export function shiftMonth(value:string,direction:number){
  const [year,month]=value.split('-').map(Number);
  const date=new Date(year??0,(month??1)-1+direction,1);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
}
function monthDate(value:string){return new Date(`${value}-01T12:00:00`)}
export function formatMonth(value:string){return capitalize(monthFormatter.format(monthDate(value)))}
export function monthName(value:string){return capitalize(monthNameFormatter.format(monthDate(value)))}
export function shortMonth(value:string){return capitalize(shortMonthInText(value))}
/** Dentro una frase: "dicembre" in italiano, "December" in inglese. */
export function monthInText(value:string){return monthNameFormatter.format(monthDate(value))}
export function monthYearInText(value:string){return monthFormatter.format(monthDate(value))}
/** Tre lettere in tutte e due le lingue: l'inglese britannico scriverebbe "Sept". */
export function shortMonthInText(value:string){return shortMonthFormatter.format(monthDate(value)).slice(0,3)}
/** I dodici mesi, da gennaio. */
export function monthNames(){return Array.from({length:12},(_,index)=>monthName(`2026-${String(index+1).padStart(2,'0')}`))}
export function capitalize(value:string){return value.charAt(0).toUpperCase()+value.slice(1)}
export function daysInMonth(value:string){const [year,month]=value.split('-').map(Number);return new Date(year??0,month??1,0).getDate()}

/**
 * Amount still to pay for an occurrence: while it is open, what was planned
 * minus the charges already recorded, never negative. The server reserves the
 * same amount from the bucket.
 */
export function pendingAmount(expense:PlannedExpense){
  const planned=BigInt(expense.amountCents);
  if(expense.status!=='open')return planned;
  const remaining=planned-BigInt(expense.actualAmountCents);
  return remaining>0n?remaining:0n;
}

/** Sorts open expenses by the residual still due, largest first. */
export function byPendingDescending(left:PlannedExpense,right:PlannedExpense){
  const difference=pendingAmount(right)-pendingAmount(left);
  return difference>0n?1:difference<0n?-1:left.name.localeCompare(right.name);
}

/** Day of the month the occurrence falls on, or null when only the month is known. */
export function dueDayOf(expense:Pick<PlannedExpenseBase,'frequency'|'dueRule'|'dueDay'|'dueDate'>,month:string){
  // A materialized occurrence carries its original due date.
  if(expense.dueDate)return Number(expense.dueDate.slice(8,10));
  const last=daysInMonth(month);
  if(expense.dueRule==='start')return 1;
  if(expense.dueRule==='mid')return 15;
  if(expense.dueRule==='end')return last;
  if(expense.dueRule==='exact'&&expense.dueDay)return Math.min(expense.dueDay,last);
  return null;
}

export function dueDescription(expense:Pick<PlannedExpenseBase,'frequency'|'dueRule'|'dueDay'|'dueDate'>){
  if(expense.dueDate)return dateFormatter.format(new Date(`${expense.dueDate}T12:00:00`)).replace('.','');
  if(expense.dueRule==='month')return labels.dueInMonth;
  if(expense.dueRule==='start')return labels.dueStart;
  if(expense.dueRule==='mid')return labels.dueMiddle;
  if(expense.dueRule==='end')return labels.dueEnd;
  if(expense.frequency!=='once')return labels.dueOnDay(expense.dueDay??1);
  return labels.dueUndefined;
}

export type BucketExpenseGroup={bucketId:string;bucketName:string;bucketColor:string|null;expenses:PlannedExpense[];total:bigint};

export function bucketGroups(expenses:PlannedExpense[],amount:(expense:PlannedExpense)=>bigint):BucketExpenseGroup[]{
  const groups=new Map<string,BucketExpenseGroup>();
  for(const expense of expenses){
    const group=groups.get(expense.bucketId)??{bucketId:expense.bucketId,bucketName:expense.bucketName,bucketColor:expense.bucketColor,expenses:[],total:0n};
    group.expenses.push(expense);
    group.total+=amount(expense);
    groups.set(expense.bucketId,group);
  }
  return [...groups.values()].sort((left,right)=>right.total>left.total?1:right.total<left.total?-1:left.bucketName.localeCompare(right.bucketName));
}

/** Month totals shared by the planned-expenses page and the home summary. */
export function plannedSummary(expenses:PlannedExpense[]){
  const open=expenses.filter(expense=>expense.status==='open');
  const pendingIncluded=open.filter(expense=>expense.includedInEstimatedTotal);
  const registered=expenses.filter(expense=>BigInt(expense.actualAmountCents)!==0n);
  return {
    open,
    pendingIncluded,
    registered,
    completed:expenses.filter(expense=>expense.status==='completed'),
    pending:pendingIncluded.reduce((sum,expense)=>sum+pendingAmount(expense),0n),
    actual:expenses.reduce((sum,expense)=>sum+BigInt(expense.actualAmountCents),0n),
  };
}
