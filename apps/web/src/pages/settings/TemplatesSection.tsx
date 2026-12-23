import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { LayoutTemplate,Pencil,Plus,Split,Trash2,TriangleAlert } from 'lucide-react';
import { Link,Navigate,useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatEuro,normalizePercentageInput,safeCents,sanitizeDecimalInput,sanitizePercentageInput,shownDecimal } from '../../lib/money';
import { labels } from '../../i18n/labels';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useGoBack } from '../../lib/useGoBack';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { formatBasisPoints,percentageToBasisPoints,remainderTarget,templateInputs,templateShares,templateTotalCents,unavailableBuckets,type DistributionTemplate,type TemplateMode } from '../../lib/templates';
import { Modal } from '../../components/Modal';
import { RemainderPicker } from '../../components/RemainderPicker';
import type { Bucket,Dashboard } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';
import { common } from '../../i18n/common';
import { templates as t } from '../../i18n/templates';

const LIST_PATH='/impostazioni/template';
type TemplateItemInput={bucketId:string;amountCents?:string;percentageBasisPoints?:number;receivesRemainder?:boolean};

function useTemplates(){
  return useQuery({queryKey:['templates'],queryFn:({signal})=>api<{templates:DistributionTemplate[]}>('/templates',{signal})});
}
function useDashboard(){
  return useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
}

export function TemplatesPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const templates=useTemplates();
  const dashboard=useDashboard();
  const [deleting,setDeleting]=useState<DistributionTemplate|null>(null);
  const buckets=dashboard.data?.buckets??[];
  const list=templates.data?.templates??[];
  const newLink=<Link className={mobile?'ib lime':'btn sm'} to={`${LIST_PATH}/nuovo`} aria-label={mobile?t.new:undefined}><Plus aria-hidden="true"/>{!mobile&&t.new}</Link>;

  return <SettingsPanel title={t.title} lead={t.lead} action={mobile?newLink:undefined} footer={mobile?undefined:<><span className="foot-note">{t.note}</span>{newLink}</>}>
    {templates.isLoading?<div className="skeleton card"/>:templates.isError?<p className="form-error">{t.loadFailed}</p>:list.length===0?<div className="empty"><span className="empty-icon"><LayoutTemplate/></span><h3>{t.none}</h3><p>{t.noneHint}</p><Link className="btn sm" to={`${LIST_PATH}/nuovo`}>{t.create}</Link></div>
      :<div className="template-list">{list.map(template=>{
        const shares=templateShares(template,buckets);
        const percentage=template.mode==='percentage';
        const summary=percentage?t.ofTotal(formatBasisPoints(template.items.reduce((sum,item)=>sum+(item.percentageBasisPoints??0),0))):formatEuro(templateTotalCents(template),hidden);
        return <article className="tile template-tile" key={template.id}>
          <div className="template-head"><span className="template-kind" aria-label={percentage?t.percentages:t.fixedAmounts}>{percentage?'%':'€'}</span><span className="grow"><strong>{template.name}</strong><small className="mono"><Facts items={[labels.buckets(template.items.length),summary]}/></small></span></div>
          {shares.length>0&&<span className="share-bar" aria-hidden="true">{shares.map(share=><i key={share.bucketId} style={{flex:share.weight,background:share.color}}/>)}</span>}
          <ul className="legend">{shares.map(share=><li key={share.bucketId}><i style={{background:share.color}} aria-hidden="true"/>{share.name} <b className="mono">{percentage?formatBasisPoints(share.basisPoints??0):formatEuro(share.amountCents??'0',hidden)}</b></li>)}</ul>
          <div className="template-actions">
            <Link className="btn ink sm grow" to={`/sposta/distribuisci?template=${template.id}`}><Split aria-hidden="true"/>{t.use}</Link>
            <Link className="act-btn" to={`${LIST_PATH}/${template.id}`} aria-label={t.edit(template.name)} title={common.edit}><Pencil aria-hidden="true"/></Link>
            <button type="button" className="act-btn neg" onClick={()=>setDeleting(template)} aria-label={t.delete(template.name)} title={common.delete}><Trash2 aria-hidden="true"/></button>
          </div>
        </article>;
      })}</div>}
    {deleting&&<DeleteTemplateSheet template={deleting} onClose={()=>setDeleting(null)}/>}
  </SettingsPanel>;
}

function DeleteTemplateSheet({template,onClose}:{template:DistributionTemplate;onClose:()=>void}){
  const qc=useQueryClient();
  const remove=useMutation({
    mutationFn:()=>api(`/templates/${template.id}`,{method:'DELETE'}),
    onSuccess:()=>{
      qc.setQueryData<{templates:DistributionTemplate[]}>(['templates'],current=>current&&{templates:current.templates.filter(item=>item.id!==template.id)});
      void qc.invalidateQueries({queryKey:['templates']});
      onClose();
    },
  });
  return <Modal title={t.deleteTitle} onClose={onClose}><div className="confirm-sheet">
    <span className="confirm-icon danger"><Trash2 aria-hidden="true"/></span>
    <p>{t.deleteQuestion(template.name)}</p>
    <small>{t.deleteHint}</small>
    {remove.isError&&<p className="form-error" role="alert">{t.deleteFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onClose} disabled={remove.isPending}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>remove.mutate()} disabled={remove.isPending}>{remove.isPending?common.deleting:common.delete}</button></div>
  </div></Modal>;
}

export function TemplateEditorPage(){
  const {id}=useParams();
  const templates=useTemplates();
  const dashboard=useDashboard();
  const title=id?t.editTitle:t.new;
  if(dashboard.isLoading||(id&&templates.isLoading))return <SettingsPanel section={t.title} title={title} back={LIST_PATH} closeIcon><div className="skeleton card"/></SettingsPanel>;
  const template=id?templates.data?.templates.find(item=>item.id===id):undefined;
  if(id&&!template)return <Navigate to={LIST_PATH} replace/>;
  return <TemplateEditor key={id??'new'} template={template} buckets={dashboard.data?.buckets??[]}/>;
}

function TemplateEditor({template,buckets}:{template?:DistributionTemplate;buckets:Bucket[]}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const goBack=useGoBack(LIST_PATH);
  const [name,setName]=useState(template?.name??'');
  const [mode,setMode]=useState<TemplateMode>(template?.mode??'percentage');
  const [values,setValues]=useState<Record<string,string>>(()=>template?templateInputs(template):{});
  const [remainderId,setRemainderId]=useState<string|null>(()=>template?.items.find(item=>item.receivesRemainder)?.bucketId??null);
  const [error,setError]=useState('');
  const missing=template?unavailableBuckets(template,buckets):[];
  const items=buckets.flatMap<TemplateItemInput>(bucket=>{
    const value=values[bucket.id]??'';
    if(mode==='fixed'){const amount=safeCents(value);return amount>0n?[{bucketId:bucket.id,amountCents:amount.toString()}]:[]}
    const percentageBasisPoints=percentageToBasisPoints(value);
    return percentageBasisPoints>0?[{bucketId:bucket.id,percentageBasisPoints}]:[];
  });
  const percentageTotal=items.reduce((sum,item)=>sum+(item.percentageBasisPoints??0),0);
  const remainderBucketId=mode==='percentage'?remainderTarget(items.map(item=>({id:item.bucketId,basisPoints:item.percentageBasisPoints??0})),remainderId):null;
  const fixedTotal=items.reduce((sum,item)=>sum+BigInt(item.amountCents??'0'),0n);
  const weightOf=(item:TemplateItemInput)=>mode==='percentage'?item.percentageBasisPoints??0:Number(BigInt(item.amountCents??'0'));
  const colors=new Map(buckets.map(bucket=>[bucket.id,bucket.color]));
  const filled=new Set(items.map(item=>item.bucketId));
  const save=useMutation({
    mutationFn:()=>{
      const body=JSON.stringify({name:name.trim(),mode,items:items.map(item=>item.bucketId===remainderBucketId?{...item,receivesRemainder:true}:item)});
      return template?api(`/templates/${template.id}`,{method:'PUT',body}):api('/templates',{method:'POST',body});
    },
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['templates']});goBack()},
  });

  function change(bucketId:string,value:string){setValues(current=>({...current,[bucketId]:mode==='percentage'?sanitizePercentageInput(value):sanitizeDecimalInput(value)}));setError('')}
  function changeMode(next:TemplateMode){if(next===mode)return;setMode(next);setValues({});setRemainderId(null);setError('')}
  function submit(event:FormEvent){
    event.preventDefault();
    if(!name.trim()){setError(t.enterName);return}
    if(!items.length){setError(t.enterValue);return}
    if(mode==='percentage'&&percentageTotal!==10000){setError(t.mustBeWhole);return}
    save.mutate();
  }

  const complete=mode==='percentage'?percentageTotal===10000:fixedTotal>0n;
  return <SettingsPanel section={t.title} title={template?t.editTitle:t.new} back={LIST_PATH} closeIcon footer={<button type="submit" form="template-form" className="btn" disabled={save.isPending}>{save.isPending?common.saving:t.save}</button>}>
    <form id="template-form" className="sub-form" onSubmit={submit}>
      <label className="field"><span className="cap">{t.nameLabel}</span><span className="input on-surface"><input value={name} onChange={event=>{setName(event.target.value);setError('')}} placeholder={t.nameExample} maxLength={60} required enterKeyHint="next"/></span></label>
      <div className="field"><span className="cap" id="template-mode">{t.splitType}</span><div className="pills" role="radiogroup" aria-labelledby="template-mode"><button type="button" role="radio" aria-checked={mode==='fixed'} onClick={()=>changeMode('fixed')}>{t.fixedAmounts}</button><button type="button" role="radio" aria-checked={mode==='percentage'} onClick={()=>changeMode('percentage')}>{t.percentages}</button></div></div>
      {missing.length>0&&<p className="notice est" role="status"><TriangleAlert aria-hidden="true"/>{t.missing(missing)}</p>}
      <span className="share-bar tall" aria-hidden="true">{items.map(item=><i key={item.bucketId} style={{flex:weightOf(item),background:colors.get(item.bucketId)}}/>)}</span>
      {mode==='percentage'&&<RemainderPicker buckets={buckets.filter(bucket=>filled.has(bucket.id))} value={remainderBucketId} onChange={setRemainderId}/>}
      {buckets.length===0?<p className="sub-note">{t.bucketFirst}</p>:<div className="template-rows">{buckets.map((bucket,index)=>{
        const value=values[bucket.id]??'';
        return <label key={bucket.id} className={`template-row${filled.has(bucket.id)?'':' zero'}`}>
          <i className="dot" style={{background:bucket.color}} aria-hidden="true"/>
          <span className="grow">{bucket.name}</span>
          <span className="template-input mono">{mode==='fixed'&&<span aria-hidden="true">€</span>}<input inputMode="decimal" aria-label={mode==='fixed'?t.amountOf(bucket.name):t.percentageOf(bucket.name)} enterKeyHint={index===buckets.length-1?'done':'next'} placeholder={mode==='fixed'?shownDecimal('0,00'):'0'} value={shownDecimal(value)} onChange={event=>change(bucket.id,event.target.value)} onBlur={event=>{if(mode==='percentage')setValues(current=>({...current,[bucket.id]:normalizePercentageInput(event.target.value)}))}}/>{mode==='percentage'&&<span aria-hidden="true">%</span>}</span>
        </label>;
      })}</div>}
      <div className="template-total mono"><span>{mode==='percentage'?t.appliesToTotal:t.distributionTotal}</span><b className={complete?'ok':'pending'}>{t.total(mode==='percentage'?formatBasisPoints(percentageTotal):formatEuro(fixedTotal,hidden))}</b></div>
      {(error||save.isError)&&<p className="form-error" role="alert">{error||t.saveFailed}</p>}
    </form>
  </SettingsPanel>;
}
