import { describe,expect,it } from 'vitest';
import { chartPoints,formatGain,formatValueDay,gainTenths,marketView,roundedEuroCents } from './marketValue';

const value=(valueCents:string,balanceCents:string)=>({valuedOn:'2026-11-30',valueCents,balanceCents});

describe('marketView',()=>{
  it('counts beside the securities only the money not invested yet',()=>{
    const held=(valueCents:string,balanceCents:string,investedCents:string)=>({...value(valueCents,balanceCents),investedCents});
    // Fully invested with a gain of 100, then a purchase of 150 whose payment is added to the balance afterwards.
    expect(marketView({balanceCents:'100000',marketValue:held('125000','100000','115000')})).toMatchObject({valueCents:125000n});
    expect(marketView({balanceCents:'115000',marketValue:held('125000','100000','115000')})).toMatchObject({valueCents:125000n,gainCents:10000n,estimated:false});
    // Beyond the purchases, the rest of the payment is money to invest.
    expect(marketView({balanceCents:'120000',marketValue:held('125000','100000','115000')})).toMatchObject({valueCents:130000n,gainCents:10000n});
    // Taking out money that is all in the securities does not sell any of them.
    expect(marketView({balanceCents:'90000',marketValue:held('110000','100000','100000')})).toMatchObject({valueCents:110000n});
    // With money still to invest a payment raises the value and a withdrawal lowers it.
    expect(marketView({balanceCents:'110000',marketValue:held('105000','100000','60000')})).toMatchObject({valueCents:115000n,gainCents:5000n});
    expect(marketView({balanceCents:'90000',marketValue:held('105000','100000','60000')})).toMatchObject({valueCents:95000n,gainCents:5000n});
  });
  it('is nothing without a value',()=>expect(marketView({balanceCents:'100',marketValue:null})).toBeNull());
  it('compares the value with the money paid in',()=>{
    expect(marketView({balanceCents:'622000',marketValue:value('654000','622000')})).toEqual({valueCents:654000n,gainCents:32000n,gainTenths:51n,estimated:false,valuedOn:'2026-11-30'});
    expect(marketView({balanceCents:'100000',marketValue:value('97000','100000')})).toMatchObject({gainCents:-3000n,gainTenths:-30n});
  });
  it('carries later payments and withdrawals over, without turning them into gains',()=>{
    expect(marketView({balanceCents:'632000',marketValue:value('654000','622000')})).toMatchObject({valueCents:664000n,gainCents:32000n,estimated:true});
    expect(marketView({balanceCents:'612000',marketValue:value('654000','622000')})).toMatchObject({valueCents:644000n,gainCents:32000n});
  });
  it('never goes below zero and has no percentage without money paid in',()=>{
    expect(marketView({balanceCents:'100000',marketValue:value('800000','1000000')})).toMatchObject({valueCents:0n,gainCents:-100000n,gainTenths:-1000n});
    expect(marketView({balanceCents:'0',marketValue:value('500','0')})).toMatchObject({valueCents:500n,gainTenths:null});
  });
});

it('formats percentages, days and whole euros',()=>{
  expect(['+5,1%','−3,0%','0,0%','+1.234,5%']).toEqual([51n,-30n,0n,12345n].map(formatGain));
  expect(gainTenths(10005n,10000n)).toBe(1n);
  expect(gainTenths(9995n,10000n)).toBe(-1n);
  expect(formatValueDay('2026-12-23','2026-12-23')).toBe('oggi');
  expect(formatValueDay('2026-11-30','2026-12-23')).toBe('30 novembre');
  expect(formatValueDay('2025-11-30','2026-12-23')).toBe('30 novembre 2025');
  expect(roundedEuroCents(1142188n)).toBe(1142200n);
});

it('places the chart by real dates and needs two values',()=>{
  const row=(valuedOn:string,valueCents:string,balanceCents='100')=>({valuedOn,valueCents,balanceCents});
  expect(chartPoints([row('2026-01-01','100')],100,50)).toEqual([]);
  expect(chartPoints([row('2026-01-11','200'),row('2026-01-02','150'),row('2026-01-01','100')],100,50)).toEqual([{x:0,value:50,paid:50},{x:10,value:25,paid:50},{x:100,value:0,paid:50}]);
  expect(chartPoints([row('2026-01-01','100'),row('2026-01-02','100')],100,50).map(point=>point.value)).toEqual([25,25]);
});
