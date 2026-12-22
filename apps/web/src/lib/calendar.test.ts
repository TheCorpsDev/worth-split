import { describe,expect,it } from 'vitest';
import { addDays,formatDay,monthGrid } from './calendar';

describe('calendar',()=>{
  it('starts the weeks on Monday and always has six of them',()=>{
    const march=monthGrid('2027-03');
    expect(march).toHaveLength(42);
    expect(march[0]).toBe('2027-03-01');
    expect(march.filter(Boolean)).toHaveLength(31);
    // 1 August 2027 is a Sunday: the last column of the first week.
    expect(monthGrid('2027-08').indexOf('2027-08-01')).toBe(6);
    expect(monthGrid('2028-02').filter(Boolean).at(-1)).toBe('2028-02-29');
  });
  it('moves by calendar days across months, years and clock changes',()=>{
    expect(addDays('2026-12-31',1)).toBe('2027-01-01');
    expect(addDays('2027-03-28',1)).toBe('2027-03-29');
    expect(addDays('2027-03-01',-7)).toBe('2027-02-22');
  });
  it('writes the date in Italian',()=>expect(formatDay('2027-03-22')).toBe('22 mar 2027'));
});
