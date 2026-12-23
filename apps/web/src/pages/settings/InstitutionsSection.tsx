import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ArrowRight,Check,Landmark,Pencil,Scale,Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api,newKey } from '../../lib/api';
import { refreshFinancialData } from '../../lib/queryInvalidation';
import { bucketLogo } from '../../lib/bucketLogo';
import { groupByInstitution,productTypeLabels } from '../../lib/institutions';
import { centsToInput,eurosToCents,formatEuro,sanitizeDecimalInput } from '../../lib/money';
import { WithdrawalConfirm } from '../../components/WithdrawalConfirm';
import { protectedWithdrawals } from '../../lib/withdrawal';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { BucketSquare } from '../../components/BucketSquare';
import { Modal } from '../../components/Modal';
import type { Bucket,Dashboard,Institution } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { Facts } from '../../components/Facts';

export const ALIGN_NOTE='Allineamento con la banca';
const dateFormatter=new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'short'});

/** Buckets grouped by where the money is kept, with a check against the balance read there. */
export function InstitutionsPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const institutions=useQuery({queryKey:['institutions'],queryFn:({signal})=>api<{institutions:Institution[]}>('/institutions',{signal})});
  const [checking,setChecking]=useState<Institution|null>(null);
  const [aligning,setAligning]=useState<{institution:Institution;buckets:Bucket[]}|null>(null);
  const loading=dashboard.isLoading||institutions.isLoading;
  const failed=dashboard.isError||institutions.isError;
  const {groups,unassigned}=groupByInstitution(institutions.data?.institutions??[],dashboard.data?.buckets??[]);

  return <SettingsPanel title="Istituti" lead="Dove sono conservati i soldi. Inserisci il saldo che leggi in banca per controllare che torni con i bucket." footer={mobile?undefined:<span className="foot-note">Il controllo è solo una verifica. I saldi cambiano solo se scegli Allinea e confermi.</span>}>
    {loading?<div className="skeleton hero"/>:failed?<p className="form-error" role="alert">Impossibile caricare gli istituti.</p>:groups.length===0?<div className="empty"><span className="empty-icon"><Landmark/></span><h3>Nessun istituto</h3><p>Indica la banca di un bucket per vedere i soldi raggruppati per istituto.</p><Link className="btn sm" to="/impostazioni/bucket">Vai ai bucket</Link></div>:<>
      <div className="manage-list">{groups.map(({institution,buckets})=><InstitutionCard key={institution.name} institution={institution} buckets={buckets} hidden={hidden} onCheck={()=>setChecking(institution)} onAlign={()=>setAligning({institution,buckets})}/>)}</div>
      {unassigned.length>0&&<section className="institution-card" aria-label="Bucket senza istituto">
        <div className="institution-head"><span className="institution-mark"><Landmark aria-hidden="true"/></span><span className="grow"><strong className="manage-name">Senza istituto</strong><small>{unassigned.length} bucket da collocare</small></span></div>
        <ul className="institution-buckets">{unassigned.map(bucket=><li key={bucket.id}><Link to={`/impostazioni/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogo(bucket)}/><span className="grow">{bucket.name}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
      </section>}
      {mobile&&<p className="sub-note">Il controllo è solo una verifica. I saldi cambiano solo se scegli Allinea e confermi. Contano tutti i bucket attivi, anche quelli esclusi dal totale.</p>}
    </>}
    {checking&&<CheckSheet institution={checking} onClose={()=>setChecking(null)}/>}
    {aligning&&<AlignSheet institution={aligning.institution} buckets={aligning.buckets} onClose={()=>setAligning(null)}/>}
  </SettingsPanel>;
}

function InstitutionCard({institution,buckets,hidden,onCheck,onAlign}:{institution:Institution;buckets:Bucket[];hidden:boolean;onCheck:()=>void;onAlign:()=>void}){
  const qc=useQueryClient();
  const remove=useMutation({
    mutationFn:()=>api('/institutions/check',{method:'PUT',body:JSON.stringify({institution:institution.name,actualBalanceCents:null})}),
    onSuccess:()=>void qc.invalidateQueries({queryKey:['institutions']}),
  });
  const logoOwner=buckets.find(bucket=>bucket.logoVersion);
  const products=[...new Set(buckets.map(bucket=>bucket.productType).filter(Boolean))].map(type=>productTypeLabels[type!]);
  const difference=institution.differenceCents===null?null:BigInt(institution.differenceCents);
  return <article className="institution-card">
    <div className="institution-head">
      {logoOwner?<BucketSquare type={logoOwner.type} color={logoOwner.color} size={40} logo={bucketLogo(logoOwner)}/>:<span className="institution-mark"><Landmark aria-hidden="true"/></span>}
      <span className="grow"><strong className="manage-name"><span>{institution.name}</span></strong><small><Facts items={[`${buckets.length} bucket`,products.join(', ')]}/></small></span>
      <span className="mono manage-amount">{formatEuro(institution.balanceCents,hidden)}</span>
    </div>
    <ul className="institution-buckets">{buckets.map(bucket=><li key={bucket.id}><Link to={`/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogo(bucket)}/><span className="grow">{bucket.name}{bucket.accountReference&&<small>{bucket.accountReference}</small>}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
    {institution.actualBalanceCents===null||difference===null
      ?<button type="button" className="text-btn" onClick={onCheck}><Check aria-hidden="true"/>Verifica con il saldo in banca</button>
      :<div className="institution-check">
        <div className="row-between"><span><span className="cap">Saldo in banca</span><span className="mono institution-actual">{formatEuro(institution.actualBalanceCents,hidden)}</span></span>
          <span className={`status-chip mono${difference===0n?' on':' neg'}`} role="status">{difference===0n?'Torna':`${difference>0n?'+':'−'}${hidden?'••••':formatEuro(difference<0n?-difference:difference).slice(1)}`}</span></div>
        <small className="field-note">{difference===0n?'La somma dei bucket coincide con il saldo in banca.':difference>0n?'In banca hai più soldi di quelli registrati nei bucket.':'I bucket registrano più soldi di quelli in banca.'}{institution.checkedAt&&` Verificato il ${dateFormatter.format(new Date(institution.checkedAt))}.`}</small>
        <span className="institution-actions">{difference!==0n&&<button type="button" className="small-action" onClick={onAlign}><Scale aria-hidden="true"/>Allinea</button>}<button type="button" className="text-btn" onClick={onCheck}><Pencil aria-hidden="true"/>Aggiorna</button><button type="button" className="text-btn" onClick={()=>remove.mutate()} disabled={remove.isPending}><Trash2 aria-hidden="true"/>Rimuovi</button></span>
        {remove.isError&&<p className="form-error" role="alert">Impossibile rimuovere la verifica.</p>}
      </div>}
  </article>;
}

function CheckSheet({institution,onClose}:{institution:Institution;onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const [value,setValue]=useState(institution.actualBalanceCents?centsToInput(institution.actualBalanceCents):'');
  const [error,setError]=useState('');
  const save=useMutation({
    mutationFn:(actualBalanceCents:string)=>api('/institutions/check',{method:'PUT',body:JSON.stringify({institution:institution.name,actualBalanceCents})}),
    onSuccess:()=>{void qc.invalidateQueries({queryKey:['institutions']});onClose()},
    onError:()=>setError('Impossibile salvare il saldo. Riprova.'),
  });
  function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    try{save.mutate(eurosToCents(value))}catch(cause){setError((cause as Error).message)}
  }
  return <Modal title={`Saldo in ${institution.name}`} onClose={onClose}><form className="stack" onSubmit={submit} noValidate>
    <label>Saldo letto in banca (€)<input inputMode="decimal" enterKeyHint="done" placeholder="0,00" autoComplete="off" value={value} onChange={event=>{setValue(sanitizeDecimalInput(event.currentTarget.value));setError('')}} aria-invalid={Boolean(error)} required data-auto-focus/></label>
    <small className="field-note">Nei bucket di questo istituto risultano {formatEuro(institution.balanceCents,hidden)}.</small>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="edit-actions"><button type="button" className="secondary" onClick={onClose}>Annulla</button><button className="primary" disabled={save.isPending||!value}>{save.isPending?'Salvataggio…':'Salva saldo'}</button></div>
  </form></Modal>;
}

/**
 * Turns the difference found by a check into an ordinary adjustment on one
 * bucket. The check itself stays read-only: nothing changes until this is confirmed.
 */
function AlignSheet({institution,buckets,onClose}:{institution:Institution;buckets:Bucket[];onClose:()=>void}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const key=useRef(newKey());
  const difference=BigInt(institution.differenceCents??'0');
  const amount=difference<0n?-difference:difference;
  const adding=difference>0n;
  // Balances cannot go below zero, so a bucket that holds less than what must be taken out is not offered.
  const eligible=(bucket:Bucket)=>adding||BigInt(bucket.balanceCents)>=amount;
  const [selectedId,setSelectedId]=useState(buckets.length===1&&eligible(buckets[0]!)?buckets[0]!.id:'');
  const [error,setError]=useState('');
  const [confirming,setConfirming]=useState(false);
  const selected=buckets.find(bucket=>bucket.id===selectedId);
  const next=selected?BigInt(selected.balanceCents)+difference:0n;
  const save=useMutation({
    mutationFn:()=>api(`/buckets/${selectedId}/adjust`,{method:'POST',body:JSON.stringify({mode:adding?'add':'subtract',amountCents:amount.toString(),note:ALIGN_NOTE,idempotencyKey:key.current})}),
    onSuccess:()=>{refreshFinancialData(qc);onClose()},
    onError:()=>setError('Impossibile registrare la rettifica. Riprova.'),
  });
  const withdrawals=protectedWithdrawals([{bucket:selected,cents:-difference}]);
  function record(){setError('');setConfirming(false);save.mutate()}
  function choose(id:string){key.current=newKey();setSelectedId(id);setError('')}
  if(confirming)return <WithdrawalConfirm withdrawals={withdrawals} onConfirm={record} onCancel={()=>setConfirming(false)}/>;
  return <Modal title={`Allinea ${institution.name}`} onClose={onClose}><div className="stack">
    <p className="align-lead">In banca hai <strong className="mono">{formatEuro(amount,hidden)}</strong> {adding?'in più':'in meno'} di quanto registrato. Scegli il bucket da rettificare.</p>
    <div className="sheet-list" role="group" aria-label="Bucket da rettificare">{buckets.map(bucket=><button key={bucket.id} type="button" className="sheet-option" aria-pressed={bucket.id===selectedId} disabled={!eligible(bucket)} onClick={()=>choose(bucket.id)}>
      <BucketSquare type={bucket.type} color={bucket.color} logo={bucketLogo(bucket)}/>
      <span>{bucket.name}<small><Facts items={[formatEuro(bucket.balanceCents,hidden),!eligible(bucket)&&'non basta']}/></small></span>
    </button>)}</div>
    {selected&&<div className="align-preview" role="status">
      <span className="cap">Dopo l’allineamento</span>
      <span className="align-change mono"><span>{formatEuro(selected.balanceCents,hidden)}</span><ArrowRight aria-hidden="true"/><strong>{formatEuro(next,hidden)}</strong></span>
      <small className="field-note">Viene registrata una rettifica di {adding?'+':'−'}{formatEuro(amount,hidden)} con la nota «{ALIGN_NOTE}»; la trovi nello storico.</small>
      {selected.marketValue&&<small className="field-note">La rettifica conta come versato. Se la differenza è un guadagno o una perdita, aggiorna invece il valore di mercato del bucket.</small>}
    </div>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="edit-actions"><button type="button" className="secondary" onClick={onClose}>Annulla</button><button type="button" className="primary" disabled={!selected||save.isPending} onClick={()=>withdrawals.length?setConfirming(true):record()}>{save.isPending?'Salvataggio…':'Registra rettifica'}</button></div>
  </div></Modal>;
}
