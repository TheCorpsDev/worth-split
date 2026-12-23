import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { formatDay,formatLongDay,todayDay } from '../lib/calendar';
import { Calendar } from './Calendar';
import { Modal } from './Modal';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

/** Shows a day and opens the calendar of the app to change it. `clearable` for optional dates. */
export function DateField({value,onChange,label,caption,min,clearable}:{value:string;onChange:(day:string)=>void;/** Name of the field: title of the sheet and accessible name. */label:string;/** Text shown inside the field, before the date. */caption?:string;min?:string;clearable?:boolean}){
  const [open,setOpen]=useState(false);
  const choose=(day:string)=>{setOpen(false);onChange(day)};
  const today=todayDay();
  return <>
    <button type="button" className="input on-surface date-trigger" onClick={()=>setOpen(true)} aria-haspopup="dialog" aria-label={t.dateOf(label,value?formatLongDay(value):t.noDate)}>
      {caption&&<span className="date-caption">{caption}</span>}<span className={value?undefined:'mu'}>{value?formatDay(value):t.pickDate}</span><CalendarDays aria-hidden="true"/>
    </button>
    {open&&<Modal title={label} onClose={()=>setOpen(false)}>
      <Calendar value={value} min={min} onChange={choose}/>
      <div className="calendar-actions">{clearable&&value&&<button type="button" className="text-btn" onClick={()=>choose('')}>{t.clearDate}</button>}{(!min||today>=min)&&<button type="button" className="text-btn" onClick={()=>choose(today)}>{common.today}</button>}</div>
    </Modal>}
  </>;
}
