import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { formatDay,formatLongDay,todayDay } from '../lib/calendar';
import { Calendar } from './Calendar';
import { Modal } from './Modal';

/** Shows a day and opens the calendar of the app to change it. `clearable` for optional dates. */
export function DateField({value,onChange,label,caption,min,clearable,invalid}:{value:string;onChange:(day:string)=>void;/** Name of the field: title of the sheet and accessible name. */label:string;/** Text shown inside the field, before the date. */caption?:string;min?:string;clearable?:boolean;invalid?:boolean}){
  const [open,setOpen]=useState(false);
  const choose=(day:string)=>{setOpen(false);onChange(day)};
  const today=todayDay();
  return <>
    <button type="button" className="input on-surface date-trigger" onClick={()=>setOpen(true)} aria-haspopup="dialog" aria-label={`${label}: ${value?formatLongDay(value):'nessuna data'}`} aria-invalid={invalid||undefined}>
      {caption&&<span className="date-caption">{caption}</span>}<span className={value?undefined:'mu'}>{value?formatDay(value):'Scegli una data'}</span><CalendarDays aria-hidden="true"/>
    </button>
    {open&&<Modal title={label} onClose={()=>setOpen(false)}>
      <Calendar value={value} min={min} onChange={choose}/>
      <div className="calendar-actions">{clearable&&value&&<button type="button" className="text-btn" onClick={()=>choose('')}>Togli la data</button>}{(!min||today>=min)&&<button type="button" className="text-btn" onClick={()=>choose(today)}>Oggi</button>}</div>
    </Modal>}
  </>;
}
