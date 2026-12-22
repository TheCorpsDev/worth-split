import { formatEuro } from '../lib/money';
import { SelectControl } from './SelectControl';

/**
 * Which bucket takes the cents a percentage split leaves over. Without it the
 * parts would not add up to the amount, so the choice only matters for a few cents.
 */
export function RemainderPicker({buckets,value,onChange,remainderCents,hidden=false}:{buckets:{id:string;name:string;color:string}[];value:string|null;onChange:(id:string)=>void;remainderCents?:bigint;hidden?:boolean}){
  if(buckets.length<2||!value)return null;
  return <div className="remainder-pick">
    <span className="remainder-text"><strong>Avanzo di centesimi</strong><small>{remainderCents&&remainderCents>0n?`${formatEuro(remainderCents,hidden)} da arrotondamento vanno qui`:'Se la divisione non è esatta, i centesimi in più vanno qui'}</small></span>
    <SelectControl value={value} onChange={onChange} ariaLabel="Bucket che riceve i centesimi di arrotondamento" options={buckets.map(bucket=>({value:bucket.id,label:bucket.name,color:bucket.color}))}/>
  </div>;
}
