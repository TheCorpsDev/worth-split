import { describe,expect,it } from 'vitest';
import { chartScale,namedMonths,shortEuro } from './chartScale';

describe('chart scale',()=>{
  it('picks round steps, starting from zero for bars',()=>{
    const scale=chartScale([230_000,180_000,0],true);
    expect(scale.ticks).toEqual([0,100_000,200_000]);
    expect([scale.top(0),scale.top(230_000)]).toEqual([100,0]);
    expect(chartScale([50_000,-120_000],true).ticks).toEqual([-100_000,0]);
  });

  it('gives a line the room around its values, never below zero',()=>{
    const scale=chartScale([4_000_000,4_600_000],false);
    expect(scale.low).toBeGreaterThan(3_000_000);
    expect(scale.low).toBeLessThan(4_000_000);
    expect(chartScale([0,10],false).low).toBe(0);
  });

  it('stays readable with nothing, one value or huge ones',()=>{
    for(const values of [[0,0],[5],[0,1],[-3,0],[-7,-7],[1e13,2e13]])for(const fromZero of [true,false]){
      const scale=chartScale(values,fromZero);
      expect(scale.ticks.length,`${values}`).toBeLessThanOrEqual(5);
      for(const value of values){
        expect(scale.top(value),`${values}`).toBeGreaterThanOrEqual(0);
        expect(scale.top(value),`${values}`).toBeLessThanOrEqual(100);
      }
    }
  });

  it('writes short amounts, and nothing when they are hidden',()=>{
    expect([0,85_000,99_999,100_000,234_500,-120_000,123_400_000].map(value=>shortEuro(value))).toEqual(['0','850','1000','1k','2,3k','−1,2k','1,2M']);
    expect(shortEuro(123,true)).toBe('••');
  });

  it('names fewer months as they grow',()=>{
    const months=(count:number)=>Array.from({length:count},(_,index)=>`${2020+Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`);
    const named=(count:number)=>months(count).filter((_,index)=>namedMonths(months(count))[index]);
    expect(named(24)).toEqual(['2020-01','2020-07','2021-01','2021-07']);
    expect(named(36)).toEqual(['2020-01','2021-01','2022-01']);
    expect(named(120)).toEqual(['2020-01','2022-01','2024-01','2026-01','2028-01']);
  });
});
