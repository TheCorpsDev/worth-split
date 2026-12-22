import { describe,expect,it } from 'vitest';
import { defaultReminder,monthsFromNow,todayIso } from './updateReminder';

describe('update reminder dates',()=>{
  it('keeps the day, or the last one of a shorter month',()=>{
    expect(monthsFromNow(3,new Date(2026,11,22))).toBe('2027-03-22');
    expect(monthsFromNow(3,new Date(2026,10,30))).toBe('2027-02-28');
    expect(monthsFromNow(12,new Date(2028,1,29))).toBe('2029-02-28');
    expect(todayIso(new Date(2026,0,5,23,59))).toBe('2026-01-05');
  });
  it('suggests a calendar only for pension buckets and pension funds',()=>{
    expect(defaultReminder('pension')).toBe(3);
    expect(defaultReminder('saving','pension_fund')).toBe(3);
    expect(defaultReminder('spending','current_account')).toBeNull();
  });
});
