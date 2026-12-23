import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ArrowRight,ChevronLeft,X } from 'lucide-react';
import { Navigate,useParams,useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { centsToInput,eurosToCents,sanitizeDecimalInput,shownDecimal } from '../lib/money';
import { dateFormat } from '../lib/language';
import { labels } from '../i18n/labels';
import { asMonth,formatMonth,monthYearInText,shiftMonth,todayMonth } from '../lib/planned';
import type { Bucket,Dashboard,ManagedPlannedExpense,PlannedExpenseAmountMode,PlannedExpenseCategory,PlannedExpenseDueRule,PlannedExpenseFrequency,PlannedExpenseInput } from '../types';
import { useGoBack } from '../lib/useGoBack';
import { BackLink } from '../components/BackLink';
import { Calendar,MonthPicker } from '../components/Calendar';
import { Modal } from '../components/Modal';
import { Facts } from '../components/Facts';
import { common } from '../i18n/common';
import { planned as t } from '../i18n/planned';

const categories:PlannedExpenseCategory[]=['subscription','installment','one_time','other'];
const frequencies:PlannedExpenseFrequency[]=['monthly','bimonthly','quarterly','semiannual','annual','once'];
const dueRules:PlannedExpenseDueRule[]=['month','exact','start','mid','end'];
const dayAndMonth=dateFormat({day:'numeric',month:'long'});

function defaultFrequency(category:PlannedExpenseCategory):PlannedExpenseFrequency|undefined{return category==='subscription'||category==='installment'?'monthly':category==='one_time'?'once':undefined}

export function PlannedWizard(){
  const {id}=useParams();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const manage=useQuery({queryKey:['planned-expenses','manage'],queryFn:({signal})=>api<{expenses:ManagedPlannedExpense[]}>('/planned-expenses/manage',{signal}),enabled:Boolean(id)});
  if(dashboard.isLoading||(id&&manage.isLoading))return <div className="flow"><div className="skeleton card"/></div>;
  const expense=id?manage.data?.expenses.find(item=>item.id===id):undefined;
  if(id&&!expense)return <Navigate to="/previsioni" replace/>;
  return <WizardForm key={id??'new'} expense={expense} buckets={dashboard.data?.buckets??[]}/>;
}

function WizardForm({expense,buckets}:{expense?:ManagedPlannedExpense;buckets:Bucket[]}){
  const qc=useQueryClient();
  const [searchParams]=useSearchParams();
  const selectedMonth=asMonth(searchParams.get('mese'))||todayMonth();
  // Leaving returns to the previous screen; this is for a wizard opened directly.
  const exitTo=searchParams.get('da')==='impostazioni'?'/impostazioni/spese':'/previsioni';
  const goBack=useGoBack(exitTo);
  const editing=Boolean(expense);
  const [step,setStep]=useState(0);
  const [name,setName]=useState(expense?.name??'');
  const [description,setDescription]=useState(expense?.description??'');
  const [category,setCategory]=useState<PlannedExpenseCategory>(expense?.category??'other');
  const [bucketId,setBucketId]=useState(expense?.bucketId??buckets[0]?.id??'');
  const [amount,setAmount]=useState(expense?centsToInput(expense.configuredAmountCents??expense.amountCents):'');
  const [amountMode,setAmountMode]=useState<PlannedExpenseAmountMode>(expense?.amountMode??'fixed');
  const [frequency,setFrequency]=useState<PlannedExpenseFrequency>(expense?.frequency??'monthly');
  const [dueRule,setDueRule]=useState<PlannedExpenseDueRule>(expense?.dueRule??'month');
  const [dueDay,setDueDay]=useState(expense?.dueDay?String(expense.dueDay):'1');
  const [dueDate,setDueDate]=useState(expense?.dueDate??`${selectedMonth}-01`);
  const [startMonth,setStartMonth]=useState(asMonth(expense?.startMonth)||selectedMonth);
  const [unlimited,setUnlimited]=useState(expense?expense.durationMonths===null:true);
  const [durationMonths,setDurationMonths]=useState(expense?.durationMonths?String(expense.durationMonths):'');
  const [sheet,setSheet]=useState<'due'|'month'|null>(null);
  const [error,setError]=useState('');
  const bucket=buckets.find(item=>item.id===bucketId);
  const recurring=frequency!=='once';
  const exactOnce=frequency==='once'&&dueRule==='exact';
  const mutation=useMutation({
    mutationFn:(body:PlannedExpenseInput)=>expense
      ?api<{id:string}>(`/planned-expenses/${expense.id}`,{method:'PATCH',body:JSON.stringify(body)})
      :api<{id:string}>('/planned-expenses',{method:'POST',body:JSON.stringify(body)}),
    onSuccess:()=>{
      void qc.invalidateQueries({queryKey:['dashboard']});
      void qc.invalidateQueries({queryKey:['planned-expenses']});
      goBack();
    },
    onError:()=>setError(t.saveFailed),
  });

  function chooseCategory(value:PlannedExpenseCategory){
    setCategory(value);
    const preset=defaultFrequency(value);
    if(preset)setFrequency(preset);
    setError('');
  }
  function validate(target:number){
    if(target>=0){
      if(!name.trim())return t.enterName;
      if(!bucketId)return t.pickBucket;
    }
    if(target>=1){
      let cents:bigint;
      try{cents=BigInt(eurosToCents(amount))}catch{return t.enterAmount}
      if(cents<=0n)return t.amountPositive;
      if(dueRule==='exact'&&recurring){const day=Number(dueDay);if(!Number.isInteger(day)||day<1||day>31)return t.enterDay}
      if(exactOnce&&!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))return t.pickDate;
      if(!exactOnce&&!startMonth)return t.pickMonth;
    }
    if(target>=2&&frequency==='monthly'&&!unlimited){const months=Number(durationMonths);if(!Number.isInteger(months)||months<1)return t.enterDuration}
    return '';
  }
  function next(){
    const problem=validate(step);
    if(problem){setError(problem);return}
    setError('');
    if(step<2){setStep(step+1);return}
    mutation.mutate({
      name:name.trim(),
      description:description.trim()||null,
      category,
      bucketId,
      amountCents:eurosToCents(amount),
      amountMode,
      frequency,
      dueRule,
      dueDay:dueRule==='exact'&&recurring?Number(dueDay):null,
      dueDate:exactOnce?dueDate:null,
      startMonth:exactOnce?dueDate.slice(0,7):startMonth,
      durationMonths:frequency==='monthly'&&!unlimited?Number(durationMonths):null,
    });
  }
  const dueLabel=dueRule!=='exact'?t.dueRule[dueRule]:recurring?t.onDay(dueDay||'—'):dayAndMonth.format(new Date(`${dueDate}T12:00:00`));
  const finalMonth=frequency==='monthly'&&!unlimited&&Number(durationMonths)>0?formatMonth(shiftMonth(startMonth,Number(durationMonths)-1)):null;

  return <div className="flow wizard">
    <header className="flow-header">
      {step===0?<BackLink to={exitTo} label={common.back}><ChevronLeft aria-hidden="true"/></BackLink>:<button type="button" className="ib" onClick={()=>{setStep(step-1);setError('')}} aria-label={t.previousStep}><ChevronLeft aria-hidden="true"/></button>}
      <span className="cap"><Facts items={[editing?t.editExpense:common.newExpense,t.stepOf(step+1)]}/></span>
      <BackLink to={exitTo} label={common.cancel}><X aria-hidden="true"/></BackLink>
    </header>
    <div className="steps" aria-hidden="true">{[0,1,2].map(index=><span key={index} className={index<=step?'on':''}/>)}</div>
    {step>0&&<div className="chip-row summary-chips"><span className="chip static">{name}</span><span className="chip static">{labels.category[category]}</span>{bucket&&<span className="chip static"><i className="dot" style={{background:bucket.color}}/>{bucket.name}</span>}</div>}
    <h1 className="wizard-title">{t.steps[step]}</h1>

    {step===0&&<>
      <label className="field"><span className="cap">{common.name}</span><span className="input on-surface"><input value={name} onChange={event=>{setName(event.currentTarget.value);setError('')}} placeholder={t.nameExample} maxLength={80} aria-label={t.expenseName} autoFocus enterKeyHint="next"/></span></label>
      <div className="field"><span className="cap">{common.type}</span><div className="tile-grid two">{categories.map(value=><button type="button" key={value} className={`option-tile${category===value?' on':''}`} aria-pressed={category===value} onClick={()=>chooseCategory(value)}>{labels.category[value]}</button>)}</div></div>
      <div className="field"><span className="cap">{t.chargedTo}</span>{buckets.length?<div className="chip-row">{buckets.map(item=><button type="button" key={item.id} className="chip" aria-pressed={bucketId===item.id} onClick={()=>{setBucketId(item.id);setError('')}}><i className="dot" style={{background:item.color}}/>{item.name}</button>)}</div>:<p className="note">{t.bucketFirst}</p>}</div>
    </>}

    {step===1&&<>
      <div className="pills" role="group" aria-label={t.amountType}><button type="button" aria-pressed={amountMode==='fixed'} onClick={()=>setAmountMode('fixed')}>{common.fixedAmount}</button><button type="button" aria-pressed={amountMode==='estimated'} onClick={()=>setAmountMode('estimated')}>{t.estimatedShort}</button></div>
      <label className="tile wizard-amount"><span className="cap">{amountMode==='fixed'?t.amountEach:t.estimateEach}</span><span className="wizard-amount-input mono"><span className="mu">€</span><input inputMode="decimal" placeholder={shownDecimal('0,00')} value={shownDecimal(amount)} onChange={event=>{setAmount(sanitizeDecimalInput(event.currentTarget.value));setError('')}} aria-label={amountMode==='fixed'?common.fixedAmount:common.estimatedAmount}/></span></label>
      <div className="field"><span className="cap">{common.frequency}</span><div className="tile-grid three">{frequencies.map(item=><button type="button" key={item} className={`option-tile${frequency===item?' on':''}`} aria-pressed={frequency===item} onClick={()=>{setFrequency(item);setError('')}}>{labels.frequency[item]}<span className="mono mu">{t.frequencyHint[item]}</span></button>)}</div></div>
      <div className="tile-grid two">
        <button type="button" className="option-tile left" onClick={()=>setSheet('due')}><span className="cap">{common.due}</span>{dueLabel}</button>
        {!exactOnce&&<button type="button" className="option-tile left" onClick={()=>setSheet('month')}><span className="cap">{recurring?t.fromMonth:t.plannedMonth}</span>{formatMonth(startMonth)}</button>}
      </div>
    </>}

    {step===2&&<>
      <label className="field"><span className="cap">{t.descriptionOptional}</span><span className="input on-surface"><textarea value={description} onChange={event=>setDescription(event.currentTarget.value)} placeholder={t.descriptionExample} maxLength={300} aria-label={common.description}/></span></label>
      {frequency==='monthly'&&<div className="field"><span className="cap">{t.duration}</span><div className="pills" role="group" aria-label={t.duration}><button type="button" aria-pressed={unlimited} onClick={()=>setUnlimited(true)}>{t.noEnd}</button><button type="button" aria-pressed={!unlimited} onClick={()=>setUnlimited(false)}>{t.monthCount}</button></div>{!unlimited&&<span className="input on-surface"><input type="number" min="1" step="1" inputMode="numeric" value={durationMonths} onChange={event=>{setDurationMonths(event.currentTarget.value);setError('')}} placeholder={t.countExample} aria-label={t.monthCount}/></span>}{finalMonth&&<small className="mu">{t.lastTime} <strong>{finalMonth}</strong></small>}</div>}
      <section className="tile wizard-review">
        <span className="cap">{t.review}</span>
        <p className="row-between"><strong>{name}</strong><span>{labels.category[category]}</span></p>
        <p className="row-between mono"><span>{amountMode==='fixed'?t.fixedOf(`€${shownDecimal(amount||'0')}`):t.estimatedOf(`€${shownDecimal(amount||'0')}`)}</span><span>{labels.frequency[frequency]}</span></p>
        <p className="mu"><Facts items={[bucket?.name,dueLabel,!exactOnce&&t.since(monthYearInText(startMonth))]}/></p>
        {amountMode==='estimated'&&<p className="note">{t.estimateHint}</p>}
      </section>
    </>}

    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <button type="button" className="btn with-arrow" onClick={next} disabled={mutation.isPending||!buckets.length}>{mutation.isPending?common.saving:step<2?common.continue:editing?common.saveChanges:t.createExpense}<span className="btn-arrow" aria-hidden="true"><ArrowRight/></span></button>
    </div>

    {sheet==='due'&&<Modal title={common.due} onClose={()=>setSheet(null)}><div className="stack">
      <div className="sheet-list">{dueRules.map(rule=><button type="button" key={rule} className="sheet-option" aria-pressed={dueRule===rule} onClick={()=>setDueRule(rule)}><span>{t.dueRule[rule]}<small>{t.dueRuleHint[rule]}</small></span></button>)}</div>
      {dueRule==='exact'&&recurring&&<label>{t.dayOfMonth}<input type="number" min="1" max="31" inputMode="numeric" value={dueDay} onChange={event=>setDueDay(event.currentTarget.value)}/></label>}
      {dueRule==='exact'&&!recurring&&<Calendar value={dueDate} onChange={value=>{setDueDate(value);setStartMonth(value.slice(0,7))}}/>}
      <div className="flow-foot"><button type="button" className="primary" onClick={()=>setSheet(null)}>{common.done}</button></div>
    </div></Modal>}
    {sheet==='month'&&<Modal title={recurring?t.fromMonth:t.plannedMonth} onClose={()=>setSheet(null)}><div className="stack">
      <MonthPicker value={startMonth} onChange={setStartMonth}/>
      <div className="flow-foot"><button type="button" className="primary" onClick={()=>setSheet(null)} disabled={!startMonth}>{common.done}</button></div>
    </div></Modal>}
  </div>;
}
