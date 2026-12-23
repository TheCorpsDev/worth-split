import { useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ChevronRight,Info,MoreHorizontal,PencilLine,RefreshCw,Settings2,Trash2 } from 'lucide-react';
import { Link,Navigate,useParams,useSearchParams } from 'react-router-dom';
import { AmountEntry } from '../components/AmountEntry';
import { FlowHeader } from '../components/FlowHeader';
import { Keypad } from '../components/Keypad';
import { MarketChart,MarketSummary } from '../components/MarketValue';
import { Modal } from '../components/Modal';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { api } from '../lib/api';
import { formatGain,formatValueDay,gainTenths,gainTone } from '../lib/marketValue';
import { formatEuro,safeCents } from '../lib/money';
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
  const picked=params.get('modo');
  const tracking=bucket.valueTracking??(picked==='manual'||picked==='automatic'?picked:null);
  const automatic=tracking==='automatic';
  const [amount,setAmount]=useState('');
  const [error,setError]=useState('');
  const [all,setAll]=useState(false);
  const [sheet,setSheet]=useState<'info'|'actions'|'stop'|null>(null);
  const [removing,setRemoving]=useState<Valuation|null>(null);
  const history=useQuery({queryKey:['valuations',bucket.id],queryFn:({signal})=>api<{valuations:Valuation[]}>(`/buckets/${bucket.id}/valuations`,{signal})});
  const valuations=history.data?.valuations??[];
  const paid=BigInt(bucket.balanceCents);
  const cents=safeCents(amount);
  const tenths=amount===''?null:gainTenths(cents,paid);
  const today=todayIso();
  const save=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/valuation`,{method:'PUT',body:JSON.stringify({valueCents:cents.toString()})}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
    onError:()=>setError('Valore non salvato. Riprova.'),
  });
  const remove=useMutation({
    mutationFn:(day:string)=>api(`/buckets/${bucket.id}/valuations/${day}`,{method:'DELETE'}),
    onSuccess:()=>{refreshFinancialData(qc);setRemoving(null)},
  });
  const stop=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/valuations`,{method:'DELETE'}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  function change(value:string){setAmount(value);setError('')}
  function submit(event:FormEvent){event.preventDefault();if(amount!==''&&!save.isPending)save.mutate()}

  const header=<FlowHeader to={back} title={<span className="cap">{bucket.name}</span>} trailing={bucket.valueTracking?<button type="button" className="ib" onClick={()=>setSheet('actions')} aria-label="Altre azioni"><MoreHorizontal aria-hidden="true"/></button>:undefined}/>;

  return <>{!tracking?<div className="flow market-page">
    {header}
    <h1 className="flow-title">Come vuoi seguire il valore?</h1>
    <div className="sheet-list tracking-choice">
      <Link className="sheet-option" to="?modo=automatic" replace><RefreshCw aria-hidden="true"/><span>Automatico<small>Aggiungi ETF e azioni, i prezzi arrivano dalla borsa</small></span><ChevronRight className="mu" aria-hidden="true"/></Link>
      <Link className="sheet-option" to="?modo=manual" replace><PencilLine aria-hidden="true"/><span>A mano<small>Scrivi tu quanto vale, quando vuoi</small></span><ChevronRight className="mu" aria-hidden="true"/></Link>
    </div>
  </div>:automatic?<div className="flow market-page">
    {header}
    {holdingsError?<p className="form-error" role="alert">Impossibile caricare i titoli. Riprova.</p>:holdings.length?<HoldingsOverview bucket={bucket} holdings={holdings} valuations={valuations} hidden={hidden}/>:<HoldingsIntro bucketId={bucket.id}/>}
  </div>:<form className="flow market-page" onSubmit={submit}>
    {header}
    <h1 className="cap market-question">Quanto vale adesso?</h1>
    <AmountEntry label="Valore di mercato" value={amount} onChange={change} autoFocus hint={<span className="market-paid">Versato {formatEuro(paid,hidden)}{tenths!==null&&<strong className={gainTone(cents-paid)}>{formatGain(tenths)}</strong>}<button type="button" className="market-info" onClick={()=>setSheet('info')} aria-label="Che cos’è il versato"><Info aria-hidden="true"/></button></span>}/>
    <Keypad value={amount} onChange={change}/>
    {history.isError&&<p className="form-error" role="alert">Impossibile caricare i valori inseriti.</p>}
    {valuations.length>0&&<section className="market-history" aria-label="Valori inseriti">
      <MarketSummary bucket={bucket} hidden={hidden}/>
      <MarketChart valuations={valuations}/>
      <h2 className="cap">Valori inseriti</h2>
      <ul>{(all?valuations:valuations.slice(0,FIRST_ROWS)).map(row=>{
        const day=formatValueDay(row.valuedOn,today);
        const gain=gainTenths(BigInt(row.valueCents),BigInt(row.balanceCents));
        return <li key={row.valuedOn}><span className="market-day">{day}</span>{gain!==null&&<span className={`mono market-gain ${gainTone(gain)}`}>{formatGain(gain)}</span>}<strong className="mono">{formatEuro(row.valueCents,hidden)}</strong><button type="button" className="market-remove" onClick={()=>{remove.reset();setRemoving(row)}} aria-label={`Cancella il valore: ${day}`}><Trash2 aria-hidden="true"/></button></li>;
      })}</ul>
      {!all&&valuations.length>FIRST_ROWS&&<button type="button" className="text-btn" onClick={()=>setAll(true)}>Mostra tutti</button>}
    </section>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot"><button className="btn" disabled={amount===''||save.isPending}>{save.isPending?'Salvataggio…':'Salva valore'}</button></div>
  </form>}
    {sheet==='info'&&<Modal title="Versato e valore" onClose={()=>setSheet(null)}><div className="stack">
      <p className="market-note"><strong>Versato</strong> è il saldo del bucket, cioè i soldi che ci hai messo. È quello che conta nel patrimonio.</p>
      <p className="market-note"><strong>Valore</strong> è quanto varrebbe oggi. Serve solo a vedere quanto guadagni o perdi: non cambia il saldo.</p>
      <p className="market-note">Se il saldo comprende già i guadagni, apri il bucket e correggilo con Imposta. Per un nuovo versamento usa invece Aggiungi.</p>
    </div></Modal>}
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
