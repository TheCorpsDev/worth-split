import { describe,expect,it } from 'vitest';
import type { TrendBucket,TrendMonth } from '../types';
import { composition,institutionColors } from './composition';

const bucket=(id:string,balanceCents:string,extra:Partial<TrendBucket>={}):TrendBucket=>({id,name:id,type:'saving',color:'#112233',includeInTotal:true,inTrends:true,institution:null,balanceCents,...extra});
const month=(name:string,buckets:TrendBucket[]):TrendMonth=>({month:name,totalCents:'0',buckets});
const now=month('2026-12',[
  bucket('Conto','300000',{type:'spending',institution:'Fineco'}),
  bucket('ETF','100000',{type:'investment',institution:'Fineco'}),
  bucket('Libretto','500000',{institution:'Poste Italiane'}),
  bucket('Contanti','100000',{type:'cash'}),
  bucket('Fuori totale','900000',{institution:'Fineco',includeInTotal:false}),
]);
const before=month('2026-11',[bucket('Conto','250000'),bucket('Libretto','520000'),bucket('Fuori totale','1')]);
const colors=institutionColors(now.buckets);
const brief=(grouping:'bucket'|'institution'|'type')=>composition(now,before,grouping,colors).map(({name,balance,share,delta})=>[name,balance,share,delta]);

describe('composition',()=>{
  it('adds up the buckets of an institution, leaving out those excluded from the total',()=>{
    // ETF did not exist in November: it counts entirely as growth of Fineco.
    expect(brief('institution')).toEqual([['Poste Italiane',500000n,50,-20000n],['Fineco',400000n,40,150000n],['Senza istituto',100000n,10,null]]);
  });
  it('groups by type and by single bucket',()=>{
    expect(brief('type').map(([name])=>name)).toEqual(['Risparmio','Spese','Investimento','Contanti']);
    expect(brief('bucket').map(([name])=>name)).toEqual(['Libretto','Conto','ETF','Contanti']);
  });
  it('gives every grouping the same total and the same change',()=>{
    const sums=(['bucket','institution','type'] as const).map(grouping=>composition(now,before,grouping,colors).reduce((sum,item)=>sum+item.balance,0n));
    expect(sums).toEqual([1000000n,1000000n,1000000n]);
    // A group that is new this month counts with its whole balance: 1.000.000 now, 770.000 the month before.
    const changes=(['bucket','institution','type'] as const).map(grouping=>composition(now,before,grouping,colors).reduce((sum,item)=>sum+(item.delta??item.balance),0n));
    expect(changes).toEqual([230000n,230000n,230000n]);
  });
  it('keeps the colour of an institution whatever the month, and grey for the ones without',()=>{
    const reversed=composition(month('2026-10',[bucket('Conto','900000',{institution:'Fineco'}),bucket('Libretto','1',{institution:'Poste Italiane'})]),undefined,'institution',colors);
    expect(reversed.map(item=>[item.name,item.color])).toEqual([['Fineco','var(--chart-1)'],['Poste Italiane','var(--chart-2)']]);
    expect(composition(now,before,'institution',colors)[2]!.color).toBe('var(--chart-rest)');
    const many=institutionColors(Array.from({length:9},(_,index)=>({institution:`Banca ${index}`})));
    expect([many.get('Banca 6'),many.get('Banca 7')]).toEqual(['var(--chart-7)','var(--chart-rest)']);
  });
  it('does not mix up an institution with the group without one, or keep precision only for small sums',()=>{
    const named=month('2026-12',[bucket('a','9007199254740993',{institution:'none'}),bucket('b','1')]);
    expect(composition(named,undefined,'institution',new Map()).map(item=>item.balance)).toEqual([9007199254740993n,1n]);
    expect(composition(month('2026-12',[bucket('a','0')]),undefined,'type',new Map())[0]!.share).toBe(0);
  });
});
