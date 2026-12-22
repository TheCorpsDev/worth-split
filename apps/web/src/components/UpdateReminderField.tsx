import { CalendarClock } from 'lucide-react';
import { reminderLabels,reminderMonths,todayIso,type ReminderMonths } from '../lib/updateReminder';
import { SelectControl } from './SelectControl';

/** How often to be reminded to check the balance of a bucket, and from which day. */
export function UpdateReminderField({months,date,onMonths,onDate}:{months:ReminderMonths|null;date:string;onMonths:(months:ReminderMonths|null)=>void;onDate:(date:string)=>void}){
  return <fieldset className="field where-field">
    <legend className="cap">Ricordami di aggiornarlo · facoltativo</legend>
    <SelectControl value={months?String(months):''} onChange={value=>onMonths(reminderMonths.find(item=>String(item)===value)??null)} ariaLabel="Ogni quanto ricordartelo" options={[{value:'',label:'Nessun promemoria'},...reminderMonths.map(item=>({value:String(item),label:reminderLabels[item]}))]}/>
    {months&&<label className="input on-surface reminder-date"><CalendarClock aria-hidden="true"/><span>Prossimo</span><input type="date" value={date} min={todayIso()} onChange={event=>onDate(event.currentTarget.value)} aria-label="Data del prossimo promemoria"/></label>}
    <small className="field-note">{months?'Quel giorno, nell’app e per email, ti chiediamo di controllare il saldo.':'Utile per i soldi che si muovono da soli, come un fondo pensione.'}</small>
  </fieldset>;
}
