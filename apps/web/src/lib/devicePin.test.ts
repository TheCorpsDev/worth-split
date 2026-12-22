// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { saveOldDevicePin as savePin } from '../test/devicePinRecord';
import { hasDevicePin as hasPin,tryDevicePin as tryPin } from './devicePin';
import { weakPin } from './pin';

const start=new Date('2026-12-22T10:00:00Z');
const later=(ms:number)=>vi.setSystemTime(Date.now()+ms);

describe('PIN left on a device',()=>{
  beforeEach(()=>{
    vi.stubGlobal('crypto',webcrypto);
    vi.useFakeTimers({toFake:['Date'],now:start});
    localStorage.clear();
  });
  afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

  it('waits longer after every mistake and gives up at the fifth',async()=>{
    await savePin('anna','482913');
    for(const [left,wait] of [[4,2000],[3,5000],[2,15000],[1,30000]] as const){
      await expect(tryPin('anna','000001')).resolves.toEqual({result:'wrong',left,waitMs:wait});
      // Not even the right one is accepted during the pause, and the attempt is not counted.
      await expect(tryPin('anna','482913')).resolves.toEqual({result:'wait',waitMs:wait});
      later(wait);
    }
    await expect(tryPin('anna','000001')).resolves.toEqual({result:'exhausted'});
    later(3_600_000);
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'exhausted'});
  });

  it('forgets the mistakes after the right PIN',async()=>{
    await savePin('anna','482913');
    await tryPin('anna','000001');
    later(2000);
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'ok'});
    await expect(tryPin('anna','000001')).resolves.toEqual({result:'wrong',left:4,waitMs:2000});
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
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'wait',waitMs:30_000});
    localStorage.setItem('worth-split-pin:anna','{');
    expect(hasPin('anna')).toBe(true);
    await expect(tryPin('anna','482913')).resolves.toEqual({result:'exhausted'});
  });

  it('refuses the obvious PINs',()=>{
    expect(['000000','777777','123456','654321'].map(weakPin)).toEqual([true,true,true,true]);
    expect(['482913','112233','135791'].map(weakPin)).toEqual([false,false,false]);
  });
});
