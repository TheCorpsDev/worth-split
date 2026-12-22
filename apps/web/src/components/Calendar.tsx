import { useRef,useState,type KeyboardEvent } from 'react';
import { ChevronDown,ChevronLeft,ChevronRight } from 'lucide-react';
import { addDays,formatLongDay,monthGrid,todayDay } from '../lib/calendar';
import { formatMonth,shiftMonth,shortMonth } from '../lib/planned';

const weekdays=['lu','ma','me','gi','ve','sa','do'];
const arrows:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};

/** Year and its twelve months. Values are YYYY-MM. */
export function MonthPicker({value,min,onChange}:{value:string;min?:string;onChange:(month:string)=>void}){
  const [year,setYear]=useState(Number((value||todayDay()).slice(0,4)));
  const months=Array.from({length:12},(_,index)=>`${year}-${String(index+1).padStart(2,'0')}`);
  return <div className="calendar">
    <div className="calendar-head">
      <button type="button" className="ib" onClick={()=>setYear(year-1)} disabled={Boolean(min&&`${year}-01`<=min)} aria-label="Anno precedente"><ChevronLeft aria-hidden="true"/></button>
      <strong aria-live="polite">{year}</strong>
      <button type="button" className="ib" onClick={()=>setYear(year+1)} aria-label="Anno successivo"><ChevronRight aria-hidden="true"/></button>
    </div>
    <div className="calendar-months">{months.map(month=><button type="button" key={month} aria-label={formatMonth(month)} aria-pressed={month===value} className={month===todayDay().slice(0,7)?'today':undefined} disabled={Boolean(min&&month<min)} onClick={()=>onChange(month)}>{shortMonth(month)}</button>)}</div>
  </div>;
}

/** Month grid to choose a day; the title opens months and years. Values are YYYY-MM-DD. */
export function Calendar({value,min,onChange}:{value:string;min?:string;onChange:(day:string)=>void}){
  const today=todayDay();
  const start=value||(min&&min>today?min:today);
  const [month,setMonth]=useState(start.slice(0,7));
  const [active,setActive]=useState(start);
  const [choosingMonth,setChoosingMonth]=useState(false);
  const grid=useRef<HTMLDivElement>(null);
  const allowed=(day:string)=>!min||day>=min;
  const days=monthGrid(month);
  // One day at a time takes the Tab key; the arrows reach the others.
  const reachable=days.includes(active)&&allowed(active)?active:days.find(day=>day!==null&&allowed(day));

  function show(next:string){setMonth(next);setChoosingMonth(false)}
  function move(event:KeyboardEvent){
    const step=arrows[event.key];
    if(!step||!reachable)return;
    event.preventDefault();
    const next=addDays(reachable,step);
    if(!allowed(next))return;
    setActive(next);
    setMonth(next.slice(0,7));
    requestAnimationFrame(()=>grid.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus());
  }

  if(choosingMonth)return <MonthPicker value={month} min={min?.slice(0,7)} onChange={show}/>;
  return <div className="calendar">
    <div className="calendar-head">
      <button type="button" className="ib" onClick={()=>setMonth(shiftMonth(month,-1))} disabled={Boolean(min&&month<=min.slice(0,7))} aria-label="Mese precedente"><ChevronLeft aria-hidden="true"/></button>
      <button type="button" className="calendar-title" onClick={()=>setChoosingMonth(true)} aria-label={`${formatMonth(month)}, scegli mese e anno`}>{formatMonth(month)}<ChevronDown aria-hidden="true"/></button>
      <button type="button" className="ib" onClick={()=>setMonth(shiftMonth(month,1))} aria-label="Mese successivo"><ChevronRight aria-hidden="true"/></button>
    </div>
    <div className="calendar-grid" aria-hidden="true">{weekdays.map(day=><span className="cap" key={day}>{day}</span>)}</div>
    <div className="calendar-grid days" ref={grid} role="group" aria-label={formatMonth(month)} onKeyDown={move}>{days.map((day,index)=>day
      ?<button type="button" key={day} data-day={day} tabIndex={day===reachable?0:-1} data-auto-focus={day===reachable||undefined} aria-label={formatLongDay(day)} aria-pressed={day===value} aria-current={day===today?'date':undefined} className={day===today?'today':undefined} disabled={!allowed(day)} onClick={()=>onChange(day)}>{Number(day.slice(8))}</button>
      :<span key={`empty-${index}`}/>)}</div>
  </div>;
}
