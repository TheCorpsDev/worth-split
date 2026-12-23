import { useMemo,useRef,useState,type CSSProperties,type FormEvent } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { DndContext,KeyboardSensor,PointerSensor,closestCenter,useSensor,useSensors,type DragEndEvent } from '@dnd-kit/core';
import { SortableContext,arrayMove,sortableKeyboardCoordinates,useSortable,verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowUpDown,GripVertical,PencilLine,TriangleAlert } from 'lucide-react';
import { Link,Navigate,useParams,useSearchParams } from 'react-router-dom';
import { api,newKey } from '../lib/api';
import { centsToInput,formatEuro,formatEuroCompact,safeCents,sanitizeDecimalInput } from '../lib/money';
import { useGoBack } from '../lib/useGoBack';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { refreshFinancialData } from '../lib/queryInvalidation';
import type { Bucket,Dashboard } from '../types';
import { basisPointsToInput,templateInputs,templateRemainder,templateTotalCents,unavailableBuckets,type DistributionTemplate } from '../lib/templates';
import { FlowHeader } from '../components/FlowHeader';
import { AmountEntry } from '../components/AmountEntry';
import { Keypad } from '../components/Keypad';
import { BucketPicker } from '../components/BucketPicker';
import { WithdrawalConfirm } from '../components/WithdrawalConfirm';
import { protectedWithdrawals } from '../lib/withdrawal';
import { TextInputModal } from '../components/TextInputModal';
import { SplitShares,SplitTotal } from '../components/SplitEditor';
import { useSplit } from '../lib/useSplit';

type Mode='trasferisci'|'distribuisci'|'ribilancia';
const modes:{value:Mode;label:string}[]=[{value:'trasferisci',label:'Trasferisci'},{value:'distribuisci',label:'Distribuisci'},{value:'ribilancia',label:'Ribilancia'}];

export function MoveMoney(){
  const params=useParams();
  const mode=modes.find(item=>item.value===params.mode)?.value;
  const [search]=useSearchParams();
  const requestedTemplate=search.get('template');
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const templates=useQuery({queryKey:['templates'],queryFn:({signal})=>api<{templates:DistributionTemplate[]}>('/templates',{signal}),enabled:mode==='distribuisci'});
  if(!mode)return <Navigate to="/sposta/trasferisci" replace/>;
  const buckets=dashboard.data?.buckets??[];
  // "Usa per distribuire" opens the panel with the template already applied.
  const waitingTemplate=mode==='distribuisci'&&requestedTemplate!==null&&templates.isLoading;
  const initialTemplate=requestedTemplate?templates.data?.templates.find(template=>template.id===requestedTemplate):undefined;
  return <div className="flow move-money">
    <FlowHeader to="/" kind="close" title={<span className="flow-title">Sposta denaro</span>}/>
    <nav className="pills" aria-label="Tipo di operazione">{modes.map(item=><Link key={item.value} to={`/sposta/${item.value}`} replace className={item.value===mode?'on':''} aria-current={item.value===mode?'page':undefined}>{item.label}</Link>)}</nav>
    {dashboard.isLoading||waitingTemplate?<div className="skeleton card"/>:buckets.length===0?<div className="empty"><h3>Nessun bucket</h3><p>Crea un bucket dalla Home per iniziare.</p><Link className="btn sm" to="/">Vai alla Home</Link></div>
      :mode==='trasferisci'?<TransferPanel buckets={buckets} initialFrom={search.get('da')}/>
      :mode==='distribuisci'?<DistributionPanel buckets={buckets} initialTemplate={initialTemplate}/>
      :<RebalancePanel buckets={buckets}/>}
  </div>;
}

function useFinish(){
  const qc=useQueryClient();
  const goBack=useGoBack('/');
  return ()=>{refreshFinancialData(qc);goBack()};
}

/* ---------- Trasferisci ---------- */
export function TransferPanel({buckets,initialFrom}:{buckets:Bucket[];initialFrom?:string|null}){
  const {hidden}=useAmountPrivacy();
  const finish=useFinish();
  // Emptying a bucket before deleting it opens here with that bucket already chosen.
  const start=buckets.find(bucket=>bucket.id===initialFrom)??buckets[0];
  const [from,setFrom]=useState(start?.id??'');
  const [to,setTo]=useState(buckets.find(bucket=>bucket.id!==start?.id)?.id??'');
  const [amount,setAmount]=useState('');
  const [note,setNote]=useState('');
  const [picking,setPicking]=useState<'from'|'to'|null>(null);
  const [confirming,setConfirming]=useState(false);
  const [error,setError]=useState('');
  const key=useRef(newKey());
  const fromBucket=buckets.find(bucket=>bucket.id===from);
  const toBucket=buckets.find(bucket=>bucket.id===to);
  const cents=safeCents(amount);
  const fromBalance=BigInt(fromBucket?.balanceCents??'0');
  const toBalance=BigInt(toBucket?.balanceCents??'0');
  const mutation=useMutation({
    mutationFn:()=>api('/transfers',{method:'POST',body:JSON.stringify({fromBucketId:from,toBucketId:to,amountCents:cents.toString(),note:note.trim(),idempotencyKey:key.current})}),
    onSuccess:finish,
    onError:()=>setError('Trasferimento non riuscito. Controlla il saldo di origine.'),
  });
  function change(value:string){key.current=newKey();setAmount(value);setError('')}
  function share(part:bigint){change(centsToInput((fromBalance*part/100n).toString()))}
  function submit(event:FormEvent){
    event.preventDefault();
    if(!fromBucket||!toBucket||from===to){setError('Scegli due bucket diversi per il trasferimento.');return}
    if(cents<=0n)return;
    if(cents>fromBalance){setError('L’importo supera il saldo del bucket di origine.');return}
    if(protectedWithdrawals([{bucket:fromBucket,cents}]).length){setConfirming(true);return}
    mutation.mutate();
  }
  if(buckets.length<2)return <div className="empty"><h3>Serve un altro bucket</h3><p>Per trasferire denaro ti servono almeno due bucket.</p></div>;
  return <><form className="flow-body" onSubmit={submit}>
    <div className="transfer-ends">
      <button type="button" className="end-tile" onClick={()=>setPicking('from')} aria-label={`Da: ${fromBucket?.name??'scegli'}`}><span className="end-main"><span className="cap">Da</span><span className="end-name"><i className="dot" style={{background:fromBucket?.color}}/>{fromBucket?.name}</span></span><span className="mono end-preview"><span>{formatEuroCompact(fromBalance,hidden)}</span><span className={`end-after${cents>0n?' neg':''}`}>{formatEuroCompact(fromBalance-cents,hidden)}</span></span></button>
      <button type="button" className="end-tile" onClick={()=>setPicking('to')} aria-label={`A: ${toBucket?.name??'scegli'}`}><span className="end-main"><span className="cap">A</span><span className="end-name"><i className="dot" style={{background:toBucket?.color}}/>{toBucket?.name}</span></span><span className="mono end-preview"><span>{formatEuroCompact(toBalance,hidden)}</span><span className={`end-after${cents>0n?' pos':''}`}>{formatEuroCompact(toBalance+cents,hidden)}</span></span></button>
      <button type="button" className="swap" onClick={()=>{setFrom(to);setTo(from);key.current=newKey()}} aria-label="Inverti origine e destinazione"><ArrowUpDown aria-hidden="true"/></button>
    </div>
    <AmountEntry label="Importo" value={amount} onChange={change} autoFocus/>
    <div className="chip-center"><button type="button" className="chip mono" onClick={()=>share(25n)}>25%</button><button type="button" className="chip mono" onClick={()=>share(50n)}>50%</button><button type="button" className="chip mono" onClick={()=>share(100n)}>Tutto</button></div>
    <label className="pill-input"><PencilLine aria-hidden="true"/><input placeholder="Aggiungi una nota" aria-label="Nota" value={note} maxLength={300} onChange={event=>{key.current=newKey();setNote(event.currentTarget.value)}}/></label>
    <Keypad value={amount} onChange={change}/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <button className="btn" disabled={cents<=0n||mutation.isPending}>{mutation.isPending?'Trasferimento…':`Trasferisci ${formatEuro(cents,hidden)}`}</button>
    </div>
  </form>
  {confirming&&<WithdrawalConfirm withdrawals={protectedWithdrawals([{bucket:fromBucket,cents}])} verb="trasferire" confirmLabel="Sì, trasferisci" onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);mutation.mutate()}}/>}
  {picking&&<BucketPicker title={picking==='from'?'Da quale bucket':'Verso quale bucket'} buckets={buckets} selected={picking==='from'?from:to} disabledId={picking==='from'?to:from} onSelect={id=>{key.current=newKey();if(picking==='from')setFrom(id);else setTo(id)}} onClose={()=>setPicking(null)}/>}
  </>;
}

/* ---------- Distribuisci ---------- */
export function DistributionPanel({buckets,initialTemplate}:{buckets:Bucket[];initialTemplate?:DistributionTemplate}){
  const {hidden}=useAmountPrivacy();
  const qc=useQueryClient();
  const finish=useFinish();
  const [templateId,setTemplateId]=useState<string|null>(initialTemplate?.id??null);
  const [note,setNote]=useState(initialTemplate?`Template: ${initialTemplate.name}`:'');
  const [naming,setNaming]=useState(false);
  const [missing,setMissing]=useState<string[]>(()=>initialTemplate?unavailableBuckets(initialTemplate,buckets):[]);
  const [error,setError]=useState('');
  const key=useRef(newKey());
  const templates=useQuery({queryKey:['templates'],queryFn:({signal})=>api<{templates:DistributionTemplate[]}>('/templates',{signal})});
  const submitButton=useRef<HTMLButtonElement>(null);
  const split=useSplit({
    targets:buckets,hidden,submitButton,
    initial:initialTemplate&&{
      total:initialTemplate.mode==='fixed'?centsToInput(templateTotalCents(initialTemplate).toString()):'',
      mode:initialTemplate.mode,values:templateInputs(initialTemplate),remainderId:templateRemainder(initialTemplate),
    },
    onTouch:()=>{key.current=newKey();setError('')},
    onEdit:()=>setTemplateId(null),
    onMode:()=>setMissing([]),
  });
  const {mode,totalCents,remaining,percentagePoints,rows}=split;
  const entries=split.entries.map(entry=>({bucketId:entry.id,amountCents:entry.cents.toString()}));
  const mutation=useMutation({
    mutationFn:()=>api('/distributions',{method:'POST',body:JSON.stringify({totalCents:totalCents.toString(),entries,note:note.trim(),idempotencyKey:key.current})}),
    onSuccess:finish,
    onError:()=>setError('Distribuzione non riuscita. Riprova.'),
  });

  function applyTemplate(template:DistributionTemplate){
    const fixed=template.mode!=='percentage';
    split.load({
      mode:fixed?'fixed':'percentage',remainderId:templateRemainder(template),
      values:Object.fromEntries(template.items.map(item=>[item.bucketId,fixed?centsToInput(item.amountCents??'0'):basisPointsToInput(item.percentageBasisPoints??0)])),
      ...(fixed&&{total:centsToInput(templateTotalCents(template).toString())}),
    });
    setTemplateId(template.id);
    setNote(`Template: ${template.name}`);
    setMissing(unavailableBuckets(template,buckets));
  }
  async function saveTemplate(name:string){
    const items=mode==='fixed'?entries:rows.filter(row=>row.basisPoints>0).map(row=>({bucketId:row.target.id,percentageBasisPoints:row.basisPoints,...(row.target.id===split.remainderTargetId&&{receivesRemainder:true})}));
    await api('/templates',{method:'POST',body:JSON.stringify({name,mode,items})});
    void qc.invalidateQueries({queryKey:['templates']});
    setNaming(false);
  }
  function submit(event:FormEvent){
    event.preventDefault();
    if(totalCents<=0n){setError('Inserisci il totale da distribuire.');return}
    if(remaining>0n){setError(`Restano ancora ${formatEuro(remaining,hidden)} da distribuire.`);return}
    if(remaining<0n){setError(`Hai superato il totale di ${formatEuro(-remaining,hidden)}.`);return}
    mutation.mutate();
  }
  // A percentage template needs the shares to total 100%, as the server checks.
  const canSaveTemplate=mode==='fixed'?entries.length>0:percentagePoints===10000;

  return <><form className="flow-body" onSubmit={submit} onKeyDown={event=>{if(event.key==='Escape')split.setChoosing(false)}}>
    <SplitTotal split={split} label="Totale in entrata" inputLabel="Totale da distribuire"/>
    <div className="chip-row" aria-label="Template">
      {(templates.data?.templates??[]).map(template=><button type="button" key={template.id} className="chip lime" aria-pressed={template.id===templateId} onClick={()=>applyTemplate(template)}>{template.name}</button>)}
      <button type="button" className="chip" onClick={()=>setNaming(true)} disabled={!canSaveTemplate}>+ Template</button>
    </div>
    {missing.length>0&&<p className="notice est" role="status"><TriangleAlert aria-hidden="true"/>Il template include {missing.length===1?'un bucket non più attivo':'bucket non più attivi'} ({missing.join(', ')}): la sua quota non è stata applicata. Riparti la percentuale tra gli altri.</p>}
    <SplitShares split={split} choosePrompt="Scegli il bucket"/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <button ref={submitButton} className="btn" disabled={!split.complete||mutation.isPending}>{mutation.isPending?'Distribuzione…':`Distribuisci ${formatEuro(totalCents,hidden)}`}</button>
    </div>
  </form>
  {naming&&<TextInputModal title="Salva template" label="Nome del template" submitLabel="Salva" onSubmit={saveTemplate} onClose={()=>setNaming(false)}/>}
  </>;
}

/* ---------- Ribilancia ---------- */
export function RebalancePanel({buckets}:{buckets:Bucket[]}){
  const {hidden}=useAmountPrivacy();
  const finish=useFinish();
  const [selectedIds,setSelectedIds]=useState<string[]>([]);
  const [real,setReal]=useState('');
  const [confirming,setConfirming]=useState(false);
  const [error,setError]=useState('');
  const key=useRef(newKey());
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}));
  const byId=useMemo(()=>new Map(buckets.map(bucket=>[bucket.id,bucket])),[buckets]);
  const selected=selectedIds.flatMap(id=>{const bucket=byId.get(id);return bucket?[bucket]:[]});
  const others=buckets.filter(bucket=>!selectedIds.includes(bucket.id));
  const appTotal=selected.reduce((sum,bucket)=>sum+BigInt(bucket.balanceCents),0n);
  const hasReal=real.trim().length>0;
  const target=safeCents(real);
  const difference=hasReal&&selected.length?target-appTotal:0n;
  const aligned=selected.length>0&&hasReal&&difference===0n;
  // A credit goes entirely to the first bucket; a reduction drains them in order.
  let remaining=-difference;
  const preview=difference>0n
    ?selected.map((bucket,index)=>{const change=index===0?difference:0n;return {bucket,change,next:BigInt(bucket.balanceCents)+change}})
    :selected.map(bucket=>{const balance=BigInt(bucket.balanceCents);const reduction=remaining<balance?remaining:balance;remaining-=reduction;return {bucket,change:-reduction,next:balance-reduction}});
  const valid=selected.length>0&&hasReal&&!aligned;
  const mutation=useMutation({
    mutationFn:()=>api('/rebalances',{method:'POST',body:JSON.stringify({bucketIds:selectedIds,targetTotalCents:target.toString(),idempotencyKey:key.current})}),
    onSuccess:finish,
    onError:()=>setError(difference>0n?'Accredito non riuscito. Riprova.':'Sottrazione non riuscita. Riprova.'),
  });
  function toggle(id:string){key.current=newKey();setError('');setSelectedIds(current=>current.includes(id)?current.filter(item=>item!==id):[...current,id])}
  function finishDrag(event:DragEndEvent){
    if(!event.over||event.active.id===event.over.id)return;
    setSelectedIds(current=>{const from=current.indexOf(String(event.active.id));const to=current.indexOf(String(event.over!.id));return from>=0&&to>=0?arrayMove(current,from,to):current});
    key.current=newKey();
  }
  function submit(event:FormEvent){
    event.preventDefault();
    if(!selected.length){setError('Seleziona almeno un bucket.');return}
    if(!hasReal){setError('Inserisci il totale reale.');return}
    if(aligned)return;
    if(protectedWithdrawals(preview.map(item=>({bucket:item.bucket,cents:-item.change}))).length){setConfirming(true);return}
    mutation.mutate();
  }
  const changes=preview.filter(item=>item.change!==0n);

  return <><form className="flow-body" onSubmit={submit}>
    <div className="rebalance-totals">
      <div className="tile"><div className="cap">Nell’app</div><div className="mono rebalance-figure">{formatEuro(appTotal,hidden)}</div></div>
      <label className="tile rebalance-real"><span className="cap">Sul conto</span><span className="rebalance-input"><span className="mono">€</span><input className="mono" aria-label="Totale reale" inputMode="decimal" placeholder="0,00" value={real} onChange={event=>{setReal(sanitizeDecimalInput(event.currentTarget.value));key.current=newKey();setError('')}}/></span></label>
    </div>
    <div className="chip-center">{selected.length>0&&hasReal?<span className={aligned?'chip mono':'lime-chip'}>{aligned?'Totale già allineato':`Differenza ${formatEuro(difference,hidden,{sign:true})}`}</span>:<span className="mono mu rebalance-hint">Scegli i bucket e inserisci il saldo reale</span>}</div>
    <div className="row-between section-row"><span className="cap">Ordine di utilizzo</span><span className="mu small">Trascina per riordinare</span></div>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={finishDrag}>
      <SortableContext items={selectedIds} strategy={verticalListSortingStrategy}>
        <div className="rebalance-list">{selected.map((bucket,index)=><RebalanceRow key={bucket.id} bucket={bucket} order={index+1} hidden={hidden} onToggle={toggle} sortable/>)}{others.map(bucket=><RebalanceRow key={bucket.id} bucket={bucket} order={0} hidden={hidden} onToggle={toggle}/>)}</div>
      </SortableContext>
    </DndContext>
    {selected.length>0&&hasReal&&<section className="tile rebalance-result" aria-label="Anteprima ribilanciamento"><span className="cap">Risultato</span>{changes.length===0?<p className="mono mu">Nessuna variazione</p>:changes.map(({bucket,change,next})=><div key={bucket.id} className="rebalance-result-row"><span className="rebalance-result-name"><span>{bucket.name}</span><small className={`mono ${change>0n?'pos':'neg'}`}>{formatEuro(change,hidden,{sign:true})}</small></span><span className="mono rebalance-result-values" aria-label={`Da ${formatEuro(bucket.balanceCents,hidden)} a ${formatEuro(next,hidden)}`}><span className="mu">{formatEuro(bucket.balanceCents,hidden)}</span><span className="mu" aria-hidden="true">→</span><span className={change>0n?'pos':'neg'}>{formatEuro(next,hidden)}</span></span></div>)}</section>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="flow-spacer"/>
    <div className="flow-foot">
      <p className="flow-note">Nessuna modifica finché non confermi</p>
      <button className="btn" disabled={!valid||mutation.isPending}>{mutation.isPending?'Ribilanciamento…':aligned?'Totale già allineato':'Ribilancia'}</button>
    </div>
  </form>
  {confirming&&<WithdrawalConfirm withdrawals={protectedWithdrawals(preview.map(item=>({bucket:item.bucket,cents:-item.change})))} confirmLabel="Sì, ribilancia" onCancel={()=>setConfirming(false)} onConfirm={()=>{setConfirming(false);mutation.mutate()}}/>}
  </>;
}

function RebalanceRow({bucket,order,hidden,onToggle,sortable}:{bucket:Bucket;order:number;hidden:boolean;onToggle:(id:string)=>void;sortable?:boolean}){
  const {attributes,listeners,setNodeRef,setActivatorNodeRef,transform,transition}=useSortable({id:bucket.id,disabled:!sortable});
  const style:CSSProperties=sortable?{transform:CSS.Transform.toString(transform),transition}:{};
  const selected=order>0;
  return <div ref={sortable?setNodeRef:undefined} className={`rebalance-row${selected?'':' off'}`} style={style}>
    <button type="button" className="rebalance-toggle" onClick={()=>onToggle(bucket.id)} aria-pressed={selected} aria-label={selected?`${bucket.name}, ordine ${order}`:`Seleziona ${bucket.name}`}>
      <span className={`order-chip mono${selected?' on':''}`}>{selected?order:'—'}</span>
      <i className="dot" style={{background:bucket.color}}/>
      <span className="rebalance-name">{bucket.name}</span>
      <span className="mono mu">{formatEuro(bucket.balanceCents,hidden)}</span>
    </button>
    {sortable?<button type="button" className="rebalance-grip" ref={setActivatorNodeRef} style={{touchAction:'none'}} {...attributes} {...listeners} aria-label={`Trascina ${bucket.name} per cambiare ordine`}><GripVertical aria-hidden="true"/></button>:<span className="rebalance-grip" aria-hidden="true"><GripVertical/></span>}
  </div>;
}

