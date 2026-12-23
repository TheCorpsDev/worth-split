import { formatEuro,sanitizeDecimalInput,sanitizePercentageInput,shownDecimal } from '../lib/money';
import { formatBasisPoints } from '../lib/templates';
import type { Split } from '../lib/useSplit';
import { Money } from './Money';
import { RemainderPicker } from './RemainderPicker';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

/** The amount to divide, with the choice between percent and euro. */
export function SplitTotal({split,label,inputLabel}:{split:Split;label:string;inputLabel:string}){
  return <div className="dist-total">
    <label className="dist-total-amount"><span className="cap">{label}</span><span aria-hidden="true"><Money className="mono dist-total-value" cents={split.totalCents}/></span><input aria-label={inputLabel} inputMode="decimal" autoComplete="off" value={shownDecimal(split.total)} onChange={event=>split.setTotal(event.currentTarget.value)}/></label>
    <div className="pills mono-pills" role="group" aria-label={t.splitMode}><button type="button" aria-pressed={split.mode==='percentage'} onClick={()=>split.changeMode('percentage')}>%</button><button type="button" aria-pressed={split.mode==='fixed'} onClick={()=>split.changeMode('fixed')}>€</button></div>
  </div>;
}

/** Bar, one row per target and what is left, which can be given to one of them. */
export function SplitShares({split,choosePrompt}:{split:Split;choosePrompt:string}){
  const {rows,mode,values,remaining,rest,choosing,hidden}=split;
  return <>
    <div className="stack-bar" role="img" aria-label={t.splitAssigned(formatBasisPoints(Math.round(split.assignedPoints*100)))}>{rows.filter(row=>row.cents>0n).map(row=><span key={row.target.id} style={{flex:Number(row.cents),background:row.target.color}}/>)}{remaining>0n&&<span className="rest" style={{flex:Number(remaining)}}/>}</div>
    {mode==='percentage'&&<RemainderPicker buckets={rows.filter(row=>row.basisPoints>0).map(row=>row.target)} value={split.remainderTargetId} onChange={split.setRemainder} remainderCents={split.remainderCents} hidden={hidden}/>}
    <div className="dist-rows">{rows.map(row=>choosing?<button type="button" key={row.target.id} className="dist-row choosable" onClick={()=>split.assignRest(row)} aria-label={t.splitGive(rest??'',row.target.name)}>
      <i className="dot" style={{background:row.target.color}}/>{row.target.logo}
      <span className="dist-name">{row.target.name}</span>
      {mode==='percentage'
        ?<><span className="dist-field mono"><span className="dist-fixed">{shownDecimal(values[row.target.id]||'0')}</span>%</span><span className="mono dist-value">{formatEuro(row.cents,hidden)}</span></>
        :<><span className="mono dist-pct">{formatBasisPoints(row.basisPoints)}</span><span className="dist-field mono wide">€<span className="dist-fixed">{shownDecimal(values[row.target.id]||'0,00')}</span></span></>}
    </button>:<label key={row.target.id} className={`dist-row${row.cents>0n?'':' zero'}`}>
      <i className="dot" style={{background:row.target.color}}/>{row.target.logo}
      <span className="dist-name">{row.target.name}</span>
      {mode==='percentage'
        ?<><span className="dist-field mono"><input aria-label={t.percentFor(row.target.name)} inputMode="decimal" placeholder="0" value={shownDecimal(values[row.target.id]??'')} onChange={event=>split.setValue(row.target.id,sanitizePercentageInput(event.currentTarget.value))} onBlur={event=>split.normalize(row.target.id,event.target.value)}/>%</span><span className="mono dist-value">{formatEuro(row.cents,hidden)}</span></>
        :<><span className="mono dist-pct">{formatBasisPoints(row.basisPoints)}</span><span className="dist-field mono wide">€<input aria-label={t.amountFor(row.target.name)} inputMode="decimal" placeholder={shownDecimal('0,00')} value={shownDecimal(values[row.target.id]??'')} onChange={event=>split.setValue(row.target.id,sanitizeDecimalInput(event.currentTarget.value))}/></span></>}
    </label>)}</div>
    <div className="row-between mono dist-foot"><span className={choosing?undefined:'mu'} role={choosing?'status':undefined}>{choosing?choosePrompt:t.assigned(formatBasisPoints(mode==='percentage'?split.percentagePoints:Math.round(split.assignedPoints*100)))}</span>{rest?<button type="button" className={`dist-assign${choosing?' cancel':''}`} onClick={()=>split.setChoosing(value=>!value)}>{choosing?common.cancel:t.assign(rest)}</button>:<span className={remaining===0n&&split.totalCents>0n?'pos':remaining<0n?'neg':'mu'}>{remaining<0n?t.splitOver(formatEuro(-remaining,hidden)):t.splitLeft(formatEuro(remaining,hidden))}</span>}</div>
  </>;
}
