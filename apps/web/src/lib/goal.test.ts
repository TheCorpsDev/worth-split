import { describe,expect,it } from 'vitest';
import { formatGoalDate,goalProgress } from './goal';

const today=new Date(2026,11,21);

describe('goalProgress',()=>{
  it('computes the percentage and what is missing',()=>{
    expect(goalProgress('120000','300000',null,today)).toMatchObject({percent:40,remainingCents:180000n,reached:false,overdue:false,monthlyCents:null});
  });
  it('rounds down, so 100% means the target is really reached',()=>{
    expect(goalProgress('299999','300000',null,today).percent).toBe(99);
    expect(goalProgress('300000','300000',null,today)).toMatchObject({percent:100,reached:true,remainingCents:0n});
    expect(goalProgress('450000','300000','2027-01-01',today)).toMatchObject({percent:100,reached:true,monthlyCents:null,overdue:false});
  });
  it('treats an empty or negative balance as no progress',()=>{
    expect(goalProgress('0','300000',null,today).percent).toBe(0);
    expect(goalProgress('-5000','300000',null,today)).toMatchObject({percent:0,remainingCents:305000n});
  });
  it('spreads what is missing over the months left, rounding up to the cent',()=>{
    // 9 months from 21 Dec 2026 to 21 Sep 2027, 180000 missing → 20000 a month.
    expect(goalProgress('120000','300000','2027-09-21',today).monthlyCents).toBe(20000n);
    // 100 cents over 3 months = 34 (rounded up), never 33.
    expect(goalProgress('0','100','2027-03-21',today).monthlyCents).toBe(34n);
  });
  it('asks the whole remainder in the last month, and flags a date that has passed',()=>{
    expect(goalProgress('0','50000','2026-12-31',today).monthlyCents).toBe(50000n);
    expect(goalProgress('0','50000','2026-12-21',today)).toMatchObject({overdue:false,monthlyCents:50000n});
    expect(goalProgress('10000','50000','2026-12-20',today)).toMatchObject({overdue:true,monthlyCents:null,remainingCents:40000n});
  });
  it('works with amounts beyond the safe integer range',()=>{
    expect(goalProgress('500000000000000','1000000000000000',null,today).percent).toBe(50);
  });
});

describe('formatGoalDate',()=>{
  it('writes the date in Italian whatever the time zone',()=>{
    expect(formatGoalDate('2027-09-30')).toBe('30 settembre 2027');
  });
});
