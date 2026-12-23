import { useRef,useState,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ChevronRight,History as HistoryIcon,Plus,Search,Trash2 } from 'lucide-react';
import { Link,Navigate,useParams } from 'react-router-dom';
import { FlowHeader } from '../components/FlowHeader';
import { HoldingLogo } from '../components/HoldingLogo';
import { MarketChart,ValueTotal } from '../components/MarketValue';
import { Modal } from '../components/Modal';
import { SplitShares,SplitTotal } from '../components/SplitEditor';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { api,ApiError } from '../lib/api';
import { formatPrice,formatPriceDay,formatPriceTime,formatQuantity,holdingError,holdingGain,investedSummary,isLate,latestPrice,parseQuantity,quantityToInput,sanitizeQuantityInput,shortInstrumentName,worthCents } from '../lib/holdings';
import { formatGain,gainTenths,gainTone,marketValuePath,marketView } from '../lib/marketValue';
import { centsToInput,formatEuro,safeCents,sanitizeDecimalInput } from '../lib/money';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { useGoBack } from '../lib/useGoBack';
import { useSplit } from '../lib/useSplit';
import type { Bucket,Dashboard,Holding,Instrument,Valuation } from '../types';

const useHoldings=(bucketId:string)=>useQuery({queryKey:['holdings',bucketId],queryFn:({signal})=>api<{holdings:Holding[]}>(`/buckets/${bucketId}/holdings`,{signal})});
const errorText=(error:unknown,searching=false)=>holdingError(error instanceof ApiError?error.code:undefined,searching);

/** The value of a bucket that follows the exchange: total, chart and one row per security. */
export function HoldingsOverview({bucket,holdings,valuations,hidden}:{bucket:Bucket;holdings:Holding[];valuations:Valuation[];hidden:boolean}){
  const view=marketView(bucket);
  const latest=latestPrice(holdings);
  const {toInvestCents,missingCents}=investedSummary(holdings,bucket.balanceCents);
  const path=marketValuePath(bucket.id);
  // The chart ends on the figure shown above, also when money moved after the last price.
  const history=valuations.map(row=>view&&row.valuedOn===view.valuedOn?{...row,valueCents:view.valueCents.toString(),balanceCents:bucket.balanceCents}:row);
  return <>
    <ValueTotal bucket={bucket} hidden={hidden}/>
    {missingCents>0n&&<p className="notice est">Nei titoli ci sono {formatEuro(missingCents,hidden)} in più del versato: il guadagno risulta troppo alto. Aggiungi il versamento al bucket.</p>}
    {valuations.length>1&&<section className="market-history"><MarketChart valuations={history}/></section>}
    <section className="holdings" aria-label="Titoli">
      <div className="section-row"><h2 className="cap">Titoli <b className="mono">{holdings.length}</b></h2><Link className="text-btn" to={`${path}/titoli/nuovo`}><Plus aria-hidden="true"/>Aggiungi</Link></div>
      <ul>{holdings.map(holding=>{
        const gain=holdingGain(holding);
        return <li key={holding.id}><Link className="holding-row" to={`${path}/titoli/${holding.id}`}>
          <HoldingLogo isin={holding.isin} name={holding.name}/>
          <span className="holding-main"><strong>{holding.name}</strong><small className="mono">{holding.valueCents===null?'Prezzo in arrivo':formatEuro(holding.valueCents,hidden)}{isLate(holding.pricedAt,latest)&&<span className="est">prezzo {formatPriceDay(holding.pricedAt!)}</span>}</small></span>
          {gain&&<span className={`mono holding-gain ${gainTone(gain.gainCents)}`}>{gain.tenths!==null&&<strong>{formatGain(gain.tenths)}</strong>}<small>{formatEuro(gain.gainCents,hidden,{sign:true})}</small></span>}
          <ChevronRight className="i16 mu" aria-hidden="true"/>
        </Link></li>;
      })}
        {toInvestCents>0n&&<li className="holding-row to-invest"><span className="holding-main"><strong>Da investire</strong><small>Versato e non ancora nei titoli</small></span><strong className="mono">{formatEuro(toInvestCents,hidden)}</strong></li>}
      </ul>
      <Link className="holding-row holdings-history" to={`${path}/movimenti`}><HistoryIcon className="i16 mu" aria-hidden="true"/><strong>Movimenti dei titoli</strong><ChevronRight className="i16 mu" aria-hidden="true"/></Link>
    </section>
    {latest&&<p className="holdings-time">Prezzi {formatPriceTime(latest)}, in ritardo di circa 15 minuti.</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot holdings-foot"><Link className="btn outline" to={`${path}/titoli/cashback`}>Cashback</Link><Link className="btn" to={`${path}/titoli/acquisto`}>Registra acquisto</Link></div>
  </>;
}

/** What the securities tab says before the first one is added. */
export function HoldingsIntro({bucketId}:{bucketId:string}){
  return <>
    <div className="empty holdings-intro"><h2>Il valore si aggiorna da solo</h2><p>Per ogni titolo scrivi una volta quanto ci hai messo e quanto vale adesso. Poi nei giorni di borsa i prezzi si aggiornano da soli.</p></div>
    <div className="flow-spacer"/>
    <div className="flow-foot"><Link className="btn" to={`${marketValuePath(bucketId)}/titoli/nuovo`}>Aggiungi titolo</Link></div>
  </>;
}

function useBucketHoldings(){
  const {id,holdingId}=useParams();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const holdings=useHoldings(id!);
  return {loading:dashboard.isLoading||holdings.isLoading,bucket:dashboard.data?.buckets.find(item=>item.id===id),holdings:holdings.data?.holdings,holdingId};
}
const Loading=()=><div className="flow"><div className="skeleton hero"/></div>;

export function HoldingEditor(){
  const {loading,bucket,holdings,holdingId}=useBucketHoldings();
  if(loading)return <Loading/>;
  if(!bucket||!holdings)return <Navigate to="/" replace/>;
  if(!holdingId)return <HoldingForm bucket={bucket}/>;
  const holding=holdings.find(item=>item.id===holdingId);
  if(!holding)return <Navigate to={marketValuePath(bucket.id)} replace/>;
  return <HoldingForm key={holding.id} bucket={bucket} holding={holding}/>;
}

function HoldingForm({bucket,holding}:{bucket:Bucket;holding?:Holding}){
  const qc=useQueryClient();
  const back=marketValuePath(bucket.id);
  const goBack=useGoBack(back);
  const [isin,setIsin]=useState('');
  const [found,setFound]=useState<Instrument|null>(null);
  const [name,setName]=useState(holding?.name??'');
  // A security still without a price can only be described by its shares.
  const [byValue,setByValue]=useState(!holding||holding.valueCents!==null);
  const [quantity,setQuantity]=useState(holding?quantityToInput(holding.quantity):'');
  const initialValue=holding?.valueCents?centsToInput(holding.valueCents):'';
  const [value,setValue]=useState(initialValue);
  const [cost,setCost]=useState(holding?centsToInput(holding.costCents):'');
  const [removing,setRemoving]=useState(false);
  const {hidden}=useAmountPrivacy();
  const lookup=useMutation({
    mutationFn:()=>api<Instrument>(`/instruments/${encodeURIComponent(isin)}`),
    onSuccess:instrument=>{setFound(instrument);setName(instrument.name?shortInstrumentName(instrument.name):'')},
  });
  const price=holding?.priceEur??found?.priceEur??null;
  const typedQuantity=quantity?parseQuantity(quantity):null;
  // An untouched value keeps the exact shares, instead of estimating them again from a rounded figure.
  const size=byValue
    ?holding&&value===initialValue?{quantity:holding.quantity}:safeCents(value)>0n?{valueCents:safeCents(value).toString()}:null
    :typedQuantity?{quantity:typedQuantity}:null;
  const worth=byValue?safeCents(value):typedQuantity&&price?worthCents(typedQuantity,price):0n;
  const paid=safeCents(cost);
  const gain=worth>0n&&cost!==''?{cents:worth-paid,tenths:gainTenths(worth,paid)}:null;
  const ready=Boolean((holding||found)&&name.trim()&&size&&cost!=='');
  const save=useMutation({
    mutationFn:()=>{
      const body=JSON.stringify({...(!holding&&{isin:found!.isin}),name:name.trim(),...size,costCents:safeCents(cost).toString()});
      return api(`/buckets/${bucket.id}/holdings${holding?`/${holding.id}`:''}`,{method:holding?'PATCH':'POST',body});
    },
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  const remove=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/holdings/${holding!.id}`,{method:'DELETE'}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  function submit(event:FormEvent){
    event.preventDefault();
    if(!holding&&!found){if(isin.length===12)lookup.mutate();return}
    if(ready&&!save.isPending)save.mutate();
  }
  const pricedAt=holding?.pricedAt??found?.pricedAt??null;
  const searching=!holding&&!found;
  return <><form className="flow holding-form" noValidate onSubmit={submit}>
    <FlowHeader to={back} title={<span className="cap">{bucket.name}</span>}/>
    <h1 className="flow-title">{holding?'Modifica titolo':'Aggiungi titolo'}</h1>
    {searching&&<label className="field"><span className="cap">ISIN</span><span className="input on-surface"><Search aria-hidden="true"/><input className="mono" value={isin} onChange={event=>{lookup.reset();setIsin(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12))}} placeholder="Es. IE00B4L5Y983" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"/></span><small className="field-note">Il codice di 12 caratteri nella pagina «Informazioni» del titolo, nell’app con cui investi.</small></label>}
    {!searching&&<>
      <div className="holding-found"><span className="holding-code"><HoldingLogo isin={holding?.isin??found!.isin} name={name}/><span className="mono">{holding?.isin??found!.isin}</span></span>{price&&<strong className="mono">{formatPrice(price)}</strong>}{found?.name&&<small>{found.name}</small>}{pricedAt&&<small>Prezzo {formatPriceTime(pricedAt)}</small>}{!holding&&<button type="button" className="text-btn" onClick={()=>{setFound(null);save.reset()}}>Cambia titolo</button>}</div>
      <label className="field"><span className="cap">Nome</span><span className="input on-surface"><input value={name} onChange={event=>setName(event.target.value)} maxLength={80} autoComplete="off" enterKeyHint="next"/></span></label>
      <label className="field"><span className="cap">Valore iniziale</span><span className="input on-surface"><span aria-hidden="true">€</span><input inputMode="decimal" value={cost} onChange={event=>setCost(sanitizeDecimalInput(event.target.value))} placeholder="Es. 1100" autoComplete="off" enterKeyHint="next"/></span><small className="field-note">Quanto ci hai messo finora{holding&&BigInt(holding.cashbackCents)>0n&&`, senza i ${formatEuro(holding.cashbackCents,hidden)} di cashback`}.</small></label>
      {byValue
        ?<label className="field"><span className="cap">Valore attuale</span><span className="input on-surface"><span aria-hidden="true">€</span><input inputMode="decimal" value={value} onChange={event=>setValue(sanitizeDecimalInput(event.target.value))} placeholder="Es. 1250,40" autoComplete="off" enterKeyHint="done"/></span><small className="field-note">Quanto vale adesso, guadagno compreso. Da qui in poi lo aggiorna l’app.</small></label>
        :<label className="field"><span className="cap">Numero di quote</span><span className="input on-surface"><input inputMode="decimal" value={quantity} onChange={event=>setQuantity(sanitizeQuantityInput(event.target.value))} placeholder="Es. 12,3456" autoComplete="off" enterKeyHint="done"/></span><small className="field-note">{worth>0n?`Valore attuale ${formatEuro(worth)}`:'Le trovi nella pagina del titolo.'}</small></label>}
      {gain&&<p className="holding-result"><span>{gain.cents<0n?'Perdita':'Guadagno'}</span><span className={`mono ${gainTone(gain.cents)}`}>{formatEuro(gain.cents,false,{sign:true})}{gain.tenths!==null&&<strong>{formatGain(gain.tenths)}</strong>}</span></p>}
      {price&&<button type="button" className="text-btn" onClick={()=>setByValue(current=>!current)}>{byValue?'Usa il numero di quote':'Usa il valore attuale'}</button>}
      {holding&&<Link className="text-btn" to={`${back}/movimenti?titolo=${holding.isin}`}><HistoryIcon aria-hidden="true"/>Movimenti del titolo</Link>}
      {holding&&<button type="button" className="text-btn danger-text" onClick={()=>{remove.reset();setRemoving(true)}}><Trash2 aria-hidden="true"/>Togli titolo</button>}
    </>}
    {(lookup.isError||save.isError)&&<p className="form-error" role="alert">{errorText(lookup.error??save.error,lookup.isError)}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">{searching
      ?<button className="btn" disabled={isin.length!==12||lookup.isPending}>{lookup.isPending?'Ricerca…':'Cerca titolo'}</button>
      :<button className="btn" disabled={!ready||save.isPending}>{save.isPending?'Salvataggio…':holding?'Salva modifiche':'Aggiungi titolo'}</button>}</div>
  </form>
    {removing&&holding&&<Modal title="Togliere questo titolo?" onClose={()=>setRemoving(false)}><div className="stack">
      <p className="market-note">{holding.name}, {formatQuantity(holding.quantity)} quote{holding.valueCents!==null&&` per ${formatEuro(holding.valueCents,hidden)}`}. Il saldo del bucket non cambia: se hai venduto e ritirato i soldi, registralo con Sottrai o Trasferisci.</p>
      {remove.isError&&<p className="form-error" role="alert">{errorText(remove.error)}</p>}
      <div className="confirm-actions"><button type="button" className="btn outline" onClick={()=>setRemoving(false)} disabled={remove.isPending}>Annulla</button><button type="button" className="btn danger" onClick={()=>remove.mutate()} disabled={remove.isPending}>{remove.isPending?'Rimozione…':'Togli'}</button></div>
    </div></Modal>}
  </>;
}

/** One savings plan run, or any purchase: euro per security, shares at the latest price. */
export function HoldingPurchase(){
  const {loading,bucket,holdings}=useBucketHoldings();
  if(loading)return <Loading/>;
  if(!bucket||!holdings?.length)return <Navigate to={bucket?marketValuePath(bucket.id):'/'} replace/>;
  return <PurchaseForm bucket={bucket} holdings={holdings}/>;
}

function PurchaseForm({bucket,holdings}:{bucket:Bucket;holdings:Holding[]}){
  const qc=useQueryClient();
  const back=marketValuePath(bucket.id);
  const goBack=useGoBack(back);
  const {hidden}=useAmountPrivacy();
  // What was on screen when the page opened: the server refuses the purchase if it changed since.
  const [rows]=useState(holdings);
  const {toInvestCents}=investedSummary(rows,bucket.balanceCents);
  // A security without a price cannot be bought yet: there is no way to count its shares.
  const [targets]=useState(()=>{
    // The colour follows the security, not its place in the list, which changes with the prices.
    const slots=rows.map(row=>row.isin).sort();
    const color=(isin:string)=>{const slot=slots.indexOf(isin)+1;return slot<=7?`var(--chart-${slot})`:'var(--chart-rest)'};
    return rows.filter(row=>row.priceEur).map(row=>({id:row.id,name:row.name,color:color(row.isin),logo:<HoldingLogo isin={row.isin} name={row.name} small/>}));
  });
  const waiting=rows.filter(row=>!row.priceEur).map(row=>row.name);
  const save=useMutation({
    mutationFn:(items:{holdingId:string;amountCents:string;costCents:string}[])=>api(`/buckets/${bucket.id}/holdings/purchases`,{method:'POST',body:JSON.stringify({items})}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  // Starts from the money still to invest, with nothing assigned: the last split is only offered.
  const [initial]=useState(()=>({total:toInvestCents>0n?centsToInput(toInvestCents.toString()):''}));
  const [repeated,setRepeated]=useState(false);
  const last=rows.filter(row=>row.priceEur&&row.lastPurchaseCents);
  const submitButton=useRef<HTMLButtonElement>(null);
  const split=useSplit({targets,initial,hidden,submitButton,onTouch:()=>save.reset(),onEdit:()=>setRepeated(false)});
  const {totalCents}=split;
  function repeatLast(){
    const lastTotal=last.reduce((sum,row)=>sum+BigInt(row.lastPurchaseCents!),0n);
    // Never below the split itself; what is left beyond it can be assigned.
    const total=toInvestCents>lastTotal?toInvestCents:lastTotal;
    split.load({mode:'fixed',remainderId:null,total:centsToInput(total.toString()),values:Object.fromEntries(last.map(row=>[row.id,centsToInput(row.lastPurchaseCents!)]))});
    setRepeated(true);
  }
  function submit(event:FormEvent){
    event.preventDefault();
    if(!split.complete||save.isPending)return;
    save.mutate(split.entries.map(entry=>({holdingId:entry.id,amountCents:entry.cents.toString(),costCents:rows.find(row=>row.id===entry.id)!.costCents})));
  }
  return <form className="flow holding-form" noValidate onSubmit={submit} onKeyDown={event=>{if(event.key==='Escape')split.setChoosing(false)}}>
    <FlowHeader to={back} title={<span className="cap">{bucket.name}</span>}/>
    <h1 className="flow-title">Registra acquisto</h1>
    <SplitTotal split={split} label="Totale investito" inputLabel="Totale investito"/>
    {last.length>0&&<div className="chip-row"><button type="button" className="chip lime" aria-pressed={repeated} onClick={repeatLast}>Come l’ultima volta</button></div>}
    <div className="purchase-split"><SplitShares split={split} choosePrompt="Scegli il titolo"/></div>
    {waiting.length>0&&<p className="market-note mu">Prezzo in arrivo per {waiting.join(', ')}.</p>}
    {totalCents>toInvestCents&&<p className="notice est">Superi di {formatEuro(totalCents-toInvestCents,hidden)} i soldi versati e non ancora investiti. Se è un nuovo versamento, aggiungilo anche al saldo del bucket.</p>}
    {save.isError&&<p className="form-error" role="alert">{errorText(save.error)}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot"><button ref={submitButton} className="btn" disabled={!split.complete||save.isPending}>{save.isPending?'Salvataggio…':`Registra ${formatEuro(totalCents,hidden)}`}</button></div>
  </form>;
}

/** Shares bought with cashback: more value, same money paid in. */
export function HoldingCashback(){
  const {loading,bucket,holdings}=useBucketHoldings();
  if(loading)return <Loading/>;
  if(!bucket||!holdings?.length)return <Navigate to={bucket?marketValuePath(bucket.id):'/'} replace/>;
  return <CashbackForm bucket={bucket} holdings={holdings}/>;
}

function CashbackForm({bucket,holdings}:{bucket:Bucket;holdings:Holding[]}){
  const qc=useQueryClient();
  const back=marketValuePath(bucket.id);
  const goBack=useGoBack(back);
  // What was on screen when the page opened: the server refuses the cashback if it changed since.
  const [rows]=useState(()=>holdings.filter(row=>row.priceEur));
  // Cashback usually goes to the same security, so the one that got the most comes first.
  const [chosen,setChosen]=useState(()=>rows.reduce<Holding|null>((best,row)=>!best||BigInt(row.cashbackCents)>BigInt(best.cashbackCents)?row:best,null));
  const [amount,setAmount]=useState('');
  const cents=safeCents(amount);
  const save=useMutation({
    mutationFn:()=>api(`/buckets/${bucket.id}/holdings/${chosen!.id}/cashback`,{method:'POST',body:JSON.stringify({amountCents:cents.toString(),cashbackCents:chosen!.cashbackCents})}),
    onSuccess:()=>{refreshFinancialData(qc);goBack()},
  });
  const ready=Boolean(chosen)&&cents>0n;
  return <form className="flow holding-form" noValidate onSubmit={event=>{event.preventDefault();if(ready&&!save.isPending)save.mutate()}}>
    <FlowHeader to={back} title={<span className="cap">{bucket.name}</span>}/>
    <h1 className="flow-title">Registra cashback</h1>
    <label className="field"><span className="cap">Importo ricevuto</span><span className="input on-surface"><span aria-hidden="true">€</span><input inputMode="decimal" value={amount} onChange={event=>{save.reset();setAmount(sanitizeDecimalInput(event.target.value))}} placeholder="Es. 5,20" autoComplete="off" enterKeyHint="done"/></span><small className="field-note">Conta come guadagno: non cambia né il versato né il valore iniziale.</small></label>
    <div className="field"><span className="cap" id="cashback-target">Investito in</span><div className="sheet-list tracking-choice" role="group" aria-labelledby="cashback-target">{rows.map(row=><button type="button" className="sheet-option" key={row.id} aria-pressed={chosen?.id===row.id} onClick={()=>setChosen(row)}><HoldingLogo isin={row.isin} name={row.name}/><span>{row.name}</span></button>)}</div></div>
    {save.isError&&<p className="form-error" role="alert">{errorText(save.error)}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot"><button className="btn" disabled={!ready||save.isPending}>{save.isPending?'Salvataggio…':`Registra ${formatEuro(cents)}`}</button></div>
  </form>;
}
