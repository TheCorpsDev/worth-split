import { useState,type FormEvent,type ReactNode } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft,Check,Eye,EyeOff,GitFork,GripVertical,Lock,Plus,Scale,TrendingDown,TrendingUp,WifiOff } from 'lucide-react';
import { Link,useNavigate } from 'react-router-dom';
import { api,newKey } from '../lib/api';
import { formatEuro,formatPercent,percent,safeCents,sanitizeDecimalInput,shownDecimal } from '../lib/money';
import { dateFormat } from '../lib/language';
import { labels } from '../i18n/labels';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { sessionQuery } from '../lib/session';
import { refreshFinancialData } from '../lib/queryInvalidation';
import { capitalize,dueDayOf,monthInText,pendingAmount,plannedSummary,shortMonthInText,todayMonth } from '../lib/planned';
import { formatOperationAmount,operationDay,summarizeOperation } from '../lib/operations';
import { Avatar } from '../components/Avatar';
import { useMobileLayout } from '../lib/useMobileLayout';
import type { Bucket,Dashboard,Operation,PlannedExpensesResponse,TrendMonth } from '../types';
import { Money } from '../components/Money';
import { MonthBars } from '../components/MonthBars';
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
import { BrandMark } from '../components/BrandMark';
import { common } from '../i18n/common';
import { home as t } from '../i18n/home';

const dateCap=dateFormat({weekday:'short',day:'numeric',month:'short'});
const dateLong=dateFormat({weekday:'long',day:'numeric',month:'long',year:'numeric'});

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
    <header className="desk-head"><div><div className="cap">{capitalize(dateLong.format(new Date()))}</div><h1>{t.greeting(me.data?.user.firstName)}</h1></div></header>
    <div className="bento desk-loading"><div className="s6"><div className="skeleton"/></div><div className="s3"><div className="skeleton"/></div><div className="s3"><div className="skeleton"/></div></div>
  </div>;
  if(dashboard.isLoading)return <div className="screen"><div className="skeleton hero"/><div className="skeleton card"/></div>;
  if(dashboard.isError||!dashboard.data)return <div className="screen"><div className="state"><WifiOff/><h2>{t.loadFailed}</h2><p>{common.checkConnection}</p></div></div>;
  const data=dashboard.data;
  const user=me.data?.user;
  const rank=new Map(order?.map((id,index)=>[id,index]));
  const buckets=order?[...data.buckets].sort((a,b)=>(rank.get(a.id)??order.length)-(rank.get(b.id)??order.length)):data.buckets;
  const allocation=data.buckets.filter(bucket=>bucket.includeInTotal&&BigInt(bucket.balanceCents)>0n).sort((a,b)=>{const difference=BigInt(b.balanceCents)-BigInt(a.balanceCents);return difference>0n?1:difference<0n?-1:a.sortOrder-b.sortOrder});
  const summary=plannedSummary(planned.data?.expenses??[]);
  const afterPlanned=BigInt(data.totalCents)-summary.pending;
  const change=BigInt(data.monthlyChangeCents);
  const latestMonths=(trends.data?.months??[]).slice(-12);
  const plannedProgress=summary.actual+summary.pending>0n?Number(summary.actual*1000n/(summary.actual+summary.pending))/10:0;
  const now=new Date();


  const changeChip=<span className="hero-chip">{change>=0n?<TrendingUp className="i16" aria-hidden="true"/>:<TrendingDown className="i16" aria-hidden="true"/>}{hidden?'••••':`${change>=0n?'+':'−'}${formatEuro(change<0n?-change:change).slice(1)}`} {shortMonthInText(month)}</span>;
  const allocationBar=allocation.length>0&&<div className="allocation" role="img" aria-label={t.allocation}>{allocation.map(bucket=><span key={bucket.id} style={{flex:percent(bucket.balanceCents,data.totalCents),background:bucket.color}} title={`${bucket.name}: ${formatPercent(percent(bucket.balanceCents,data.totalCents))}`}/>)}</div>;
  const bucketTiles=data.buckets.length===0
    ?<div className="empty"><span className="empty-icon"><Plus/></span><h3>{common.noBuckets}</h3><p>{t.noBucketsHint}</p><button className="btn sm" onClick={()=>openNewBucket()}>{t.createBucket}</button></div>
    :<SortableGrid arranging={arranging} onReorder={ids=>{setOrder(ids);orderMutation.mutate(ids)}} items={buckets.map(bucket=>{
        const share=percent(bucket.balanceCents,data.totalCents);
        return {id:bucket.id,name:bucket.name,to:`/bucket/${bucket.id}`,className:`bucket-tile${bucket.includeInTotal?'':' excluded'}`,label:t.openBucket(bucket.name,needsUpdate(bucket)),content:<>
          <div className="bucket-tile-top"><BucketSquare type={bucket.type} color={bucket.color} size={mobile?28:30} logo={bucketLogo(bucket)}/><span className="bucket-tile-meta">{bucket.withdrawalProtected&&<Lock className="protected-lock" aria-label={common.withdrawalProtected} role="img"/>}<span className="mono mu bucket-share">{bucket.includeInTotal?formatPercent(share):t.excluded}</span></span></div>
          <div><h3>{bucket.name}</h3><Money className="mono bucket-amount" cents={bucket.balanceCents} hidden={hidden}/></div>
          {hasGoal(bucket)&&BigInt(bucket.plannedExpenseCents??'0')===0n?<GoalProgress bucket={bucket} hidden={hidden} variant="tile"/>:bucket.marketValue&&BigInt(bucket.plannedExpenseCents??'0')===0n?<MarketTileLine bucket={bucket} hidden={hidden}/>:<PlannedCommitment bucket={bucket} hidden={hidden}/>}
          {needsUpdate(bucket)&&<span className="bucket-due-dot" title={t.checkBalance} aria-hidden="true"/>}
        </>};
      })}/>;
  const bucketHeader=<div className="section-row">
    <span className="cap">{t.buckets} <b className="mono">{data.buckets.length}</b></span>
    <div className="section-actions">{arranging
      ?<button className="text-btn" onClick={()=>setArranging(false)}><Check aria-hidden="true"/>{common.done}</button>
      :<>{data.buckets.length>1&&<button className="text-btn" onClick={()=>setArranging(true)}><GripVertical aria-hidden="true"/>{t.arrange}</button>}{mobile&&<button className="text-btn" onClick={()=>openNewBucket()}><Plus aria-hidden="true"/>{t.new}</button>}</>}
    </div>
  </div>;
  const arrangeHint=arranging&&<p className="arrange-hint" role="status">{t.arrangeHint}</p>;

  if(mobile)return <div className="screen home">
    <header className="home-head">
      <div className="home-hello"><BrandMark className="brand-mark home-mark"/><div><div className="cap">{capitalize(dateCap.format(now)).replaceAll('.','')}</div><div className="home-name">{t.greeting(user?.firstName)}</div></div></div>
      <div className="home-head-actions"><button className="ib" onClick={toggle} disabled={isUpdating} aria-label={hidden?common.showAmounts:common.hideAmounts}>{hidden?<EyeOff aria-hidden="true"/>:<Eye aria-hidden="true"/>}</button>{user&&<Link to="/impostazioni" aria-label={t.profile}><Avatar user={user} className="ib ink"/></Link>}</div>
    </header>
    <section className="hero-tile home-hero" aria-label={t.netWorth}>
      <div className="cap">{common.netWorth}</div>
      <Money className="mono home-total" cents={data.totalCents} hidden={hidden}/>
      <div className="home-hero-row">{changeChip}<MonthBars className="home-bars" months={latestMonths}/></div>
      {allocationBar}
    </section>
    <nav className="quick-actions" aria-label={t.moveMoney}>
      <Link className="qa" to="/sposta/trasferisci" aria-disabled={data.buckets.length<2}><ArrowRightLeft aria-hidden="true"/>{common.transfer}</Link>
      <Link className="qa" to="/sposta/distribuisci"><GitFork aria-hidden="true"/>{common.distribute}</Link>
      <Link className="qa" to="/sposta/ribilancia"><Scale aria-hidden="true"/>{common.rebalance}</Link>
    </nav>
    <Link className="tile home-due" to="/previsioni" aria-label={t.plannedOfMonth}>
      <div><div className="cap">{t.dueIn(monthInText(month))} <b className="mono">{summary.pendingIncluded.length}</b></div><Money className="mono home-due-amount" cents={summary.pending} hidden={hidden}/></div>
      <div className="home-due-after"><div className="cap">{t.thenLeft}</div><Money className="mono" cents={afterPlanned} hidden={hidden}/></div>
    </Link>
    {bucketHeader}
    {arrangeHint}
    {orderMutation.isError&&<p className="form-error">{t.orderFailed}</p>}
    {bucketTiles}
  </div>;

  const upcoming=summary.pendingIncluded.slice().sort((a,b)=>(dueDayOf(a,month)??32)-(dueDayOf(b,month)??32)).slice(0,4);
  const nextDue=upcoming[0];
  const nextDay=nextDue&&dueDayOf(nextDue,month);
  const committed=data.buckets.filter(bucket=>BigInt(bucket.plannedExpenseCents??'0')>0n);
  const short=committed.filter(bucket=>BigInt(bucket.plannedExpenseCents??'0')>BigInt(bucket.balanceCents));
  return <div className="screen home home-desktop">
    <header className="desk-head">
      <div><div className="cap">{capitalize(dateLong.format(now))}</div><h1>{t.greeting(user?.firstName)}</h1></div>
      <div className="desk-head-actions"><button className="btn outline sm" onClick={toggle} disabled={isUpdating}>{hidden?<EyeOff aria-hidden="true"/>:<Eye aria-hidden="true"/>}{hidden?t.show:t.hide}</button><button className="btn sm" onClick={()=>openNewBucket()}><Plus aria-hidden="true"/>{t.newBucket}</button></div>
    </header>
    <div className="bento">
      <section className="hero-tile s6 desk-hero" aria-label={t.netWorth}>
        <div className="row-between"><span className="cap">{common.netWorth}</span>{changeChip}</div>
        <Money className="mono desk-total" cents={data.totalCents} hidden={hidden}/>
        <MonthBars className="desk-bars" months={latestMonths}/>
        {allocationBar}
      </section>
      <Link className="tile s3 desk-stat" to="/previsioni">
        <span className="cap">{t.dueIn(monthInText(month))}</span>
        <Money className="mono desk-stat-amount" cents={summary.pending} hidden={hidden}/>
        <div className="progress"><span style={{width:`${plannedProgress}%`}}/></div>
        <StatRows rows={[
          [t.openExpenses,String(summary.pendingIncluded.length)],
          [t.alreadyPaid,formatEuro(summary.actual,hidden)],
          [t.monthTotal,formatEuro(summary.actual+summary.pending,hidden)],
          [t.nextDue(nextDay),nextDue?.name??t.noneDue],
        ]}/>
      </Link>
      <section className="tile s3 desk-stat">
        <span className="cap">{t.afterPlanned}</span>
        <Money className="mono desk-stat-amount act" cents={afterPlanned} hidden={hidden}/>
        <div className="progress"><span className="act" style={{width:`${percent(String(afterPlanned>0n?afterPlanned:0n),data.totalCents)}%`}}/></div>
        <StatRows rows={[
          [t.netWorthToday,formatEuro(data.totalCents,hidden)],
          [common.stillDue,formatEuro(-summary.pending,hidden)],
          [t.bucketsInvolved,String(committed.length)],
          [t.bucketsShort,short.length===0?t.noneShort:<span className="neg">{short.length===1?short[0]!.name:labels.buckets(short.length)}</span>],
        ]}/>
      </section>
      <div className="s12">{bucketHeader}{arrangeHint}{orderMutation.isError&&<p className="form-error">{t.orderFailed}</p>}{bucketTiles}</div>
      <QuickTransfer buckets={data.buckets} hidden={hidden} onMore={mode=>navigate(`/sposta/${mode}`)}/>
      <section className="tile s4">
        <div className="row-between tile-head"><span className="cap">{t.latest}</span><Link className="text-btn" to="/storico">{t.allOperations}</Link></div>
        {(recent.data?.operations??[]).length===0?<p className="tile-empty">{t.noOperations}</p>:recent.data!.operations.map(operation=>{const summary=summarizeOperation(operation,hidden);const day=operationDay(operation.occurredAt);return <div className="li" key={operation.id}><span className="mono li-date">{day.day} {day.month.toUpperCase()}</span><span className="li-text">{operation.kind==='transfer'?summary.details[0]:summary.title}</span><span className={`mono li-amount ${summary.tone}`}>{formatOperationAmount(summary,hidden)}</span></div>})}
      </section>
      <section className="tile s4">
        <div className="row-between tile-head"><span className="cap">{t.upcoming}</span><Link className="text-btn" to="/previsioni">{common.planned}</Link></div>
        {upcoming.length===0?<p className="tile-empty">{t.nothingDue}</p>:upcoming.map(expense=>{const day=dueDayOf(expense,month);return <div className="li" key={expense.id}><span className="mono li-date">{day?String(day).padStart(2,'0'):'—'} {shortMonthInText(month).toUpperCase()}</span><span className="li-text">{expense.amountMode==='estimated'&&BigInt(expense.actualAmountCents)>0n?t.leftOf(expense.name):expense.name}</span><span className="mono li-amount">{formatEuro(pendingAmount(expense),hidden)}</span></div>})}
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
    <span className="bucket-bar" aria-hidden="true" title={planned>0n&&!hidden?t.plannedTitle(formatEuro(planned)):undefined}>
      {reserved>0n&&<span className="reserved" style={{flex:Number(reserved)}}/>}
      {free>0n&&<span style={{flex:Number(free),background:bucket.color}}/>}
    </span>
    {planned>0n
      ?<span className="mono bucket-net"><span className="mu">{t.netAfterPlanned}</span> <span className={net<0n?'neg':''}>{formatEuro(net,hidden)}</span></span>
      :<span className="mono mu bucket-net">{t.nothingPlanned}</span>}
  </div>;
}

function StatRows({rows}:{rows:[string,ReactNode][]}){
  return <dl className="desk-stat-rows">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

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
    onError:()=>setError(t.transferFailed),
  });
  function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    if(!fromBucket||!toBucket||from===to){setError(t.pickTwo);return}
    if(cents<=0n){setError(t.enterAmount);return}
    if(protectedWithdrawals([{bucket:fromBucket,cents}]).length){setConfirming(true);return}
    mutation.mutate();
  }
  if(buckets.length<2)return <section className="tile s4"><span className="cap">{t.quickTransfer}</span><p className="tile-empty">{t.needTwo}</p></section>;
  return <form className="tile s4 quick-transfer" onSubmit={submit}>
    <div className="row-between"><span className="cap">{t.quickTransfer}</span><span className="quick-links"><button type="button" className="text-btn" onClick={()=>onMore('distribuisci')}>{common.distribute}</button><button type="button" className="text-btn" onClick={()=>onMore('ribilancia')}>{common.rebalance}</button></span></div>
    <button type="button" className="pick" onClick={()=>setPicking('from')} aria-label={t.from(fromBucket?.name)}><i className="dot" style={{background:fromBucket?.color}}/><span>{fromBucket?.name}</span><span className="mono mu">{fromBucket&&formatEuro(fromBucket.balanceCents,hidden)}</span></button>
    <button type="button" className="pick" onClick={()=>setPicking('to')} aria-label={t.to(toBucket?.name)}><i className="dot" style={{background:toBucket?.color}}/><span>{toBucket?.name}</span><span className="mono mu">{toBucket&&formatEuro(toBucket.balanceCents,hidden)}</span></button>
    <div className="quick-row"><label className="pick mono quick-amount"><span>€</span><input aria-label={t.amountToTransfer} inputMode="decimal" placeholder={shownDecimal('0,00')} value={shownDecimal(amount)} onChange={event=>setAmount(sanitizeDecimalInput(event.currentTarget.value))}/></label><button className="btn sm" disabled={mutation.isPending}>{mutation.isPending?t.sending:t.send}</button></div>
    {error&&<p className="form-error">{error}</p>}
    {confirming&&<WithdrawalConfirm withdrawals={protectedWithdrawals([{bucket:fromBucket,cents}])} action="transfer" onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);mutation.mutate()}}/>}
    {picking&&<BucketPicker title={picking==='from'?common.whichFrom:common.whichTo} buckets={buckets} selected={picking==='from'?from:to} disabledId={picking==='from'?to:from} onSelect={id=>picking==='from'?setFrom(id):setTo(id)} onClose={()=>setPicking(null)}/>}
  </form>;
}

