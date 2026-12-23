import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Camera,Check,ImagePlus,Landmark,Lock,Pencil,Plus,Trash2,X } from 'lucide-react';
import { Link,Navigate,useParams } from 'react-router-dom';
import { api,ApiError } from '../../lib/api';
import { centsToInput,eurosToCents,formatEuro,sanitizeDecimalInput,shownDecimal } from '../../lib/money';
import { labels } from '../../i18n/labels';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useGoBack } from '../../lib/useGoBack';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { bucketLogo,bucketLogoUrl,logoBackgrounds,prepareLogo } from '../../lib/bucketLogo';
import { knownInstitutions,productTypes } from '../../lib/institutions';
import { bucketTypeDefaults,bucketTypes } from '../../lib/bucketTypes';
import { invitesMarketValue } from '../../lib/marketValue';
import { defaultReminder,monthsFromNow,reminderMonths,type ReminderMonths } from '../../lib/updateReminder';
import { UpdateReminderField } from '../../components/UpdateReminderField';
import { SelectControl } from '../../components/SelectControl';
import { refreshFinancialData } from '../../lib/queryInvalidation';
import { DateField } from '../../components/DateField';
import { BucketSquare } from '../../components/BucketSquare';
import { BucketColorPicker } from '../../components/BucketColorPicker';
import { Modal } from '../../components/Modal';
import { Money } from '../../components/Money';
import type { Bucket,Dashboard,LogoBackground,ManagedPlannedExpense,ProductType,ValueTracking } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';
import { common } from '../../i18n/common';
import { bucketEditor as t } from '../../i18n/bucketEditor';

const LIST_PATH='/impostazioni/bucket';

function useDashboard(){
  return useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
}

export function BucketsPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const dashboard=useDashboard();
  const plans=useQuery({queryKey:['planned-expenses','manage'],queryFn:({signal})=>api<{expenses:ManagedPlannedExpense[]}>('/planned-expenses/manage',{signal})});
  const [deleting,setDeleting]=useState<Bucket|null>(null);
  const buckets=dashboard.data?.buckets??[];
  const included=buckets.filter(bucket=>bucket.includeInTotal);
  const total=included.reduce((sum,bucket)=>sum+BigInt(bucket.balanceCents),0n);
  const excluded=buckets.length-included.length;
  const newLink=<Link className={mobile?'ib lime':'btn sm'} to={`${LIST_PATH}/nuovo`} aria-label={mobile?t.newBucket:undefined}><Plus aria-hidden="true"/>{!mobile&&t.newBucket}</Link>;

  return <SettingsPanel title={t.title} action={mobile?newLink:undefined} footer={mobile?undefined:<><span className="foot-note">{t.footNote(formatEuro('0'))}</span>{newLink}</>}>
    {dashboard.isLoading?<div className="skeleton hero"/>:dashboard.isError?<p className="form-error">{t.loadFailed}</p>:buckets.length===0?<div className="empty"><span className="empty-icon"><Plus/></span><h3>{common.noBuckets}</h3><p>{t.noneHint}</p><Link className="btn sm" to={`${LIST_PATH}/nuovo`}>{t.create}</Link></div>:<>
      <section className="hero-tile manage-hero">
        <div className="row-between"><div><span className="cap">{t.total}</span><Money className="hero-amount mono" cents={total} hidden={hidden}/></div><span className="mono hero-meta">{t.active(included.length)}{excluded>0&&<><br/>{t.excluded(excluded)}</>}</span></div>
        <span className="share-bar" aria-hidden="true">{included.filter(bucket=>BigInt(bucket.balanceCents)>0n).map(bucket=><i key={bucket.id} style={{flex:Number(BigInt(bucket.balanceCents)),background:bucket.color}}/>)}</span>
      </section>
      <div className="manage-list">{buckets.map(bucket=><article className={`manage-row${bucket.includeInTotal?'':' muted'}`} key={bucket.id}>
        <BucketSquare type={bucket.type} color={bucket.color} size={40} logo={bucketLogo(bucket)}/>
        <span className="grow"><strong className="manage-name"><span>{bucket.name}</span>{!bucket.includeInTotal&&<span className="tag">{t.excludedTag}</span>}</strong><small><Facts items={[labels.bucketType[bucket.type],bucket.institution,bucket.description]}/></small></span>
        <span className="mono manage-amount">{formatEuro(bucket.balanceCents,hidden)}</span>
        <Link className="act-btn" to={`${LIST_PATH}/${bucket.id}`} aria-label={t.edit(bucket.name)} title={common.edit}><Pencil aria-hidden="true"/></Link>
        <button type="button" className="act-btn neg" onClick={()=>setDeleting(bucket)} aria-label={t.delete(bucket.name)} title={common.delete}><Trash2 aria-hidden="true"/></button>
      </article>)}</div>
      {mobile&&<p className="sub-note">{t.mobileNote(formatEuro('0'))}</p>}
    </>}
    {deleting&&<DeleteBucketSheet bucket={deleting} plannedCount={(plans.data?.expenses??[]).filter(expense=>expense.bucketId===deleting.id&&!expense.archivedAt).length} onClose={()=>setDeleting(null)}/>}
  </SettingsPanel>;
}

function DeleteBucketSheet({bucket,plannedCount,onClose}:{bucket:Bucket;plannedCount:number;onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const empty=BigInt(bucket.balanceCents)===0n;
  const remove=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}`,{method:'DELETE'}),
    onSuccess:()=>{
      refreshFinancialData(qc);
      void qc.invalidateQueries({queryKey:['templates']});
      void qc.invalidateQueries({queryKey:['planned-expenses']});
      onClose();
    },
  });
  const errorCode=remove.error instanceof ApiError?remove.error.code:undefined;
  return <Modal title={t.deleteTitle(bucket.name)} onClose={onClose}><div className="confirm-sheet left">
    <span className="confirm-icon danger"><Trash2 aria-hidden="true"/></span>
    <div className="sheet-card"><BucketSquare type={bucket.type} color={bucket.color} size={36} logo={bucketLogo(bucket)}/><strong className="grow">{bucket.name}</strong><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></div>
    <span className="cap">{t.beforeDeleting}</span>
    <ul className="rule-list">
      <li className={empty?'ok':'bad'}><span className="rule-dot" aria-hidden="true">{empty?<Check/>:<X/>}</span>{t.mustBeEmpty(formatEuro('0'))}</li>
      <li className={plannedCount===0?'ok':'bad'}><span className="rule-dot" aria-hidden="true">{plannedCount===0?<Check/>:<X/>}</span>{plannedCount===0?t.noPlanned:t.archiveFirst(plannedCount)}</li>
    </ul>
    <small>{t.historyStays}</small>
    {remove.isError&&<p className="form-error" role="alert">{errorCode==='BUCKET_HAS_ACTIVE_PLANNED_EXPENSES'?t.stillPlanned:errorCode==='BUCKET_MUST_BE_EMPTY'?t.stillFull:t.deleteFailed}</p>}
    {!empty&&<Link className="btn" to={`/sposta/trasferisci?da=${bucket.id}`}>{t.transferBalance}</Link>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onClose} disabled={remove.isPending}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>remove.mutate()} disabled={!empty||plannedCount>0||remove.isPending}>{remove.isPending?common.deleting:common.delete}</button></div>
  </div></Modal>;
}

export function BucketEditorPage(){
  const {id}=useParams();
  const dashboard=useDashboard();
  if(!id)return <BucketEditor/>;
  if(dashboard.isLoading)return <SettingsPanel section={t.title} title={common.editBucket} back={LIST_PATH} closeIcon><div className="skeleton card"/></SettingsPanel>;
  const bucket=dashboard.data?.buckets.find(item=>item.id===id);
  if(!bucket)return <Navigate to={LIST_PATH} replace/>;
  return <BucketEditor key={bucket.id} bucket={bucket}/>;
}

type EditorTab='general'|'look'|'where';
const trackingOptions:(ValueTracking|null)[]=[null,'manual','automatic'];
function ValueTrackingField({value,onChange}:{value:ValueTracking|null;onChange:(value:ValueTracking|null)=>void}){
  return <div className="field"><span className="cap" id="value-tracking">{t.followValue}</span>
    <div className="pills" role="group" aria-labelledby="value-tracking">{trackingOptions.map(option=><button type="button" key={option??'none'} aria-pressed={value===option} onClick={()=>onChange(option)}>{t.tracking[option??'none'].label}</button>)}</div>
    <small className="field-note">{t.tracking[value??'none'].note}</small>
  </div>;
}

const tabs:EditorTab[]=['general','look','where'];

function BucketEditor({bucket}:{bucket?:Bucket}){
  const {hidden}=useAmountPrivacy();
  const goBack=useGoBack(LIST_PATH);
  const suggestions=knownInstitutions(useDashboard().data?.buckets??[]);
  const qc=useQueryClient();
  const [name,setName]=useState(bucket?.name??'');
  const [type,setType]=useState<Bucket['type']>(bucket?.type??'spending');
  const [color,setColor]=useState(bucket?.color??bucketTypeDefaults.spending.color);
  // undefined: logo unchanged; a data URL: new logo; null: logo removed.
  const [logo,setLogo]=useState<string|null|undefined>(undefined);
  const [suggested,setSuggested]=useState<string|null>(null);
  const [institution,setInstitution]=useState(bucket?.institution??'');
  const [productType,setProductType]=useState<ProductType|''>(bucket?.productType??'');
  const [logoBackground,setLogoBackground]=useState<LogoBackground>(bucket?.logoBackground??'auto');
  const [reminder,setReminder]=useState<ReminderMonths|null>(reminderMonths.find(item=>item===bucket?.updateReminder?.everyMonths)??null);
  const [reminderDate,setReminderDate]=useState(bucket?.updateReminder?.nextOn??'');
  // Untouched, the calendar is not sent: saving a new name must not move it.
  const [reminderTouched,setReminderTouched]=useState(false);
  const [withdrawalProtected,setWithdrawalProtected]=useState(bucket?.withdrawalProtected??false);
  const [valueTracking,setValueTracking]=useState<ValueTracking|null>(bucket?.valueTracking??null);
  const [tab,setTab]=useState<EditorTab>('general');
  const [nameError,setNameError]=useState(false);
  const [goalTarget,setGoalTarget]=useState(bucket?.goalTargetCents?centsToInput(bucket.goalTargetCents):'');
  const [goalDate,setGoalDate]=useState(bucket?.goalDate??'');
  const [goalError,setGoalError]=useState('');
  const [logoBusy,setLogoBusy]=useState(false);
  const [logoError,setLogoError]=useState('');
  const fileInput=useRef<HTMLInputElement>(null);
  const logoUrl=logo===undefined?(bucket?bucketLogoUrl(bucket):null):logo;
  const previewLogo=logoUrl?{url:logoUrl,background:logoBackground}:null;
  const placement=[institution.trim(),productType?labels.productType[productType]:''].filter(Boolean);
  const save=useMutation({
    mutationFn:(body:unknown)=>bucket?api(`/buckets/${bucket.id}`,{method:'PATCH',body:JSON.stringify(body)}):api('/buckets',{method:'POST',body:JSON.stringify(body)}),
    onSuccess:()=>{
      refreshFinancialData(qc);
      void qc.invalidateQueries({queryKey:['templates']});
      goBack();
    },
  });

  async function chooseLogo(file:File){
    setLogoBusy(true);setLogoError('');
    try{
      const prepared=await prepareLogo(file);
      setLogo(prepared.dataUrl);
      setSuggested(prepared.color);
    }catch(caught){
      setLogoError((caught as Error).message||t.logoUnusable);
    }finally{setLogoBusy(false)}
  }
  function removeLogo(){setLogo(null);setSuggested(null);setLogoError('')}

  function chooseType(next:Bucket['type']){
    setType(next);
    // A new bucket follows the type's default colour until one is picked.
    if(bucket)return;
    setColor(bucketTypeDefaults[next].color);
    if(!reminderTouched)showReminder(defaultReminder(next,productType));
  }
  function chooseProduct(next:ProductType|''){
    setProductType(next);
    if(!bucket&&!reminderTouched)showReminder(defaultReminder(type,next));
  }
  function showReminder(months:ReminderMonths|null){
    setReminder(months);
    setReminderDate(months?monthsFromNow(months):'');
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    // The name lives on the first tab: a hidden required field could not be reported by the browser.
    if(!name.trim()){setTab('general');setNameError(true);return}
    // The goal belongs to goal buckets: for any other type the stored values are left alone.
    let goal:{goalTargetCents?:string|null;goalDate?:string|null}={};
    if(type==='goal'){
      try{
        const target=goalTarget.trim()?eurosToCents(goalTarget):null;
        if(target!==null&&BigInt(target)===0n)throw new Error(t.goalPositive);
        goal={goalTargetCents:target,goalDate:goalDate||null};
        setGoalError('');
      }catch(caught){setTab('general');setGoalError((caught as Error).message);return}
    }
    const form=new FormData(event.currentTarget);
    save.mutate({
      ...goal,
      name:name.trim(),
      description:String(form.get('description')??'').trim()||null,
      type,
      icon:bucket?.icon??bucketTypeDefaults[type].icon,
      color,
      monthlyTargetCents:bucket?.monthlyTargetCents??null,
      institution:institution.trim()||null,
      productType:productType||null,
      accountReference:String(form.get('accountReference')??'').trim()||null,
      ...(logo!==undefined&&{logo}),
      logoBackground,
      ...((reminderTouched||!bucket)&&{updateReminder:reminder?{everyMonths:reminder,startOn:reminderDate}:null}),
      withdrawalProtected,
      valueTracking,
    });
  }
  const saveError=save.error instanceof ApiError
    ?save.error.code==='BUCKET_LOGO_TOO_LARGE'?t.logoTooLarge:save.error.code==='BUCKET_LOGO_INVALID'?t.logoInvalid:undefined
    :undefined;

  const label=bucket?common.saveChanges:t.create;
  return <SettingsPanel section={t.title} title={bucket?common.editBucket:t.newBucket} back={LIST_PATH} closeIcon footer={<button type="submit" form="bucket-form" className="btn" disabled={save.isPending}>{save.isPending?common.saving:label}</button>}>
    <section className="bucket-hero" style={{background:`color-mix(in srgb, ${color} 74%, #000)`}} aria-label={t.preview}>
      <div className="row-between"><div className="bucket-hero-title">{previewLogo&&<BucketSquare type={type} color={color} size={36} logo={previewLogo}/>}<h2>{name.trim()||t.nameFallback}</h2></div><span className="mono bucket-hero-chip">{labels.bucketType[type]}</span></div>
      <Money className="mono bucket-hero-amount" cents={bucket?.balanceCents??'0'} hidden={hidden}/>
      {placement.length>0&&<div className="mono bucket-hero-meta"><span><Facts items={placement}/></span></div>}
    </section>
    <div className="pills" role="tablist" aria-label={t.sections}>{tabs.map(item=><button type="button" role="tab" id={`bucket-tab-${item}`} aria-selected={tab===item} aria-controls={`bucket-panel-${item}`} key={item} onClick={()=>setTab(item)}>{t.tab[item]}</button>)}</div>
    <form id="bucket-form" className="sub-form" noValidate onSubmit={submit}>
      <div className="sub-form" role="tabpanel" id="bucket-panel-general" aria-labelledby="bucket-tab-general" hidden={tab!=='general'}>
      <label className="field"><span className="cap">{common.name}</span><span className="input on-surface"><input name="name" value={name} onChange={event=>{setName(event.target.value);setNameError(false)}} aria-invalid={nameError||undefined} placeholder={t.nameExample} maxLength={60} enterKeyHint="next"/></span></label>
        {nameError&&<p className="form-error" role="alert">{t.nameMissing}</p>}
      <label className="field"><span className="cap">{t.descriptionOptional}</span><span className="input on-surface"><textarea name="description" defaultValue={bucket?.description??''} maxLength={300} placeholder={t.descriptionExample}/></span></label>
      <fieldset className="field"><legend className="cap">{common.type}</legend><div className="choice-row">{bucketTypes.map(item=><button type="button" className={type===item?'choice selected':'choice'} onClick={()=>chooseType(item)} aria-pressed={type===item} key={item}><BucketSquare type={item} color={type===item?color:'var(--mu)'} size={34}/><strong>{labels.bucketType[item]}</strong></button>)}</div></fieldset>
      {(valueTracking||bucket?.valueTracking||invitesMarketValue({type}))&&<ValueTrackingField value={valueTracking} onChange={setValueTracking}/>}
      <UpdateReminderField months={reminder} date={reminderDate} onMonths={months=>{setReminderTouched(true);showReminder(months)}} onDate={date=>{setReminderTouched(true);setReminderDate(date)}}/>
        {type==='goal'&&<>
          <label className="field"><span className="cap">{t.goalAmount}</span><span className="input on-surface"><span aria-hidden="true">€</span><input name="goalTarget" inputMode="decimal" value={shownDecimal(goalTarget)} onChange={event=>{setGoalTarget(sanitizeDecimalInput(event.target.value));setGoalError('')}} placeholder={t.goalExample} aria-invalid={goalError?true:undefined} enterKeyHint="next"/></span></label>
          <div className="field"><span className="cap">{t.goalDateOptional}</span><DateField label={t.goalDate} value={goalDate} onChange={setGoalDate} clearable/><small className="field-note">{t.goalHint}</small></div>
          {goalError&&<p className="form-error" role="alert">{goalError}</p>}
        </>}
      <div className="field"><button type="button" className="switch-row protect-row" role="switch" aria-checked={withdrawalProtected} onClick={()=>setWithdrawalProtected(value=>!value)}><span className="protect-label"><Lock aria-hidden="true"/><span>{t.protect}<small>{t.protectHint}</small></span></span><i aria-hidden="true"/></button></div>
      </div>
      <div className="sub-form" role="tabpanel" id="bucket-panel-look" aria-labelledby="bucket-tab-look" hidden={tab!=='look'}>
      <div className="field">
        <span className="cap" id="bucket-logo-label">{t.logoOptional}</span>
        <div className="logo-field" role="group" aria-labelledby="bucket-logo-label">
          <button type="button" className="logo-pick" onClick={()=>fileInput.current?.click()} disabled={logoBusy} aria-label={logoUrl?t.changeLogo:t.addLogo}>
            <BucketSquare type={type} color={color} size={56} logo={previewLogo}/>
            <span className="avatar-badge" aria-hidden="true"><Camera/></span>
          </button>
          <div className="logo-field-text">
            <span className="logo-actions">
              <button type="button" className="text-btn" onClick={()=>fileInput.current?.click()} disabled={logoBusy}><ImagePlus aria-hidden="true"/>{logoBusy?t.loading:logoUrl?t.change:t.addLogo}</button>
              {logoUrl&&<button type="button" className="text-btn" onClick={removeLogo} disabled={logoBusy}><Trash2 aria-hidden="true"/>{t.remove}</button>}
            </span>
            <small className="field-note">{t.logoHint}</small>
          </div>
          <input ref={fileInput} hidden type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void chooseLogo(file)}}/>
        </div>
        {logoUrl&&<fieldset className="logo-background"><legend>{t.logoBackground}</legend><div className="segmented">{logoBackgrounds.map(item=><button type="button" key={item} className={logoBackground===item?'active':undefined} aria-pressed={logoBackground===item} onClick={()=>setLogoBackground(item)}>{labels.logoBackground[item]}</button>)}</div></fieldset>}
        {suggested&&suggested.toLowerCase()!==color.toLowerCase()&&<button type="button" className="logo-suggest" style={{'--bucket-color':suggested} as React.CSSProperties} onClick={()=>setColor(suggested)}><i aria-hidden="true"/>{t.useLogoColor}</button>}
        {logoError&&<p className="form-error" role="alert">{logoError}</p>}
      </div>
      <fieldset className="field"><legend className="cap">{common.color}</legend><BucketColorPicker value={color} onChange={setColor}/></fieldset>
      </div>
      <div className="sub-form" role="tabpanel" id="bucket-panel-where" aria-labelledby="bucket-tab-where" hidden={tab!=='where'}>
      <fieldset className="field where-field">
        <legend className="cap">{t.where}</legend>
        <span className="input on-surface"><Landmark aria-hidden="true"/><input name="institution" value={institution} onChange={event=>setInstitution(event.target.value)} list="bucket-institutions" placeholder={t.institutionExample} aria-label={t.institution} maxLength={60} autoComplete="off" enterKeyHint="next"/></span>
        <datalist id="bucket-institutions">{suggestions.map(name=><option value={name} key={name}/>)}</datalist>
        <SelectControl value={productType} onChange={value=>chooseProduct(value as ProductType|'')} placeholder={t.productType} ariaLabel={t.productType} options={[{value:'',label:t.noProductType},...productTypes.map(value=>({value,label:labels.productType[value]}))]}/>
        {!bucket&&!reminderTouched&&productType==='pension_fund'&&<small className="field-note">{t.pensionReminder}</small>}
        <span className="input on-surface"><input name="accountReference" defaultValue={bucket?.accountReference??''} placeholder={t.referenceExample} aria-label={t.reference} maxLength={40} autoComplete="off" enterKeyHint="done"/></span>
        <small className="field-note">{t.referenceHint}</small>
      </fieldset>
      </div>
      {save.isError&&<p className="form-error" role="alert">{saveError??(bucket?t.saveFailed:t.createFailed)}</p>}
    </form>
  </SettingsPanel>;
}
