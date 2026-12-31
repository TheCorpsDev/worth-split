import { describe,expect,it } from 'vitest';
import type { FlowMovement,MonthlyFlow } from '../types';
import { averageOf,flowChoices,isFirstMoney,movementName,movementPlace,sumFlows } from './flows';

const month=(values:Partial<MonthlyFlow>={}):MonthlyFlow=>({month:'2026-08',incomeCents:'0',expenseCents:'0',outsideTotalCents:'0',uncountedIn:{count:0,cents:'0'},uncountedOut:{count:0,cents:'0'},...values});
const movement=(values:Partial<FlowMovement>={}):FlowMovement=>({id:'m',day:'2026-08-04',kind:'adjustment',note:null,plannedExpense:null,amountCents:'5000',bucketName:'Conto',bucketCount:1,countsAs:'income',choice:null,...values});

describe('money in and out',()=>{
  it('adds up months, including those without movements and those with more refunds than expenses',()=>{
    expect(sumFlows([month({incomeCents:'9007199254740993',expenseCents:'100',uncountedIn:{count:1,cents:'70'}}),undefined,month({expenseCents:'-300',outsideTotalCents:'40',uncountedOut:{count:2,cents:'-5'}})])).toEqual({
      income:9007199254740993n,expense:-200n,saved:9007199254741193n,outside:40n,uncounted:{income:{count:1,cents:70n},expense:{count:2,cents:-5n}},
    });
    expect(sumFlows([]).saved).toBe(0n);
  });

  it('averages to the nearest cent on both sides of zero',()=>{
    expect([averageOf(100n,3),averageOf(200n,3),averageOf(5n,2),averageOf(-5n,2),averageOf(-100n,3),averageOf(9n,0)]).toEqual([33n,67n,3n,-3n,-33n,0n]);
  });

  it('names a movement after what it was',()=>{
    expect(movementName(movement({note:'Template: Stipendio'}))).toBe('Stipendio');
    expect(movementName(movement({note:'  '}))).toBe('Aggiunta manuale');
    expect(movementName(movement({amountCents:'-1'}))).toBe('Sottrazione manuale');
    expect(movementName(movement({kind:'distribution'}))).toBe('Distribuzione');
    expect(movementName(movement({plannedExpense:'Luce',note:'Pagamento'}))).toBe('Luce');
  });

  it('says where it happened, and how it counts when its sign does not tell',()=>{
    expect(movementPlace(movement())).toBe('Conto');
    expect(movementPlace(movement({bucketName:null,bucketCount:3}))).toBe('In 3 bucket');
    expect(movementPlace(movement({countsAs:'none',choice:'none'}))).toBe('Li avevo già, Conto');
    expect(movementPlace(movement({countsAs:'none',choice:'none',amountCents:'-1',bucketName:null,bucketCount:2}))).toBe('Non è una spesa, in 2 bucket');
    expect(movementPlace(movement({countsAs:'expense',plannedExpense:'Luce'}))).toBe('Rimborso, spesa prevista');
    expect(movementPlace(movement({countsAs:'expense',plannedExpense:'Luce',amountCents:'-1'}))).toBe('Spesa prevista');
  });

  it('never offers income for money that left',()=>{
    expect(flowChoices(movement())).toEqual(['income','expense','none']);
    expect(flowChoices(movement({amountCents:'-1'}))).toEqual(['expense','none']);
  });

  it('is the first money only when every bucket is new, and never with a server that does not say it',()=>{
    expect([[{hasMovements:false}],[{hasMovements:false},{hasMovements:true}],[{}],[]].map(isFirstMoney)).toEqual([true,false,false,false]);
  });
});
