import { useState,type FormEvent,type ReactNode } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft,Check,Eye,EyeOff,GitFork,GripVertical,Lock,Plus,Scale,TrendingDown,TrendingUp,WifiOff } from 'lucide-react';
import { Link,useNavigate } from 'react-router-dom';
import { api,newKey } from '../lib/api';
import { formatEuro,percent,safeCents,sanitizeDecimalInput } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { sessionQuery } from '../lib/session';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { dueDayOf,monthName,pendingAmount,plannedSummary,todayMonth } from '../lib/planned';
import { formatOperationAmount,operationDay,summarizeOperation } from '../lib/operations';
import { Avatar } from '../components/Avatar';
import { useMobileLayout } from '../lib/useMobileLayout';
import type { Bucket,CurrentUser,Dashboard,Operation,PlannedExpensesResponse,TrendMonth } from '../types';
import { Money } from '../components/Money';
import { MarketTileLine } from '../components/MarketValue';
import { GoalProgress } from '../components/GoalProgress';
import { hasGoal } from '../lib/goal';
import { SortableGrid } from '../components/SortableGrid';
import { BucketSquare } from '../components/BucketSquare';
import { bucketLogo } from '../lib/bucketLogo';
import { BucketPicker } from '../components/BucketPicker';
import { needsUpdate } from '../lib/updateReminder';
import { WithdrawalConfirm } from '../components/WithdrawalConfirm';
import { protectedWithdrawals } from '../lib/withdrawal';
import { Sparkline } from '../components/Sparkline';
import { BrandMark } from '../components/BrandMark';

const dateCap=new Intl.DateTimeFormat('it-IT',{weekday:'short',day:'numeric',month:'short'});
const dateLong=new Intl.DateTimeFormat('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
function capitalize(value:string){return value.charAt(0).toUpperCase()+value.slice(1)}

export function Home(){
  const qc=useQueryClient();
  const navigate=useNavigate();
  // New buckets are created in the full editor (logo, institution…), then back here.
  const openNewBucket=()=>navigate('/impostazioni/bucket/nuovo');
  const mobile=useMobileLayout();
  const {hidden,toggle,isUpdating}=useAmountPrivacy();
  const month=todayMonth();
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const me=useQuery({...sessionQuery,staleTime:Infinity});
  const planned=useQuery({queryKey:['planned-expenses',month],queryFn:({signal})=>api<PlannedExpensesResponse>(`/planned-expenses?${new URLSearchParams({month})}`,{signal})});
  const trends=useQuery({queryKey:['trends'],queryFn:({signal})=>api<{months:TrendMonth[]}>('/trends',{signal})});
  const recent=useQuery({queryKey:['operations','recent'],queryFn:({signal})=>api<{operations:Operation[]}>('/operations?limit=4&offset=0',{signal}),enabled:!mobile});
  // The order just chosen, shown at once while it is being saved.
  const [order,setOrder]=useState<string[]|null>(null);
  const [arranging,setArranging]=useState(false);
  const orderMutation=useMutation({
    // One at a time: two quick moves must be saved in the order they were made.
    scope:{id:'bucket-order'},
    mutationFn:(ids:string[])=>api('/buckets/order',{method:'PUT',body:JSON.stringify({ids})}),
    onSuccess:(_result,ids)=>{
      qc.setQueryData<Dashboard>(['dashboard'],current=>{
        if(!current)return current;
        const byId=new Map(current.buckets.map(bucket=>[bucket.id,bucket]));
        const buckets=ids.map((id,index)=>{const bucket=byId.get(id);return bucket?{...bucket,sortOrder:index}:undefined}).filter((bucket):bucket is Bucket=>Boolean(bucket));
        return buckets.length===current.buckets.length?{...current,buckets}:current;
      });
      setOrder(current=>current===ids?null:current);
      void qc.invalidateQueries({queryKey:['dashboard']});
    },
    onError:()=>setOrder(null),
  });

  // Same places as the page to come, so nothing moves when the data arrives.
  if(dashboard.isLoading&&!mobile)return <div className="screen home home-desktop">
    <header className="desk-head"><div><div className="cap">{capitalize(dateLong.format(new Date()))}</div><h1>{greetingName(me.data?.user)}</h1></div></header>
    <div className="bento desk-loading"><div className="s6"><div className="skeleton"/></div><div className="s3"><div className="skeleton"/></div><div className="s3"><div className="skeleton"/></div></div>
  </div>;
  if(dashboard.isLoading)return <div className="screen"><div className="skeleton hero"/><div className="skeleton card"/></div>;
  if(dashboard.isError||!dashboard.data)return <div className="screen"><div className="state"><WifiOff/><h2>Impossibile caricare i dati</h2><p>Controlla la connessione e riprova.</p></div></div>;
  const data=dashboard.data;
  const user=me.data?.user;
  const rank=new Map(order?.map((id,index)=>[id,index]));
  const buckets=order?[...data.buckets].sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length)):data.buckets;
  const allocation=data.buckets.filter(bucket=>bucket.includeInTotal&&BigInt(bucket.balanceCents)>0n).sort((a,b)=>{const difference=BigInt(b.balanceCents)-BigInt(a.balanceCents);return difference>0n?1:difference<0n?-1:a.sortOrder-b.sortOrder});
  const summary=plannedSummary(planned.data?.expenses??[]);
  const afterPlanned=BigInt(data.totalCents)-summary.pending;
  const change=BigInt(data.monthlyChangeCents);
  const sparkMonths=(trends.data?.months??[]).slice(-12);
  const plannedProgress=summary.actual+summary.pending>0n?Number(summary.actual*1000n/(summary.actual+summary.pending))/10:0;
  const now=new Date();


  const changeChip=<span className="hero-chip">{change>=0n?<TrendingUp className="i16" aria-hidden="true"/>:<TrendingDown className="i16" aria-hidden="true"/>}{hidden?'••••':`${change>=0n?'+':'−'}${formatEuro(change<0n?-change:change).slice(1)}`} {monthName(month).slice(0,3).toLowerCase()}</span>;
  const allocationBar=allocation.length>0&&<div className="allocation" role="img" aria-label="Ripartizione del patrimonio">{allocation.map(bucket=><span key={bucket.id} style={{flex:percent(bucket.balanceCents,data.totalCents),background:bucket.color}} title={`${bucket.name}: ${percent(bucket.balanceCents,data.totalCents).toLocaleString('it-IT')}%`}/>)}</div>;
  const bucketTiles=data.buckets.length===0
    ?<div className="empty"><span className="empty-icon"><Plus/></span><h3>Nessun bucket</h3><p>Crea il primo bucket per iniziare a dividere il patrimonio.</p><button className="btn sm" onClick={()=>openNewBucket()}>Crea bucket</button></div>
    :<SortableGrid arranging={arranging} onReorder={ids=>{setOrder(ids);orderMutation.mutate(ids)}} items={buckets.map(bucket=>{
        const share=percent(bucket.balanceCents,data.totalCents);
        return {id:bucket.id,name:bucket.name,to:`/bucket/${bucket.id}`,className:`bucket-tile${bucket.includeInTotal?'':' excluded'}`,label:`Apri ${bucket.name}${needsUpdate(bucket)?', saldo da controllare':''}`,content:<>
          <div className="bucket-tile-top"><BucketSquare type={bucket.type} color={bucket.color} size={mobile?28:30} logo={bucketLogo(bucket)}/><span className="bucket-tile-meta">{bucket.withdrawalProtected&&<Lock className="protected-lock" aria-label="Protetto da prelievi" role="img"/>}<span className="mono mu bucket-share">{bucket.includeInTotal?`${share.toLocaleString('it-IT')}%`:'escluso'}</span></span></div>
          <div><h3>{bucket.name}</h3><Money className="mono bucket-amount" cents={bucket.balanceCents} hidden={hidden}/></div>
          {hasGoal(bucket)&&BigInt(bucket.plannedExpenseCents??'0')===0n?<GoalProgress bucket={bucket} hidden={hidden} variant="tile"/>:bucket.marketValue&&BigInt(bucket.plannedExpenseCents??'0')===0n?<MarketTileLine bucket={bucket} hidden={hidden}/>:<PlannedCommitment bucket={bucket} hidden={hidden}/>}
          {needsUpdate(bucket)&&<span className="bucket-due-dot" title="Saldo da controllare" aria-hidden="true"/>}
        </>};
      })}/>;
  const bucketHeader=<div className="section-row">
    <span className="cap">Bucket <b className="mono">{data.buckets.length}</b></span>
    <div className="section-actions">{arranging
      ?<button className="text-btn" onClick={()=>setArranging(false)}><Check aria-hidden="true"/>Fatto</button>
      :<>{data.buckets.length>1&&<button className="text-btn" onClick={()=>setArranging(true)}><GripVertical aria-hidden="true"/>Riordina</button>}{mobile&&<button className="text-btn" onClick={()=>openNewBucket()}><Plus aria-hidden="true"/>Nuovo</button>}</>}
    </div>
  </div>;
  const arrangeHint=arranging&&<p className="arrange-hint" role="status">Tieni premuto un bucket e spostalo dove vuoi.</p>;

  if(mobile)return <div className="screen home">
    <header className="home-head">
      <div className="home-hello"><BrandMark className="brand-mark home-mark"/><div><div className="cap">{capitalize(dateCap.format(now)).replaceAll('.','')}</div><div className="home-name">{greetingName(user)}</div></div></div>
      <div className="home-head-actions"><button className="ib" onClick={toggle} disabled={isUpdating} aria-label={hidden?'Mostra importi':'Nascondi importi'}>{hidden?<EyeOff aria-hidden="true"/>:<Eye aria-hidden="true"/>}</button>{user&&<Link to="/impostazioni" aria-label="Profilo e impostazioni"><Avatar user={user} className="ib ink"/></Link>}</div>
    </header>
    <section className="hero-tile home-hero" aria-label="Patrimonio">
      <div className="cap">Patrimonio netto</div>
      <Money className="mono home-total" cents={data.totalCents} hidden={hidden}/>
      <div className="home-hero-row">{changeChip}<Sparkline className="home-spark" months={sparkMonths}/></div>
      {allocationBar}
    </section>
    <nav className="quick-actions" aria-label="Sposta denaro">
      <Link className="qa" to="/sposta/trasferisci" aria-disabled={data.buckets.length<2}><ArrowRightLeft aria-hidden="true"/>Trasferisci</Link>
      <Link className="qa" to="/sposta/distribuisci"><GitFork aria-hidden="true"/>Distribuisci</Link>
      <Link className="qa" to="/sposta/ribilancia"><Scale aria-hidden="true"/>Ribilancia</Link>
    </nav>
    <Link className="tile home-due" to="/previsioni" aria-label="Spese previste del mese">
      <div><div className="cap">Da pagare a {monthName(month).toLowerCase()} <b className="mono">{summary.pendingIncluded.length}</b></div><Money className="mono home-due-amount" cents={summary.pending} hidden={hidden}/></div>
      <div className="home-due-after"><div className="cap">Poi resta</div><Money className="mono" cents={afterPlanned} hidden={hidden}/></div>
    </Link>
    {bucketHeader}
    {arrangeHint}
    {orderMutation.isError&&<p className="form-error">Impossibile salvare l’ordine. Riprova.</p>}
    {bucketTiles}
  </div>;

  const upcoming=summary.pendingIncluded.slice().sort((a,b)=>(dueDayOf(a,month)??32)-(dueDayOf(b,month)??32)).slice(0,4);
  const nextDue=upcoming[0];
  const nextDay=nextDue&&dueDayOf(nextDue,month);
  const committed=data.buckets.filter(bucket=>BigInt(bucket.plannedExpenseCents??'0')>0n);
  const short=committed.filter(bucket=>BigInt(bucket.plannedExpenseCents??'0')>BigInt(bucket.balanceCents));
  return <div className="screen home home-desktop">
    <header className="desk-head">
      <div><div className="cap">{capitalize(dateLong.format(now))}</div><h1>{greetingName(user)}</h1></div>
      <div className="desk-head-actions"><button className="btn outline sm" onClick={toggle} disabled={isUpdating}>{hidden?<EyeOff aria-hidden="true"/>:<Eye aria-hidden="true"/>}{hidden?'Mostra':'Nascondi'}</button><button className="btn sm" onClick={()=>openNewBucket()}><Plus aria-hidden="true"/>Nuovo bucket</button></div>
    </header>
    <div className="bento">
      <section className="hero-tile s6 desk-hero" aria-label="Patrimonio">
        <div className="row-between"><span className="cap">Patrimonio netto</span>{changeChip}</div>
        <Money className="mono desk-total" cents={data.totalCents} hidden={hidden}/>
        <Sparkline className="desk-spark" months={sparkMonths}/>
        {allocationBar}
      </section>
      <Link className="tile s3 desk-stat" to="/previsioni">
        <span className="cap">Da pagare a {monthName(month).toLowerCase()}</span>
        <Money className="mono desk-stat-amount" cents={summary.pending} hidden={hidden}/>
        <div className="progress"><span style={{width:`${plannedProgress}%`}}/></div>
        <StatRows rows={[
          ['Spese aperte',String(summary.pendingIncluded.length)],
          ['Già pagati',formatEuro(summary.actual,hidden)],
          ['Totale del mese',formatEuro(summary.actual+summary.pending,hidden)],
          [nextDay?`Prossima, il ${nextDay}`:'Prossima',nextDue?.name??'Nessuna'],
        ]}/>
      </Link>
      <section className="tile s3 desk-stat">
        <span className="cap">Dopo le previste</span>
        <Money className="mono desk-stat-amount act" cents={afterPlanned} hidden={hidden}/>
        <div className="progress"><span className="act" style={{width:`${percent(String(afterPlanned>0n?afterPlanned:0n),data.totalCents)}%`}}/></div>
        <StatRows rows={[
          ['Patrimonio oggi',formatEuro(data.totalCents,hidden)],
          ['Da pagare',formatEuro(-summary.pending,hidden)],
          ['Bucket coinvolti',String(committed.length)],
          ['Bucket scoperti',short.length===0?'Nessuno':<span className="neg">{short.length===1?short[0]!.name:`${short.length} bucket`}</span>],
        ]}/>
      </section>
      <div className="s12">{bucketHeader}{arrangeHint}{orderMutation.isError&&<p className="form-error">Impossibile salvare l’ordine. Riprova.</p>}{bucketTiles}</div>
      <QuickTransfer buckets={data.buckets} hidden={hidden} onMore={mode=>navigate(`/sposta/${mode}`)}/>
      <section className="tile s4">
        <div className="row-between tile-head"><span className="cap">Ultimi movimenti</span><Link className="text-btn" to="/storico">Tutti</Link></div>
        {(recent.data?.operations??[]).length===0?<p className="tile-empty">Nessun movimento.</p>:recent.data!.operations.map(operation=>{const summary=summarizeOperation(operation,hidden);const day=operationDay(operation.occurredAt);return <div className="li" key={operation.id}><span className="mono li-date">{day.day} {day.month.toUpperCase()}</span><span className="li-text">{operation.kind==='transfer'?summary.details[0]:summary.title}</span><span className={`mono li-amount ${summary.tone}`}>{formatOperationAmount(summary,hidden)}</span></div>})}
      </section>
      <section className="tile s4">
        <div className="row-between tile-head"><span className="cap">In scadenza</span><Link className="text-btn" to="/previsioni">Previsioni</Link></div>
        {upcoming.length===0?<p className="tile-empty">Nessuna spesa da pagare questo mese.</p>:upcoming.map(expense=>{const day=dueDayOf(expense,month);return <div className="li" key={expense.id}><span className="mono li-date">{day?String(day).padStart(2,'0'):'—'} {monthName(month).slice(0,3).toUpperCase()}</span><span className="li-text">{expense.name}{expense.amountMode==='estimated'&&BigInt(expense.actualAmountCents)>0n?' (residuo)':''}</span><span className="mono li-amount">{formatEuro(pendingAmount(expense),hidden)}</span></div>})}
      </section>
    </div>
  </div>;
}

/**
 * Share of the balance already taken by this month's open planned expenses
 * (amber) and, below, what is left once they are paid.
 */
function PlannedCommitment({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const balance=BigInt(bucket.balanceCents);
  const planned=BigInt(bucket.plannedExpenseCents??'0');
  const net=balance-planned;
  const available=balance>0n?balance:0n;
  const reserved=planned<available?planned:available;
  const free=available-reserved;
  return <div className="bucket-commit">
    <span className="bucket-bar" aria-hidden="true" title={planned>0n&&!hidden?`Spese previste del mese: ${formatEuro(planned)}`:undefined}>
      {reserved>0n&&<span className="reserved" style={{flex:Number(reserved)}}/>}
      {free>0n&&<span style={{flex:Number(free),background:bucket.color}}/>}
    </span>
    {planned>0n
      ?<span className="mono bucket-net"><span className="mu">Restano</span> <span className={net<0n?'neg':''}>{formatEuro(net,hidden)}</span></span>
      :<span className="mono mu bucket-net">Nessuna spesa prevista</span>}
  </div>;
}

function StatRows({rows}:{rows:[string,ReactNode][]}){
  return <dl className="desk-stat-rows">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function greetingName(user:CurrentUser|undefined){return user?.firstName?`Ciao, ${user.firstName}`:'Ciao'}

function QuickTransfer({buckets,hidden,onMore}:{buckets:Bucket[];hidden:boolean;onMore:(mode:'distribuisci'|'ribilancia')=>void}){
  const qc=useQueryClient();
  const [from,setFrom]=useState(buckets[0]?.id??'');
  const [to,setTo]=useState(buckets[1]?.id??'');
  const [amount,setAmount]=useState('');
  const [picking,setPicking]=useState<'from'|'to'|null>(null);
  const [confirming,setConfirming]=useState(false);
  const [error,setError]=useState('');
  const fromBucket=buckets.find(bucket=>bucket.id===from);
  const toBucket=buckets.find(bucket=>bucket.id===to);
  const cents=safeCents(amount);
  const mutation=useMutation({
    mutationFn:()=>api('/transfers',{method:'POST',body:JSON.stringify({fromBucketId:from,toBucketId:to,amountCents:cents.toString(),note:'',idempotencyKey:newKey()})}),
    onSuccess:()=>{setAmount('');refreshFinancialData(qc)},
    onError:()=>setError('Trasferimento non riuscito. Controlla il saldo.'),
  });
  function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    if(!fromBucket||!toBucket||from===to){setError('Scegli due bucket diversi.');return}
    if(cents<=0n){setError('Inserisci un importo.');return}
    if(protectedWithdrawals([{bucket:fromBucket,cents}]).length){setConfirming(true);return}
    mutation.mutate();
  }
  if(buckets.length<2)return <section className="tile s4"><span className="cap">Trasferimento rapido</span><p className="tile-empty">Servono almeno due bucket.</p></section>;
  return <form className="tile s4 quick-transfer" onSubmit={submit}>
    <div className="row-between"><span className="cap">Trasferimento rapido</span><span className="quick-links"><button type="button" className="text-btn" onClick={()=>onMore('distribuisci')}>Distribuisci</button><button type="button" className="text-btn" onClick={()=>onMore('ribilancia')}>Ribilancia</button></span></div>
    <button type="button" className="pick" onClick={()=>setPicking('from')} aria-label={`Da: ${fromBucket?.name??'scegli'}`}><i className="dot" style={{background:fromBucket?.color}}/><span>{fromBucket?.name}</span><span className="mono mu">{fromBucket&&formatEuro(fromBucket.balanceCents,hidden)}</span></button>
    <button type="button" className="pick" onClick={()=>setPicking('to')} aria-label={`A: ${toBucket?.name??'scegli'}`}><i className="dot" style={{background:toBucket?.color}}/><span>{toBucket?.name}</span><span className="mono mu">{toBucket&&formatEuro(toBucket.balanceCents,hidden)}</span></button>
    <div className="quick-row"><label className="pick mono quick-amount"><span>€</span><input aria-label="Importo da trasferire" inputMode="decimal" placeholder="0,00" value={amount} onChange={event=>setAmount(sanitizeDecimalInput(event.currentTarget.value))}/></label><button className="btn sm" disabled={mutation.isPending}>{mutation.isPending?'Invio…':'Invia'}</button></div>
    {error&&<p className="form-error">{error}</p>}
    {confirming&&<WithdrawalConfirm withdrawals={protectedWithdrawals([{bucket:fromBucket,cents}])} verb="trasferire" confirmLabel="Sì, trasferisci" onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);mutation.mutate()}}/>}
    {picking&&<BucketPicker title={picking==='from'?'Da quale bucket':'Verso quale bucket'} buckets={buckets} selected={picking==='from'?from:to} disabledId={picking==='from'?to:from} onSelect={id=>picking==='from'?setFrom(id):setTo(id)} onClose={()=>setPicking(null)}/>}
  </form>;
}

