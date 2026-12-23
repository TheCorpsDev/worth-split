import { useInfiniteQuery,useQuery } from '@tanstack/react-query';
import { ArrowDownLeft,Clock3,Gift,Minus,PencilLine,Plus } from 'lucide-react';
import { Navigate,useParams,useSearchParams } from 'react-router-dom';
import { FlowHeader } from '../components/FlowHeader';
import { HoldingLogo } from '../components/HoldingLogo';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { api } from '../lib/api';
import { groupMovements,movementShares,type MovementEvent } from '../lib/holdingMovements';
import { marketValuePath } from '../lib/marketValue';
import { formatEuro } from '../lib/money';
import { operationDay } from '../lib/operations';
import type { Dashboard,HoldingMovement } from '../types';

const PAGE_SIZE=100;
const kinds={
  added:{label:'Titolo aggiunto',icon:Plus},
  purchase:{label:'Acquisto',icon:ArrowDownLeft},
  cashback:{label:'Cashback',icon:Gift},
  edited:{label:'Correzione',icon:PencilLine},
  removed:{label:'Titolo tolto',icon:Minus},
} as const;
type Page={movements:HoldingMovement[];hasMore:boolean;securities:{isin:string;name:string}[]};

/** What happened to the securities of a bucket, purchase by purchase, also for one of them alone. */
export function HoldingMovements(){
  const {id}=useParams();
  const {hidden}=useAmountPrivacy();
  // In the address, so coming back finds the same security.
  const [params,setParams]=useSearchParams();
  const isin=params.get('titolo')??'';
  const back=marketValuePath(id!);
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const history=useInfiniteQuery({
    queryKey:['holdings',id,'movements',isin],
    initialPageParam:0,
    queryFn:({pageParam,signal})=>api<Page>(`/buckets/${id}/holdings/movements?${new URLSearchParams({limit:String(PAGE_SIZE),offset:String(pageParam),...(isin&&{isin})})}`,{signal}),
    getNextPageParam:(last,_pages,offset)=>last.hasMore?offset+last.movements.length:undefined,
    placeholderData:previous=>previous,
  });
  const bucket=dashboard.data?.buckets.find(item=>item.id===id);
  if(dashboard.isLoading||history.isLoading)return <div className="flow"><div className="skeleton hero"/></div>;
  if(dashboard.data&&!bucket)return <Navigate to="/" replace/>;
  const securities=history.data?.pages[0]?.securities??[];
  const events=groupMovements(history.data?.pages.flatMap(page=>page.movements)??[],history.hasNextPage);
  const choose=(next:string)=>setParams(next?{titolo:next}:{},{replace:true});
  return <div className="flow">
    <FlowHeader to={back} title={<span className="cap">{bucket?.name}</span>}/>
    <h1 className="flow-title">Movimenti dei titoli</h1>
    {securities.length>1&&<div className="chip-row" role="group" aria-label="Titolo"><button type="button" className="chip" aria-pressed={!isin} onClick={()=>choose('')}>Tutti</button>{securities.map(item=><button type="button" className="chip" key={item.isin} aria-pressed={isin===item.isin} onClick={()=>choose(item.isin)}>{item.name}</button>)}</div>}
    {history.isError&&!history.data
      ?<div className="empty"><h3>Movimenti non disponibili</h3><button type="button" className="btn sm" onClick={()=>void history.refetch()}>Riprova</button></div>
      :events.length===0
        ?<div className="empty"><span className="empty-icon"><Clock3/></span><h3>Nessun movimento</h3><p>Acquisti e cashback compariranno qui.</p></div>
        :<div className="op-list">{events.map(event=><EventRow key={event.id} event={event} hidden={hidden}/>)}</div>}
    {history.hasNextPage&&<div className="load-more"><button type="button" className="btn outline sm" onClick={()=>void history.fetchNextPage()} disabled={history.isFetchingNextPage}>{history.isFetchingNextPage?'Caricamento…':'Mostra altri'}</button></div>}
  </div>;
}

function EventRow({event,hidden}:{event:MovementEvent;hidden:boolean}){
  const {label,icon:Icon}=kinds[event.kind];
  const day=operationDay(event.createdAt);
  const only=event.lines.length===1?event.lines[0]!:null;
  const total=event.totalCents;
  return <article className="op holding-event">
    <div className="op-date"><div className="mono op-day">{day.day}</div><div className="cap">{day.month}</div></div>
    <span className="op-divider" aria-hidden="true"/>
    <div className="op-main">
      <div className="op-title"><Icon className="i16 mu" aria-hidden="true"/><strong>{label}</strong></div>
      {only?<div className="holding-only"><HoldingLogo isin={only.isin} name={only.name} small/><div><p className="op-sub">{only.name}</p><p className="op-sub">{movementShares(only,hidden)}</p></div></div>:<p className="op-sub">{event.lines.length} titoli</p>}
    </div>
    {total!==0n&&<div className={`mono op-amount ${total>0n?'positive':'negative'}`}>{formatEuro(total,hidden,{sign:true})}</div>}
    {!only&&<ul className="op-detail op-detail-rows">{event.lines.map(line=><li key={line.id} className="op-detail-row"><HoldingLogo isin={line.isin} name={line.name} small/><span className="holding-line"><span>{line.name}</span><small>{movementShares(line,hidden)}</small></span><span className="mono op-detail-amount">{formatEuro(line.amountCents,hidden)}</span></li>)}</ul>}
  </article>;
}
