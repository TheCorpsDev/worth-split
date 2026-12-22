import type { Bucket,ProductType } from '../types';

export const reminderMonths=[1,2,3,6,12] as const;
export type ReminderMonths=(typeof reminderMonths)[number];
export const reminderLabels:Record<ReminderMonths,string>={1:'Ogni mese',2:'Ogni 2 mesi',3:'Ogni 3 mesi',6:'Ogni 6 mesi',12:'Ogni anno'};

/** Pension funds are usually paid in every quarter: a new one starts with this calendar, which can be changed or removed. */
export const defaultReminder=(type:Bucket['type'],product:ProductType|''=''):ReminderMonths|null=>type==='pension'||product==='pension_fund'?3:null;

const iso=(year:number,month:number,day:number)=>`${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
export const todayIso=(now=new Date())=>iso(now.getFullYear(),now.getMonth(),now.getDate());

/** The same day some months from now, or the last day of a shorter month. */
export function monthsFromNow(months:number,now=new Date()):string{
  const target=new Date(now.getFullYear(),now.getMonth()+months,1);
  const lastDay=new Date(target.getFullYear(),target.getMonth()+1,0).getDate();
  return iso(target.getFullYear(),target.getMonth(),Math.min(now.getDate(),lastDay));
}

export const needsUpdate=(bucket:Pick<Bucket,'updateReminder'>)=>Boolean(bucket.updateReminder?.dueOn);
