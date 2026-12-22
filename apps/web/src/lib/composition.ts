import type { BucketType,TrendBucket,TrendMonth } from '../types';
import { bucketTypeLabels } from './bucketTypes';

export type Grouping='bucket'|'institution'|'type';
export const groupings:{value:Grouping;label:string}[]=[{value:'bucket',label:'Bucket'},{value:'institution',label:'Istituto'},{value:'type',label:'Tipo'}];
export const NO_INSTITUTION='Senza istituto';

export type CompositionItem={key:string;name:string;color:string;balance:bigint;share:number;/** Change since the previous month; null when nothing of the group existed then. */delta:bigint|null};

// Chart colours are fixed steps chosen for each theme (foundation.css). The bucket
// type colours are not used here: side by side, pension and cash look the same.
const CHART_COLORS=7;
const typeSlots:Record<BucketType,number>={investment:1,spending:2,pension:3,other:4,goal:5,cash:6,saving:7};
const slotColor=(slot:number)=>slot>=1&&slot<=CHART_COLORS?`var(--chart-${slot})`:'var(--chart-rest)';

/** Colour of each institution, by name: it does not change with the month shown or with the amounts. Past the last colour they are grey. */
export function institutionColors(buckets:Pick<TrendBucket,'institution'>[]):Map<string,string>{
  const names=[...new Set(buckets.map(bucket=>bucket.institution).filter((name):name is string=>Boolean(name)))].sort((a,b)=>a.localeCompare(b,'it'));
  return new Map(names.map((name,index)=>[name,slotColor(index+1)]));
}

/**
 * How the total of a month splits by bucket, institution or type, largest first.
 * Only the buckets that count in the total are considered; past months use the
 * institution and type each bucket has today, the only ones stored.
 */
export function composition(month:TrendMonth,previous:TrendMonth|undefined,grouping:Grouping,colors:Map<string,string>):CompositionItem[]{
  const before=new Map(previous?.buckets.map(bucket=>[bucket.id,BigInt(bucket.balanceCents)])??[]);
  const describe=(bucket:TrendBucket)=>{
    if(grouping==='type')return {key:bucket.type,name:bucketTypeLabels[bucket.type],color:slotColor(typeSlots[bucket.type])};
    if(grouping==='institution')return bucket.institution
      ?{key:`institution:${bucket.institution}`,name:bucket.institution,color:colors.get(bucket.institution)??slotColor(0)}
      :{key:'none',name:NO_INSTITUTION,color:slotColor(0)};
    return {key:bucket.id,name:bucket.name,color:bucket.color};
  };
  const groups=new Map<string,{key:string;name:string;color:string;balance:bigint;before:bigint|null}>();
  let total=0n;
  for(const bucket of month.buckets){
    if(!bucket.includeInTotal)continue;
    const info=describe(bucket);
    const group=groups.get(info.key)??{...info,balance:0n,before:null};
    const balance=BigInt(bucket.balanceCents);
    const past=before.get(bucket.id);
    group.balance+=balance;
    if(past!==undefined)group.before=(group.before??0n)+past;
    total+=balance;
    groups.set(info.key,group);
  }
  return [...groups.values()].map(({before:past,...group})=>({
    ...group,
    share:total>0n?Number(group.balance*1000n/total)/10:0,
    delta:past===null?null:group.balance-past,
  })).sort((a,b)=>b.balance>a.balance?1:b.balance<a.balance?-1:0);
}
