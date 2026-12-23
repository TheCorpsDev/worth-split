import { describe,expect,it } from 'vitest';
import type { HoldingMovement } from '../types';
import { groupMovements,movementShares } from './holdingMovements';

const line=(id:string,createdAt:string,amountCents:string,more:Partial<HoldingMovement>={}):HoldingMovement=>({id,kind:'purchase',isin:'IE00B4L5Y983',name:'MSCI World',quantity:'1',amountCents,priceEur:'10',createdAt,...more});

describe('holding movements',()=>{
  it('joins the lines of one purchase and adds them up',()=>{
    const events=groupMovements([line('a','t2','7000'),line('b','t2','3000'),line('c','t1','500',{kind:'cashback'})]);
    expect(events.map(event=>[event.kind,event.totalCents,event.lines.length])).toEqual([['purchase',10000n,2],['cashback',500n,1]]);
  });
  it('holds back an event that the next page could complete',()=>{
    expect(groupMovements([line('a','t2','1'),line('b','t1','1')],true).map(event=>event.id)).toEqual(['a']);
  });
  it('writes the shares, with the price only for what was bought',()=>{
    expect(movementShares(line('a','t','1',{quantity:'12.34567',priceEur:'50'}))).toBe('12,34567 quote a €50,00');
    expect(movementShares(line('a','t','1',{quantity:'12.34567',priceEur:'50'}),true)).toBe('•••• quote a €50,00');
    expect(movementShares(line('a','t','1',{kind:'removed',quantity:'-1234.5'}))).toBe('−1.234,5 quote');
    expect(movementShares(line('a','t','1',{kind:'edited',quantity:'1'}))).toBe('+1 quota');
    expect(movementShares(line('a','t','1',{kind:'edited',quantity:'0'}))).toBe('Quote invariate');
  });
});
