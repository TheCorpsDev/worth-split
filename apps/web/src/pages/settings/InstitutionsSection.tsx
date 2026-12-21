import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Check,Landmark,Pencil,Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { bucketLogoUrl } from '../../lib/bucketLogo';
import { groupByInstitution,productTypeLabels } from '../../lib/institutions';
import { centsToInput,eurosToCents,formatEuro,sanitizeDecimalInput } from '../../lib/money';
import { useAmountPrivacy } from '../../lib/amountPrivacyContext';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { BucketSquare } from '../../components/BucketSquare';
import { Modal } from '../../components/Modal';
import type { Bucket,Dashboard,Institution } from '../../types';
import { SettingsPanel } from './SettingsPanel';

const dateFormatter=new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'short'});

/** Buckets grouped by where the money is kept, with a check against the balance read there. */
export function InstitutionsPage(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const institutions=useQuery({queryKey:['institutions'],queryFn:({signal})=>api<{institutions:Institution[]}>('/institutions',{signal})});
  const [checking,setChecking]=useState<Institution|null>(null);
  const loading=dashboard.isLoading||institutions.isLoading;
  const failed=dashboard.isError||institutions.isError;
  const {groups,unassigned}=groupByInstitution(institutions.data?.institutions??[],dashboard.data?.buckets??[]);

  return <SettingsPanel cap="Istituti" title="Istituti" lead="Dove sono conservati i soldi. Inserisci il saldo che leggi in banca per controllare che torni con i bucket." footer={mobile?undefined:<span className="foot-note">Il controllo è solo una verifica: non modifica i saldi e non crea movimenti.</span>}>
    {loading?<div className="skeleton hero"/>:failed?<p className="form-error" role="alert">Impossibile caricare gli istituti.</p>:groups.length===0?<div className="empty"><span className="empty-icon"><Landmark/></span><h3>Nessun istituto</h3><p>Indica la banca di un bucket per vedere i soldi raggruppati per istituto.</p><Link className="btn sm" to="/impostazioni/bucket">Vai ai bucket</Link></div>:<>
      <div className="manage-list">{groups.map(({institution,buckets})=><InstitutionCard key={institution.name} institution={institution} buckets={buckets} hidden={hidden} onCheck={()=>setChecking(institution)}/>)}</div>
      {unassigned.length>0&&<section className="institution-card" aria-label="Bucket senza istituto">
        <div className="institution-head"><span className="institution-mark"><Landmark aria-hidden="true"/></span><span className="grow"><strong className="manage-name">Senza istituto</strong><small>{unassigned.length} bucket da collocare</small></span></div>
        <ul className="institution-buckets">{unassigned.map(bucket=><li key={bucket.id}><Link to={`/impostazioni/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogoUrl(bucket)}/><span className="grow">{bucket.name}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
      </section>}
      {mobile&&<p className="sub-note">Il controllo è solo una verifica: non modifica i saldi e non crea movimenti. Contano tutti i bucket attivi, anche quelli esclusi dal totale.</p>}
    </>}
    {checking&&<CheckSheet institution={checking} onClose={()=>setChecking(null)}/>}
  </SettingsPanel>;
}

function InstitutionCard({institution,buckets,hidden,onCheck}:{institution:Institution;buckets:Bucket[];hidden:boolean;onCheck:()=>void}){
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
      {logoOwner?<BucketSquare type={logoOwner.type} color={logoOwner.color} size={40} logo={bucketLogoUrl(logoOwner)}/>:<span className="institution-mark"><Landmark aria-hidden="true"/></span>}
      <span className="grow"><strong className="manage-name">{institution.name}</strong><small>{buckets.length} bucket{products.length>0?` · ${products.join(', ')}`:''}</small></span>
      <span className="mono manage-amount">{formatEuro(institution.balanceCents,hidden)}</span>
    </div>
    <ul className="institution-buckets">{buckets.map(bucket=><li key={bucket.id}><Link to={`/bucket/${bucket.id}`}><BucketSquare type={bucket.type} color={bucket.color} size={28} logo={bucketLogoUrl(bucket)}/><span className="grow">{bucket.name}{bucket.accountReference&&<small>{bucket.accountReference}</small>}</span><span className="mono">{formatEuro(bucket.balanceCents,hidden)}</span></Link></li>)}</ul>
    {institution.actualBalanceCents===null||difference===null
      ?<button type="button" className="text-btn" onClick={onCheck}><Check aria-hidden="true"/>Verifica con il saldo in banca</button>
      :<div className="institution-check">
        <div className="row-between"><span><span className="cap">Saldo in banca</span><span className="mono institution-actual">{formatEuro(institution.actualBalanceCents,hidden)}</span></span>
          <span className={`status-chip mono${difference===0n?' on':' neg'}`} role="status">{difference===0n?'Torna':`${difference>0n?'+':'−'}${hidden?'••••':formatEuro(difference<0n?-difference:difference).slice(1)}`}</span></div>
        <small className="field-note">{difference===0n?'La somma dei bucket coincide con il saldo in banca.':difference>0n?'In banca hai più soldi di quelli registrati nei bucket.':'I bucket registrano più soldi di quelli in banca.'}{institution.checkedAt&&` Verificato il ${dateFormatter.format(new Date(institution.checkedAt))}.`}</small>
        <span className="institution-actions"><button type="button" className="text-btn" onClick={onCheck}><Pencil aria-hidden="true"/>Aggiorna</button><button type="button" className="text-btn" onClick={()=>remove.mutate()} disabled={remove.isPending}><Trash2 aria-hidden="true"/>Rimuovi</button></span>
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
