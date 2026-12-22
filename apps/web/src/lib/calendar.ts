import { daysInMonth } from './planned';

const iso=(date:Date)=>date.toISOString().slice(0,10);
const utc=(day:string)=>new Date(`${day}T00:00:00Z`);

export const todayDay=(now=new Date())=>`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
/** Calendar days in UTC, so a clock change never skips or repeats one. */
export function addDays(day:string,count:number):string{
  const date=utc(day);
  date.setUTCDate(date.getUTCDate()+count);
  return iso(date);
}

/** Six weeks from Monday, always the same height; null where the month has no day. */
export function monthGrid(month:string):(string|null)[]{
  const lead=(utc(`${month}-01`).getUTCDay()+6)%7;
  const days=daysInMonth(month);
  return Array.from({length:42},(_,index)=>{
    const day=index-lead+1;
    return day<1||day>days?null:`${month}-${String(day).padStart(2,'0')}`;
  });
}

const shortDay=new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const longDay=new Intl.DateTimeFormat('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
export const formatDay=(day:string)=>shortDay.format(utc(day));
export const formatLongDay=(day:string)=>longDay.format(utc(day));
