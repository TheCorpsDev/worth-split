import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ChevronRight,MoreHorizontal,PencilLine,RefreshCw,Settings2,Trash2 } from 'lucide-react';
import { Link,Navigate,useParams,useSearchParams } from 'react-router-dom';
import { FlowHeader } from '../components/FlowHeader';
import { MarketChart,ValueTotal } from '../components/MarketValue';
import { Modal } from '../components/Modal';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { api } from '../lib/api';
import { formatGain,formatValueDay,gainTenths,gainTone,valueEntryPath } from '../lib/marketValue';
import { formatEuro } from '../lib/money';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { todayIso } from '../lib/updateReminder';
import { useGoBack } from '../lib/useGoBack';
import { HoldingsIntro,HoldingsOverview } from './Holdings';
import type { Bucket,Dashboard,Holding,Valuation } from '../types';

const FIRST_ROWS=12;

export function MarketValue(){
  const {id}=useParams();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const holdings=useQuery({queryKey:['holdings',id],queryFn:({signal})=>api<{holdings:Holding[]}>(`/buckets/${id}/holdings`,{signal})});
  if(dashboard.isLoading||holdings.isLoading)return <div className="flow"><div className="skeleton hero"/></div>;
  const bucket=dashboard.data?.buckets.find(item=>item.id===id);
  if(!bucket)return <Navigate to="/" replace/>;
  return <MarketValueView key={bucket.id} bucket={bucket} holdings={holdings.data?.holdings??[]} holdingsError={holdings.isError}/>;
}

function MarketValueView({bucket,holdings,holdingsError}:{bucket:Bucket;holdings:Holding[];holdingsError:boolean}){
  const qc=useQueryClient();
  const back=`/bucket/${bucket.id}`;
  const goBack=useGoBack(back);
  const {hidden}=useAmountPrivacy();
  const [params]=useSearchParams();
  // Nothing is stored until a first value or security is saved: until then the choice lives in the address.
  const tracking=bucket.valueTracking??(params.get('modo')==='automatic'?'automatic':null);
  const automatic=tracking==='automatic';
  const [all,setAll]=useState(false);
  const [sheet,setSheet]=useState<'actions'|'stop'|null>(null);
  const [removing,setRemoving]=useState<Valuation|null>(null);
  const history=useQuery({queryKey:['valuations',bucket.id],queryFn:({signal})=>api<{valuations:Valuation[]}>(`/buckets/${bucket.id}/valuations`,{signal})});
  const valuations=history.data?.valuations??[];
  const today=todayIso();
  const remove=useMutation({
    mutationFn:(day:string)=>api(`/buckets/${bucket.id}/valuations/${day}`,{method:'DELETE'}),
    onSuccess:()=>{refreshFinancialData(qc);setRemoving(null)},
  });
  const stop=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/valuations`,{method:'DELETE'}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  const header=<FlowHeader to={back} title={<span className="cap">{bucket.name}</span>} trailing={bucket.valueTracking?<button type="button" className="ib" onClick={()=>setSheet('actions')} aria-label="Altre azioni"><MoreHorizontal aria-hidden="true"/></button>:undefined}/>;

  return <>{!tracking?<div className="flow market-page">
    {header}
    <h1 className="flow-title">Come vuoi seguire il valore?</h1>
    <div className="sheet-list tracking-choice">
      <Link className="sheet-option" to="?modo=automatic" replace><RefreshCw aria-hidden="true"/><span>Automatico<small>Aggiungi ETF e azioni, i prezzi arrivano dalla borsa</small></span><ChevronRight className="mu" aria-hidden="true"/></Link>
      <Link className="sheet-option" to={valueEntryPath(bucket.id)}><PencilLine aria-hidden="true"/><span>A mano<small>Scrivi tu quanto vale, quando vuoi</small></span><ChevronRight className="mu" aria-hidden="true"/></Link>
    </div>
  </div>:automatic?<div className="flow market-page">
    {header}
    {holdingsError?<p className="form-error" role="alert">Impossibile caricare i titoli. Riprova.</p>:holdings.length?<HoldingsOverview bucket={bucket} holdings={holdings} valuations={valuations} hidden={hidden}/>:<HoldingsIntro bucketId={bucket.id}/>}
  </div>:<div className="flow market-page">
    {header}
    {bucket.marketValue?<>
      <ValueTotal bucket={bucket} hidden={hidden}/>
      {history.isError&&<p className="form-error" role="alert">Impossibile caricare i valori inseriti.</p>}
      {valuations.length>1&&<section className="market-history"><MarketChart valuations={valuations}/></section>}
      {valuations.length>0&&<section className="holdings" aria-label="Valori">
        <div className="section-row"><h2 className="cap">Valori <b className="mono">{valuations.length}</b></h2></div>
        <ul>{(all?valuations:valuations.slice(0,FIRST_ROWS)).map(row=>{
          const day=formatValueDay(row.valuedOn,today);
          const gainCents=BigInt(row.valueCents)-BigInt(row.balanceCents);
          const gain=gainTenths(BigInt(row.valueCents),BigInt(row.balanceCents));
          return <li key={row.valuedOn} className="holding-row value-row"><span className="holding-main"><strong className="market-day">{day}</strong><small className="mono">{formatEuro(row.valueCents,hidden)}</small></span><span className={`mono holding-gain ${gainTone(gainCents)}`}>{gain!==null&&<strong>{formatGain(gain)}</strong>}<small>{formatEuro(gainCents,hidden,{sign:true})}</small></span><button type="button" className="market-remove" onClick={()=>{remove.reset();setRemoving(row)}} aria-label={`Cancella il valore: ${day}`}><Trash2 aria-hidden="true"/></button></li>;
        })}</ul>
        {!all&&valuations.length>FIRST_ROWS&&<button type="button" className="text-btn" onClick={()=>setAll(true)}>Mostra tutti</button>}
      </section>}
    </>:<div className="empty holdings-intro"><h2>Quanto vale oggi?</h2><p>Scrivi il valore quando vuoi: qui vedi quanto guadagni o perdi rispetto al versato.</p></div>}
    <div className="flow-spacer"/>
    <div className="flow-foot"><Link className="btn" to={valueEntryPath(bucket.id)}>{bucket.marketValue?'Aggiorna valore':'Inserisci valore'}</Link></div>
  </div>}
    {sheet==='actions'&&<Modal title="Valore di mercato" onClose={()=>setSheet(null)}><div className="sheet-list">
      <Link className="sheet-option" to={`/impostazioni/bucket/${bucket.id}`}><Settings2 aria-hidden="true"/><span>Cambia modo<small>Adesso è {automatic?'automatico':'a mano'}</small></span></Link>
      <button type="button" className="sheet-option danger" onClick={()=>{stop.reset();setSheet('stop')}}><Trash2 aria-hidden="true"/><span>Smetti di seguire il valore</span></button>
    </div></Modal>}
    {sheet==='stop'&&<Modal title="Smettere di seguire il valore?" onClose={()=>setSheet(null)}><div className="stack">
      <p className="market-note">Titoli, movimenti dei titoli e valori inseriti per {bucket.name} si cancellano e non si possono recuperare. Il saldo non cambia.</p>
      {stop.isError&&<p className="form-error" role="alert">Operazione non riuscita. Riprova.</p>}
      <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setSheet(null)} disabled={stop.isPending}>Annulla</button><button type="button" className="btn danger" onClick={()=>stop.mutate()} disabled={stop.isPending}>{stop.isPending?'Cancellazione…':'Cancella tutto'}</button></div>
    </div></Modal>}
    {removing&&<Modal title="Cancellare questo valore?" onClose={()=>setRemoving(null)}><div className="stack">
      <p className="market-note">{formatEuro(removing.valueCents,hidden)}, inserito {removing.valuedOn===today?'oggi':`il ${formatValueDay(removing.valuedOn,today)}`}. Il saldo non cambia.</p>
      {remove.isError&&<p className="form-error" role="alert">Operazione non riuscita. Riprova.</p>}
      <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setRemoving(null)} disabled={remove.isPending}>Annulla</button><button type="button" className="btn danger" onClick={()=>remove.mutate(removing.valuedOn)} disabled={remove.isPending}>{remove.isPending?'Cancellazione…':'Cancella'}</button></div>
    </div></Modal>}
  </>;
}
