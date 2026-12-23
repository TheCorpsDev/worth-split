import { labels } from '../i18n/labels';
import { reminderMonths,todayIso,type ReminderMonths } from '../lib/updateReminder';
import { DateField } from './DateField';
import { SelectControl } from './SelectControl';
import { components as t } from '../i18n/components';

/** How often to be reminded to check the balance of a bucket, and from which day. */
export function UpdateReminderField({months,date,onMonths,onDate}:{months:ReminderMonths|null;date:string;onMonths:(months:ReminderMonths|null)=>void;onDate:(date:string)=>void}){
  return <fieldset className="field where-field">
    <legend className="cap">{t.remindMe}</legend>
    <SelectControl value={months?String(months):''} onChange={value=>onMonths(reminderMonths.find(item=>String(item)===value)??null)} ariaLabel={t.remindEvery} options={[{value:'',label:t.noReminder},...reminderMonths.map(item=>({value:String(item),label:labels.reminder[item]}))]}/>
    {months&&<DateField label={t.nextReminder} caption={t.next} value={date} min={todayIso()} onChange={onDate}/>}
    <small className="field-note">{months?t.reminderOn:t.reminderOff}</small>
  </fieldset>;
}
