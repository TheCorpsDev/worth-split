import { labels } from '../i18n/labels';
import { numberFormat } from './language';
import { centsToInput } from './money';
import type { Bucket } from '../types';

export type TemplateMode='fixed'|'percentage';
export type DistributionTemplate={id:string;name:string;mode:TemplateMode;items:{bucketId:string;bucketName?:string;amountCents:string|null;percentageBasisPoints:number|null;/** The item that takes the cents left over by rounding (percentage templates). */receivesRemainder?:boolean;sortOrder?:number}[]};

export const percentageToBasisPoints=(value:string)=>{const match=value.trim().replace('.',',').match(/^(\d+)(?:,(\d{1,2}))?$/);return match?Number(match[1])*100+Number((match[2]??'').padEnd(2,'0')):0};
export const basisPointsToInput=(value:number)=>value%100===0?`${value/100}`:`${Math.floor(value/100)},${String(value%100).padStart(2,'0')}`;
const percentage=numberFormat({maximumFractionDigits:2});
export const formatBasisPoints=(value:number)=>`${percentage.format(value/100)}%`;

/** Coloured weights of a template, in item order, for its share bar. */
export function templateShares(template:DistributionTemplate,buckets:Bucket[]){
  const byId=new Map(buckets.map(bucket=>[bucket.id,bucket]));
  return template.items.map(item=>{
    const bucket=byId.get(item.bucketId);
    return {bucketId:item.bucketId,name:bucket?.name??item.bucketName??labels.grouping.bucket,color:bucket?.color??'var(--mu)',weight:template.mode==='percentage'?item.percentageBasisPoints??0:Number(BigInt(item.amountCents??'0')),amountCents:item.amountCents,basisPoints:item.percentageBasisPoints};
  }).filter(share=>share.weight>0);
}

export function templateTotalCents(template:DistributionTemplate){
  return template.items.reduce((sum,item)=>sum+BigInt(item.amountCents??'0'),0n);
}

/** Input values (per bucket) that reproduce a saved template in an editor. */
export function templateInputs(template:DistributionTemplate){
  return Object.fromEntries(template.items.map(item=>[item.bucketId,template.mode==='fixed'?centsToInput(item.amountCents??'0'):basisPointsToInput(item.percentageBasisPoints??0)]));
}

export type PercentageShare={id:string;basisPoints:number};
export const TOTAL_BASIS_POINTS=10000;

/** The bucket that takes the cents left over by rounding: the chosen one if it has a share, else the first one that has. */
export function remainderTarget(shares:PercentageShare[],chosenId?:string|null){
  const withShare=shares.filter(share=>share.basisPoints>0);
  return withShare.find(share=>share.id===chosenId)?.id??withShare[0]?.id??null;
}

/**
 * Splits an amount in whole cents by percentage. Each share is rounded down, and
 * when the percentages total 100% the cents left over go to the remainder bucket,
 * so the parts always add up to the amount. Below 100% nothing is added: the rest
 * is still to be assigned. All maths in bigint: money never becomes a number.
 */
export function splitByPercentage(totalCents:bigint,shares:PercentageShare[],chosenRemainderId?:string|null){
  const parts=new Map<string,bigint>(shares.map(share=>[share.id,totalCents*BigInt(share.basisPoints)/BigInt(TOTAL_BASIS_POINTS)]));
  const points=shares.reduce((sum,share)=>sum+share.basisPoints,0);
  const target=remainderTarget(shares,chosenRemainderId);
  if(points===TOTAL_BASIS_POINTS&&target){
    const assigned=[...parts.values()].reduce((sum,value)=>sum+value,0n);
    parts.set(target,parts.get(target)!+(totalCents-assigned));
  }
  return parts;
}

/** Names of template buckets that can no longer take part (archived or deleted since the template was saved). */
export function unavailableBuckets(template:DistributionTemplate,buckets:Pick<Bucket,'id'>[]){
  const active=new Set(buckets.map(bucket=>bucket.id));
  return template.items.filter(item=>!active.has(item.bucketId)).map(item=>item.bucketName??labels.grouping.bucket);
}

/** The bucket a template gives the cents left over by rounding, if it names one. */
export const templateRemainder=(template:DistributionTemplate)=>template.items.find(item=>item.receivesRemainder)?.bucketId??null;
