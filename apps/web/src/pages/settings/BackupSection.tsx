import { useRef,useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Check,ChevronRight,Download,FileSpreadsheet,FileText,LockKeyhole,RotateCcw,Trash2,TriangleAlert,Upload,UserRound } from 'lucide-react';
import { Link,useNavigate } from 'react-router-dom';
import { ApiError,api } from '../../lib/api';
import { decryptBackup,encryptBackup,isEncryptedBackup } from '../../lib/backupCrypto';
import { downloadMovementsCsv,exportErrorMessage } from '../../lib/downloadCsv';
import { refreshFinancialData } from '../../lib/queryInvalidation';
import { useMobileLayout } from '../../lib/useMobileLayout';
import type { DistributionTemplate } from '../../lib/templates';
import { dateFormat,numberFormat } from '../../lib/language';
import { formatEuro } from '../../lib/money';
import type { SettingsNotice } from '../../i18n/settings';
import { Modal } from '../../components/Modal';
import { TextInputModal } from '../../components/TextInputModal';
import type { Dashboard,ManagedPlannedExpense } from '../../types';
import { SETTINGS_PATH,SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';
import { common } from '../../i18n/common';
import { backup as t } from '../../i18n/backup';

type Summary={buckets:number;archivedBuckets:number;operations:number;templates:number;plannedExpenses:number;plannedExpenseOccurrences:number;plannedExpensePayments:number};
type ImportFile={name:string;size:number;encrypted:boolean};
type BackupExport={id:string;createdAt:string;protected:boolean;sizeBytes:number;bucketCount:number;operationCount:number;plannedExpenseCount:number;templateCount:number};
type ResetMode='partial'|'total';

/** Counts of what the account holds now, shared by the backup and reset pages. */
function useCurrentCounts(){
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const templates=useQuery({queryKey:['templates'],queryFn:({signal})=>api<{templates:DistributionTemplate[]}>('/templates',{signal})});
  const plans=useQuery({queryKey:['planned-expenses','manage'],queryFn:({signal})=>api<{expenses:ManagedPlannedExpense[]}>('/planned-expenses/manage',{signal})});
  return {
    buckets:dashboard.data?.buckets.length,
    templates:templates.data?.templates.length,
    planned:plans.data?.expenses.filter(expense=>!expense.archivedAt).length,
  };
}
const whole=numberFormat({});
const oneDecimal=numberFormat({maximumFractionDigits:1});
const show=(value:number|undefined)=>value===undefined?'…':whole.format(value);
const fileSize=(bytes:number)=>bytes<1024?`${bytes} B`:bytes<1024*1024?`${Math.round(bytes/1024)} KB`:`${oneDecimal.format(bytes/1024/1024)} MB`;
const today=()=>new Date().toISOString().slice(0,10);
// The server runs one export, import or reset per account at a time.
const busy=(error:unknown)=>error instanceof ApiError&&error.code==='BACKUP_IN_PROGRESS';
const tooLarge=(error:unknown)=>error instanceof ApiError&&error.status===413;
const exportDate=dateFormat({day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const backupName=(day:string)=>`worth-split-${day}.wsbackup`;
const exportFileName=(entry:BackupExport)=>backupName(entry.createdAt.slice(0,10));

const noticeState=(notice:SettingsNotice)=>({notice});

function refreshAll(qc:ReturnType<typeof useQueryClient>){
  refreshFinancialData(qc);
  void qc.invalidateQueries({queryKey:['templates']});
  void qc.invalidateQueries({queryKey:['planned-expenses']});
}

export function BackupPage(){
  const qc=useQueryClient();
  const navigate=useNavigate();
  const input=useRef<HTMLInputElement>(null);
  const counts=useCurrentCounts();
  const history=useQuery({queryKey:['backup-exports'],queryFn:({signal})=>api<{exports:BackupExport[]}>('/backup/exports',{signal})});
  const lastExport=history.data?.exports[0];
  const [sheet,setSheet]=useState<'export'|'export-password'|'import-password'|'import-confirm'|null>(null);
  const [message,setMessage]=useState<{text:string;error?:boolean}|null>(null);
  const [file,setFile]=useState<ImportFile|null>(null);
  const [pending,setPending]=useState<unknown>();
  const [summary,setSummary]=useState<Summary|null>(null);
  const [importing,setImporting]=useState(false);

  async function exportData(password?:string){
    try{
      const data=await api<unknown>(`/backup/export?protected=${password?'true':'false'}`);
      void qc.invalidateQueries({queryKey:['backup-exports']});
      const output=password?await encryptBackup(data,password):data;
      const url=URL.createObjectURL(new Blob([JSON.stringify(output)],{type:'application/json'}));
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.download=backupName(today());
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage({text:password?t.exportedEncrypted:t.exportedPlain});
      setSheet(null);
    }catch(error){setMessage({text:busy(error)?t.busy:(error as Error).message||t.exportFailed,error:true});setSheet(null)}
  }
  async function exportMovements(){
    setMessage(null);
    try{await downloadMovementsCsv();setMessage({text:t.csvDone})}
    catch(error){setMessage({text:exportErrorMessage(error),error:true})}
  }
  async function validate(data:unknown){
    const result=await api<{summary:Summary}>('/backup/validate',{method:'POST',body:JSON.stringify(data)});
    setPending(data);
    setSummary(result.summary);
    setSheet(null);
  }
  async function readFile(selected:File){
    setMessage(null);
    try{
      const data:unknown=JSON.parse(await selected.text());
      const encrypted=isEncryptedBackup(data);
      setFile({name:selected.name,size:selected.size,encrypted});
      if(encrypted){setPending(data);setSheet('import-password')}
      else await validate(data);
    }catch(error){setFile(null);setMessage({text:tooLarge(error)?t.tooLarge:t.invalidFile,error:true})}
  }
  async function unlock(password:string){
    try{await validate(await decryptBackup(pending,password))}
    catch(error){setFile(null);setPending(undefined);setSheet(null);setMessage({text:tooLarge(error)?t.tooLarge:t.invalidPassword,error:true})}
  }
  function cancelImport(){setFile(null);setPending(undefined);setSummary(null);setSheet(null)}
  async function confirmImport(){
    setImporting(true);
    try{
      await api('/backup/import',{method:'POST',body:JSON.stringify(pending)});
      refreshAll(qc);
      // Con i dati arrivano anche le preferenze del backup, lingua compresa.
      void qc.invalidateQueries({queryKey:['settings']});
      navigate(SETTINGS_PATH,{replace:true,state:noticeState('imported')});
    }catch(error){
      setSheet(null);
      setMessage({text:busy(error)?t.busy:tooLarge(error)?t.tooLarge:t.importFailed,error:true});
    }finally{setImporting(false)}
  }

  const fileInput=<input ref={input} hidden type="file" accept=".wsbackup,.json,application/json" onChange={event=>{const selected=event.target.files?.[0];event.target.value='';if(selected)void readFile(selected)}}/>;
  const status=message&&<p className={message.error?'form-error':'status-message'} role={message.error?'alert':'status'}>{message.text}</p>;

  if(file&&summary)return <SettingsPanel section={t.backup} title={t.importBackup} back="/impostazioni/backup" onBack={cancelImport} closeIcon footer={<button type="button" className="btn danger" onClick={()=>setSheet('import-confirm')}><Upload aria-hidden="true"/>{t.replaceData}</button>}>
    {fileInput}
    <div className="file-card"><span className="file-icon"><FileText aria-hidden="true"/></span><span className="grow"><strong>{file.name}</strong><small className="mono"><Facts items={[fileSize(file.size),file.encrypted&&t.encrypted]}/></small></span><button type="button" className="chip" onClick={()=>input.current?.click()}>{t.change}</button></div>
    <span className="cap sub-section">{t.fileCheck}</span>
    <ul className="check-card">
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{t.validFormat}</span></li>
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{t.bucketRow(summary.archivedBuckets>0)}</span><span className="mono">{summary.buckets-summary.archivedBuckets}{summary.archivedBuckets?` + ${summary.archivedBuckets}`:''}</span></li>
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{t.operations}</span><span className="mono">{whole.format(summary.operations)}</span></li>
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{common.plannedExpenses}</span><span className="mono">{summary.plannedExpenses}</span></li>
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{t.expensePayments}</span><span className="mono">{summary.plannedExpensePayments}</span></li>
      <li><span className="rule-dot ok" aria-hidden="true"><Check/></span><span className="grow">{t.templates}</span><span className="mono">{summary.templates}</span></li>
    </ul>
    <div className="compare">
      <div><span className="cap">{t.currentData}</span><b className="mono">{t.bucketCount(show(counts.buckets))}</b><small><Facts items={[t.expenseCount(show(counts.planned)),t.templateCount(show(counts.templates))]}/></small></div>
      <ChevronRight aria-hidden="true"/>
      <div className="next"><span className="cap">{t.fromBackup}</span><b className="mono">{t.bucketCount(show(summary.buckets))}</b><small><Facts items={[t.expenseCount(show(summary.plannedExpenses)),t.templateCount(show(summary.templates))]}/></small></div>
    </div>
    <p className="notice neg"><TriangleAlert aria-hidden="true"/>{t.replaceWarning}</p>
    {status}
    {sheet==='import-confirm'&&<Modal title={t.importTitle} onClose={()=>!importing&&setSheet(null)}><div className="confirm-sheet">
      <span className="confirm-icon danger"><Upload aria-hidden="true"/></span>
      <p>{t.importHint}</p>
      <small>{t.contains(summary.buckets,summary.templates,summary.plannedExpenses,summary.operations)}</small>
      <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setSheet(null)} disabled={importing}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>void confirmImport()} disabled={importing}>{importing?t.importing:t.import}</button></div>
    </div></Modal>}
    <button type="button" className="text-btn center" onClick={cancelImport}>{t.cancelImport}</button>
  </SettingsPanel>;

  return <SettingsPanel title={t.title}>
    {fileInput}
    <section className="hero-tile stat-hero four">
      <div className="wide row-between"><span className="cap">{t.lastBackup}</span><span className="mono hero-meta">{history.isLoading?'…':lastExport?exportDate.format(new Date(lastExport.createdAt)):t.never}</span></div>
      <div><b className="mono">{show(counts.buckets)}</b><small>{t.bucketsWord}</small></div>
      <div><b className="mono">{show(counts.planned)}</b><small>{t.expensesWord}</small></div>
      <div><b className="mono">{show(counts.templates)}</b><small>{t.templatesWord}</small></div>
    </section>
    {status}
    <div className="action-grid">
      <button type="button" className="big-action" onClick={()=>setSheet('export')}><span className="big-action-icon lime"><Download aria-hidden="true"/></span><span className="grow"><strong>{t.exportBackup}</strong><small>{t.exportHint}</small></span><ChevronRight aria-hidden="true"/></button>
      <button type="button" className="big-action" onClick={()=>input.current?.click()}><span className="big-action-icon"><Upload aria-hidden="true"/></span><span className="grow"><strong>{t.importBackup}</strong><small>{t.restoreHint}</small></span><ChevronRight aria-hidden="true"/></button>
      <button type="button" className="big-action wide" onClick={()=>void exportMovements()}><span className="big-action-icon"><FileSpreadsheet aria-hidden="true"/></span><span className="grow"><strong>{t.exportCsv}</strong><small>{t.csvHint}</small></span><ChevronRight aria-hidden="true"/></button>
    </div>
    <span className="cap sub-section">{t.recentExports}</span>
    {history.isError?<p className="sub-note">{t.historyFailed}</p>:history.data&&history.data.exports.length===0?<p className="sub-note">{t.noExports}</p>:<ul className="export-list">{(history.data?.exports??[]).slice(0,5).map(entry=><li key={entry.id}>
      {entry.protected?<LockKeyhole aria-label={t.passwordProtected}/>:<FileText aria-hidden="true"/>}
      <span className="grow"><strong>{exportFileName(entry)}</strong><small><Facts items={[exportDate.format(new Date(entry.createdAt)),t.bucketCount(show(entry.bucketCount)),t.operationCount(show(entry.operationCount))]}/></small></span>
      <span className="mono mu">{fileSize(entry.sizeBytes)}</span>
    </li>)}</ul>}
    {sheet==='export'&&<Modal title={t.exportBackup} onClose={()=>setSheet(null)}><div className="sheet-list">
      <div className="file-card flat"><span className="file-icon"><FileText aria-hidden="true"/></span><span className="grow"><strong>{backupName(today())}</strong><small className="mono">{t.fileContents}</small></span></div>
      <p className="note">{t.noPasswordInside}</p>
      <button type="button" className="sheet-option" onClick={()=>setSheet('export-password')}><LockKeyhole aria-hidden="true"/><span>{t.protect}<small>{t.protectHint}</small></span></button>
      <button type="button" className="sheet-option" onClick={()=>void exportData()}><Download aria-hidden="true"/><span>{t.plain}<small>{t.plainHint}</small></span></button>
    </div></Modal>}
    {sheet==='export-password'&&<TextInputModal title={t.protectTitle} label={t.encryptionPassword} type="password" minLength={12} submitLabel={t.exportProtected} onSubmit={exportData} onClose={()=>setSheet(null)}/>}
    {sheet==='import-password'&&<TextInputModal title={t.openTitle} label={t.backupPassword} type="password" submitLabel={common.continue} onSubmit={unlock} onClose={cancelImport}/>}
  </SettingsPanel>;
}

export function ResetPage(){
  const qc=useQueryClient();
  const navigate=useNavigate();
  const mobile=useMobileLayout();
  const counts=useCurrentCounts();
  const [mode,setMode]=useState<ResetMode>('partial');
  const [word,setWord]=useState('');
  const [confirming,setConfirming]=useState(false);
  const reset=useMutation({
    mutationFn:()=>api('/backup/reset',{method:'POST',body:JSON.stringify({mode,confirmation:mode==='partial'?'RESET_PARTIAL':'RESET_TOTAL'})}),
    onSuccess:()=>{
      refreshAll(qc);
      navigate(SETTINGS_PATH,{replace:true,state:noticeState(mode)});
    },
  });
  const ready=word.trim().toUpperCase()===t.resetWord;
  const removed=mode==='partial'
    ?[{label:t.allOperations,value:t.fullHistory},{label:t.plannedPayments,value:t.all},{label:t.valuesAndSecurities,value:t.all},{label:t.bucketBalances,value:t.setTo(formatEuro('0'))}]
    :[{label:t.bucketsAndBalances,value:show(counts.buckets)},{label:common.operations,value:t.fullHistory},{label:common.plannedExpenses,value:show(counts.planned)},{label:t.valuesAndSecurities,value:t.all},{label:t.templates,value:show(counts.templates)}];
  const kept=mode==='partial'?t.keptPartial:t.keptTotal;

  return <SettingsPanel title={t.resetTitle} lead={t.resetLead} footer={<button type="button" className="btn danger" disabled={!ready} onClick={()=>{reset.reset();setConfirming(true)}}>{mode==='partial'?t.resetTitle:t.deleteAll}</button>}>
    <div className="reset-modes" role="radiogroup" aria-label={t.resetType}>
      <button type="button" role="radio" aria-checked={mode==='partial'} className="reset-mode" onClick={()=>setMode('partial')}><RotateCcw aria-hidden="true"/><strong>{t.partial}</strong><small>{t.partialHint}</small></button>
      <button type="button" role="radio" aria-checked={mode==='total'} className="reset-mode" onClick={()=>setMode('total')}><Trash2 aria-hidden="true"/><strong>{t.total}</strong><small>{t.totalHint}</small></button>
    </div>
    <span className="cap sub-section">{t.willBeDeleted}</span>
    <ul className="check-card">{removed.map(item=><li key={item.label}><span className="rule-dot bad" aria-hidden="true"><Trash2/></span><span className="grow">{item.label}</span><span className="mono">{item.value}</span></li>)}</ul>
    <p className="sub-note with-icon"><UserRound aria-hidden="true"/>{kept}</p>
    <Link className="export-first" to="/impostazioni/backup"><Download aria-hidden="true"/><span className="grow">{t.exportFirst}</span><ChevronRight aria-hidden="true"/></Link>
    <label className="field"><span className="cap">{t.typeToConfirm(t.resetWord)}</span><span className="input on-surface"><input value={word} onChange={event=>setWord(event.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={t.resetWord}/></span></label>
    {!mobile&&<p className="sub-note">{t.buttonHint}</p>}
    {confirming&&<Modal title={mode==='partial'?t.confirmPartial:t.confirmTotal} onClose={()=>!reset.isPending&&setConfirming(false)}><div className="confirm-sheet">
      <span className="confirm-icon danger"><TriangleAlert aria-hidden="true"/></span>
      <p>{mode==='partial'?t.partialWarning:t.totalWarning}</p>
      <small>{t.irreversible}</small>
      {reset.isError&&<p className="form-error" role="alert">{t.resetFailed}</p>}
      <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setConfirming(false)} disabled={reset.isPending}>{common.cancel}</button><button type="button" className="btn danger" onClick={()=>reset.mutate()} disabled={reset.isPending}>{reset.isPending?t.resetting:t.resetForever}</button></div>
    </div></Modal>}
  </SettingsPanel>;
}
