import { useMemo,useState,type ReactNode,type RefObject } from 'react';
import { centsToInput,formatEuro,normalizePercentageInput,safeCents,sanitizeDecimalInput } from './money';
import { basisPointsToInput,formatBasisPoints,percentageToBasisPoints,remainderTarget,splitByPercentage,type TemplateMode } from './templates';

export type SplitTarget={id:string;name:string;color:string;logo?:ReactNode};
type Initial={total?:string;mode?:TemplateMode;values?:Record<string,string>;remainderId?:string|null};

/**
 * An amount divided among several targets, in euro or in percent. Shared by the
 * salary distribution and by the purchase of securities, so both work the same.
 * onTouch runs at every change, onEdit when the user changes a share or the mode by
 * hand, onMode when the mode changes.
 */
export function useSplit({targets,initial,hidden,submitButton,onTouch,onEdit,onMode}:{targets:SplitTarget[];initial?:Initial;hidden:boolean;submitButton:RefObject<HTMLButtonElement|null>;onTouch:()=>void;onEdit?:()=>void;onMode?:()=>void}){
  const [total,setTotalInput]=useState(initial?.total??'');
  const [mode,setMode]=useState<TemplateMode>(initial?.mode??'fixed');
  const [values,setValues]=useState<Record<string,string>>(initial?.values??{});
  const [remainderId,setRemainderId]=useState<string|null>(initial?.remainderId??null);
  // Choosing which target takes everything still to be assigned.
  const [choosing,setChoosing]=useState(false);
  const totalCents=safeCents(total);
  const rows=useMemo(()=>{
    if(mode==='fixed')return targets.map(target=>{const cents=safeCents(values[target.id]??'');return {target,cents,basisPoints:totalCents>0n?Number((cents*20000n+totalCents)/(totalCents*2n)):0}});
    // Percentages: each share is rounded down and the cents left over go to the remainder target.
    const shares=targets.map(target=>({target,basisPoints:percentageToBasisPoints(values[target.id]??'')}));
    const parts=splitByPercentage(totalCents,shares.map(item=>({id:item.target.id,basisPoints:item.basisPoints})),remainderId);
    return shares.map(item=>({...item,cents:parts.get(item.target.id)??0n}));
  },[targets,mode,remainderId,totalCents,values]);
  const percentagePoints=mode==='percentage'?rows.reduce((sum,row)=>sum+row.basisPoints,0):0;
  const remainderTargetId=mode==='percentage'?remainderTarget(rows.map(row=>({id:row.target.id,basisPoints:row.basisPoints})),remainderId):null;
  // What rounding left over: the remainder target's part beyond its own share.
  const remainderRow=rows.find(row=>row.target.id===remainderTargetId);
  const remainderCents=remainderRow&&percentagePoints===10000?remainderRow.cents-totalCents*BigInt(remainderRow.basisPoints)/10000n:0n;
  const distributed=rows.reduce((sum,row)=>sum+row.cents,0n);
  const remaining=totalCents-distributed;
  const assignedPoints=totalCents>0n?Number(distributed*10000n/totalCents)/100:0;
  const missingPoints=10000-percentagePoints;
  const rest=mode==='percentage'
    ?missingPoints>0&&(totalCents>0n||percentagePoints>0)?formatBasisPoints(missingPoints):null
    :remaining>0n?formatEuro(remaining,hidden):null;

  function touch(){setChoosing(false);onTouch()}
  function setTotal(value:string){setTotalInput(sanitizeDecimalInput(value));touch()}
  function setValue(id:string,value:string){setValues(current=>({...current,[id]:value}));onEdit?.();touch()}
  /** Adds what is left to the target, on top of what it already has. */
  function assignRest(row:(typeof rows)[number]){
    setValue(row.target.id,mode==='percentage'?normalizePercentageInput(basisPointsToInput(row.basisPoints+missingPoints)):centsToInput((row.cents+remaining).toString()));
    // The row pressed is no longer a button: the next step is to confirm.
    requestAnimationFrame(()=>submitButton.current?.focus({preventScroll:true}));
  }
  function changeMode(next:TemplateMode){
    if(next===mode)return;
    // From % to €, what the preview shows becomes the amounts, ready to be touched up.
    const converted=mode==='percentage'&&next==='fixed'&&totalCents>0n&&percentagePoints>0;
    setValues(converted?Object.fromEntries(rows.filter(row=>row.cents>0n).map(row=>[row.target.id,centsToInput(row.cents.toString())])):{});
    setMode(next);setRemainderId(null);onEdit?.();onMode?.();touch();
  }
  function normalize(id:string,value:string){setValues(current=>({...current,[id]:normalizePercentageInput(value)}))}
  /** Replaces the whole split, as when a template is applied. */
  function load(next:{mode:TemplateMode;values:Record<string,string>;remainderId:string|null;total?:string}){
    setMode(next.mode);setValues(next.values);setRemainderId(next.remainderId);
    if(next.total!==undefined)setTotalInput(next.total);
    touch();
  }
  return {
    total,totalCents,setTotal,mode,changeMode,values,setValue,normalize,rows,load,hidden,
    entries:rows.filter(row=>row.cents>0n).map(row=>({id:row.target.id,cents:row.cents})),
    percentagePoints,assignedPoints,remaining,rest,complete:totalCents>0n&&remaining===0n,
    remainderTargetId,remainderCents,setRemainder:(id:string)=>{setRemainderId(id);touch()},
    choosing,setChoosing,assignRest,
  };
}
export type Split=ReturnType<typeof useSplit>;
