// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { hasPin,pinExhausted,pinWait,removePin,savePin,tryPin,weakPin } from './pinLock';

const start=new Date('2026-12-22T10:00:00Z');
const later=(ms:number)=>vi.setSystemTime(Date.now()+ms);

describe('app PIN',()=>{
  beforeEach(()=>{
    vi.stubGlobal('crypto',webcrypto);
    vi.useFakeTimers({toFake:['Date'],now:start});
    localStorage.clear();
  });
  afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

  it('keeps only a salted fingerprint, for one account',async()=>{
    await savePin('anna','482913');
    await savePin('bruno','482913');
    const [a,b]=['anna','bruno'].map(user=>localStorage.getItem(`worth-split-pin:${user}`)!);
    expect(a).not.toContain('482913');
    expect(JSON.parse(a!).hash).not.toBe(JSON.parse(b!).hash);
    removePin('anna');
    expect([hasPin('anna'),hasPin('bruno')]).toEqual([false,true]);
  });

  it('waits longer after every mistake and gives up at the fifth',async()=>{
    await savePin('anna','482913');
    for(const [left,wait] of [[4,2000],[3,5000],[2,15000],[1,30000]] as const){
      await expect(tryPin('anna','000001')).resolves.toEqual({result:'wrong',left});
      expect(pinWait('anna')).toBe(wait);
      // Not even the right one is accepted during the pause, and the attempt is not counted.
      await expect(tryPin('anna','482913')).resolves.toEqual({result:'wait'});
      later(wait);
    }
    await expect(tryPin('anna','000001')).resolves.toEqual({result:'exhausted'});
    expect(pinExhausted('anna')).toBe(true);
    later(3_600_000);
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'exhausted'});
  });

  it('forgets the mistakes after the right PIN',async()=>{
    await savePin('anna','482913');
    await tryPin('anna','000001');
    later(2000);
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'ok'});
    await expect(tryPin('anna','000001')).resolves.toEqual({result:'wrong',left:4});
  });

  it('counts an attempt even if the app is closed while checking',async()=>{
    await savePin('anna','482913');
    const attempt=tryPin('anna','482913');
    expect(JSON.parse(localStorage.getItem('worth-split-pin:anna')!).failures).toBe(1);
    await attempt;
  });

  it('never waits more than 30 seconds when the clock is moved back, and stays shut if the record is damaged',async()=>{
    await savePin('anna','482913');
    await tryPin('anna','000001');
    vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
    expect(pinWait('anna')).toBe(30_000);
    localStorage.setItem('worth-split-pin:anna','{');
    expect([hasPin('anna'),pinExhausted('anna')]).toEqual([true,true]);
  });

  it('refuses the obvious PINs',()=>{
    expect(['000000','777777','123456','654321'].map(weakPin)).toEqual([true,true,true,true]);
    expect(['482913','112233','135791'].map(weakPin)).toEqual([false,false,false]);
  });
});
