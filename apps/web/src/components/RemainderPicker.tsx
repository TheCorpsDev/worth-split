import { formatEuro } from '../lib/money';
import { SelectControl } from './SelectControl';
import { components as t } from '../i18n/components';

/**
 * Which bucket takes the cents a percentage split leaves over. Without it the
 * parts would not add up to the amount, so the choice only matters for a few cents.
 */
export function RemainderPicker({buckets,value,onChange,remainderCents,hidden=false}:{buckets:{id:string;name:string;color:string}[];value:string|null;onChange:(id:string)=>void;remainderCents?:bigint;hidden?:boolean}){
  if(buckets.length<2||!value)return null;
  return <div className="remainder-pick">
    <span className="remainder-text"><strong>{t.remainder}</strong><small>{remainderCents&&remainderCents>0n?t.remainderHere(formatEuro(remainderCents,hidden)):t.remainderHint}</small></span>
    <SelectControl value={value} onChange={onChange} ariaLabel={t.remainderLabel} options={buckets.map(bucket=>({value:bucket.id,label:bucket.name,color:bucket.color}))}/>
  </div>;
}
