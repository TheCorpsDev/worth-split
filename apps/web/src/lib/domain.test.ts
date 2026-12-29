import { describe,expect,it } from 'vitest';
import type { PlannedExpense,TrendMonth } from '../types';
import { composition,type Grouping } from './composition';
import cases from './domainCases.json';
import { goalProgress } from './goal';
import { holdingGain } from './holdings';
import { marketView } from './marketValue';
import { pendingAmount,plannedSummary } from './planned';
import { splitByPercentage,unavailableBuckets } from './templates';
import { protectedWithdrawals } from './withdrawal';

// The API has its own copy of these rules, for the reads outside the app: its test
// (apps/api/test/domain.test.ts) runs the same cases. Changing a rule means changing both.
const plain=(value:unknown)=>JSON.parse(JSON.stringify(value,(_key,item)=>typeof item==='bigint'?item.toString():item));
const localDay=(day:string)=>{const [year,month,date]=day.split('-').map(Number);return new Date(year!,month!-1,date)};

describe('rules shared with the API',()=>{
  it.each(cases.goal)('goal $balanceCents of $targetCents by $goalDate, on $today',item=>{
    expect(plain(goalProgress(item.balanceCents,item.targetCents,item.goalDate,localDay(item.today)))).toEqual(item.expected);
  });
  it.each(cases.marketValue)('market value with $balanceCents paid in',item=>{
    expect(plain(marketView(item))).toEqual(item.expected);
  });
  it.each(cases.holding)('gain of a security worth $holding.valueCents',({holding,expected})=>{
    const gain=holdingGain(holding);
    expect(plain(gain&&{gainCents:gain.gainCents,gainTenths:gain.tenths})).toEqual(expected);
  });
  it.each(cases.planned)('planned expenses of a month against $totalCents',item=>{
    const expenses=item.expenses as unknown as PlannedExpense[];
    const {pending,actual}=plannedSummary(expenses);
    expect(plain({pendingCents:pending,actualCents:actual,leftCents:BigInt(item.totalCents)-pending})).toEqual(item.expected);
    expect(plain(expenses.map(pendingAmount))).toEqual(item.pendingEach);
  });
  it.each(cases.composition)('composition by $grouping',item=>{
    const month=(buckets:unknown)=>({month:'2026-12',totalCents:'0',buckets}) as TrendMonth;
    expect(plain(composition(month(item.month),month(item.previous),item.grouping as Grouping,new Map()).map(row=>[row.key,row.balance,row.share,row.delta]))).toEqual(item.expected);
  });
  it.each(cases.split)('split of $totalCents',item=>{
    const shares=(item.shares as [string,number][]).map(([id,basisPoints])=>({id,basisPoints}));
    expect(plain([...splitByPercentage(BigInt(item.totalCents),shares,item.remainder).values()])).toEqual(item.expected);
  });
  it.each(cases.withdrawal)('protected buckets losing money',item=>{
    const losses=(item.losses as [string,boolean,string][]).map(([name,withdrawalProtected,cents])=>({bucket:{name,withdrawalProtected},cents:BigInt(cents)}));
    expect(plain(protectedWithdrawals(losses).map(({name,cents})=>[name,cents]))).toEqual(item.expected);
  });
  it.each(cases.unavailable)('template buckets no longer active',item=>{
    const items=(item.items as [string,string][]).map(([bucketId,bucketName])=>({bucketId,bucketName,amountCents:null,percentageBasisPoints:null}));
    expect(unavailableBuckets({id:'t',name:'t',mode:'fixed',items},(item.active as string[]).map(id=>({id})))).toEqual(item.expected);
  });
});
