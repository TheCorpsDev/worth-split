import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Archive,CalendarClock,ChevronDown,CircleEllipsis,HandCoins,Pencil,Plus,Repeat2,Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatEuro } from '../../lib/money';
import { labels } from '../../i18n/labels';
import { archiveQuestion } from '../../i18n/archiveQuestion';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { Modal } from '../../components/Modal';
import type { ManagedPlannedExpense,PlannedExpenseCategory } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';
import { common } from '../../i18n/common';
import { planned as t } from '../../i18n/planned';

const NEW_PATH='/previsioni/nuova?da=impostazioni';
const editPath=(expense:ManagedPlannedExpense)=>`/previsioni/${expense.id}/modifica?da=impostazioni`;
const filters:(PlannedExpenseCategory|'all')[]=['all','subscription','installment','one_time','other'];
const categoryIcons={subscription:Repeat2,installment:HandCoins,other:CircleEllipsis} as const;
type Pending={kind:'archive'|'delete';expense:ManagedPlannedExpense};

/** A one-off expense has the same name as type and as frequency: say it once. */
const planFacts=(expense:ManagedPlannedExpense)=>[...new Set([t.shortCategory[expense.category],labels.frequency[expense.frequency]]),expense.bucketName];

export function PlannedPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const [filter,setFilter]=useState<PlannedExpenseCategory|'all'>('all');
  const [showArchived,setShowArchived]=useState(false);
  const [pending,setPending]=useState<Pending|null>(null);
  const plans=useQuery({queryKey:['planned-expenses','manage'],queryFn:({signal})=>api<{expenses:ManagedPlannedExpense[]}>('/planned-expenses/manage',{signal})});
  const expenses=plans.data?.expenses??[];
  const active=expenses.filter(expense=>!expense.archivedAt).sort(byAmountDescending);
  const archived=expenses.filter(expense=>Boolean(expense.archivedAt)).sort(byAmountDescending);
  const visible=filter==='all'?active:active.filter(expense=>expense.category===filter);
  const newLink=<Link className={mobile?'ib lime':'btn sm'} to={NEW_PATH} aria-label={mobile?common.newPlannedExpense:undefined}><Plus aria-hidden="true"/>{!mobile&&common.newExpense}</Link>;

  return <SettingsPanel title={common.plannedExpenses} action={mobile?newLink:undefined} footer={mobile?undefined:<><span className="foot-note mono"><Facts items={[t.active(active.length),t.archived(archived.length)]}/></span>{newLink}</>}>
    {mobile&&expenses.length>0&&<span className="cap sub-count">{t.active(active.length)}</span>}
    {plans.isLoading?<div className="skeleton card"/>:plans.isError?<p className="form-error">{t.manageFailed}</p>:expenses.length===0?<div className="empty"><span className="empty-icon"><CalendarClock/></span><h3>{t.none}</h3><p>{t.noneHint}</p><Link className="btn sm" to={NEW_PATH}>{t.createExpense}</Link></div>:<>
      <div className="chip-row" role="group" aria-label={t.filterBy}>{filters.map(item=><button key={item} type="button" className="chip" aria-pressed={filter===item} onClick={()=>setFilter(item)}>{t.filter[item]}</button>)}</div>
      <div className="manage-list">
        {visible.length===0&&<p className="sub-note">{t.noneInCategory}</p>}
        {visible.map(expense=><article className="manage-row" key={expense.id}>
          <CategorySquare expense={expense}/>
          <span className="grow"><strong className="manage-name"><span>{expense.name}</span></strong><small><Facts items={planFacts(expense)}/></small></span>
          <span className="manage-amount"><span className="mono">{formatEuro(expense.amountCents,hidden)}</span><span className={`tag${expense.amountMode==='estimated'?' est':''}`}>{expense.amountMode==='estimated'?common.estimated:common.fixed}</span></span>
          <Link className="act-btn" to={editPath(expense)} aria-label={t.edit(expense.name)} title={common.edit}><Pencil aria-hidden="true"/></Link>
          <button type="button" className="act-btn neg" onClick={()=>setPending({kind:'archive',expense})} aria-label={t.archive(expense.name)} title={t.archiveShort}><Archive aria-hidden="true"/></button>
        </article>)}
      </div>
      {archived.length>0&&<section className="archive-group">
        <button type="button" className="archive-toggle" onClick={()=>setShowArchived(value=>!value)} aria-expanded={showArchived}><span><Archive aria-hidden="true"/>{t.archivedGroup} <b>{archived.length}</b></span><ChevronDown aria-hidden="true"/></button>
        {showArchived&&<div className="manage-list">{archived.map(expense=><article className="manage-row muted" key={expense.id}>
          <CategorySquare expense={expense}/>
          <span className="grow"><strong className="manage-name"><span>{expense.name}</span></strong><small><Facts items={planFacts(expense)}/></small></span>
          <button type="button" className="act-btn neg" onClick={()=>setPending({kind:'delete',expense})} aria-label={t.deleteForever(expense.name)} title={t.deleteForeverShort}><Trash2 aria-hidden="true"/></button>
        </article>)}</div>}
      </section>}
    </>}
    {pending&&<PlannedConfirmSheet pending={pending} onClose={()=>setPending(null)}/>}
  </SettingsPanel>;
}

function CategorySquare({expense}:{expense:ManagedPlannedExpense}){
  const Icon=expense.category==='one_time'?undefined:categoryIcons[expense.category];
  return <span className="category-square" style={{background:expense.bucketColor??'var(--mu)'}} role="img" aria-label={t.shortCategory[expense.category]}>{Icon?<Icon aria-hidden="true"/>:<b aria-hidden="true">1</b>}</span>;
}

function PlannedConfirmSheet({pending,onClose}:{pending:Pending;onClose:()=>void}){
  const qc=useQueryClient();
  const {kind,expense}=pending;
  const mutation=useMutation({
    mutationFn:()=>api(kind==='archive'?`/planned-expenses/${expense.id}`:`/planned-expenses/${expense.id}/permanent`,{method:'DELETE'}),
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['dashboard']});void qc.invalidateQueries({queryKey:['planned-expenses']});onClose()},
  });
  const archive=kind==='archive';
  return <Modal title={archive?t.archiveTitle:t.deleteTitle} onClose={onClose}><div className="confirm-sheet">
    <span className="confirm-icon danger">{archive?<Archive aria-hidden="true"/>:<Trash2 aria-hidden="true"/>}</span>
    <p>{archive?archiveQuestion.archive(expense.name):archiveQuestion.delete(expense.name)}</p>
    <small>{archive?t.archiveHint:t.deleteHint}</small>
    {mutation.isError&&<p className="form-error" role="alert">{archive?t.archiveFailed:t.deleteFailed}</p>}
    <div className="confirm-actions"><button type="button" className="btn outline" onClick={onClose} disabled={mutation.isPending}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>mutation.mutate()} disabled={mutation.isPending}>{mutation.isPending?(archive?t.archiving:common.deleting):(archive?t.archiveShort:t.deleteForeverShort)}</button></div>
  </div></Modal>;
}

function byAmountDescending(left:ManagedPlannedExpense,right:ManagedPlannedExpense){
  const difference=BigInt(right.amountCents)-BigInt(left.amountCents);
  return difference>0n?1:difference<0n?-1:0;
}
