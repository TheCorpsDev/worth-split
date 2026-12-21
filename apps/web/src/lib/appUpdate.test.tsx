// @vitest-environment jsdom

import { cleanup,act,renderHook } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { RELOAD_FALLBACK_MS,UPDATE_CHECK_INTERVAL_MS,useAppUpdate } from './appUpdate';

type Options={onNeedRefresh?:()=>void;onRegisteredSW?:(url:string,registration:ServiceWorkerRegistration|undefined)=>void};

function fakeRegister(){
  const state={options:{} as Options,update:vi.fn(async()=>undefined)};
  const register=vi.fn((options:Options)=>{state.options=options;return state.update});
  return {state,register:register as unknown as Parameters<typeof useAppUpdate>[0]};
}

describe('useAppUpdate',()=>{
  beforeEach(()=>{vi.useFakeTimers();Object.defineProperty(navigator,'onLine',{configurable:true,value:true})});
  afterEach(()=>{cleanup();vi.useRealTimers()});

  it('does not register a service worker when disabled (development)',()=>{
    const {register}=fakeRegister();
    const {result}=renderHook(()=>useAppUpdate(register,false));
    expect(register).not.toHaveBeenCalled();
    expect(result.current.available).toBe(false);
  });

  it('offers the update when a new version is waiting and applies it on request',async()=>{
    const {state,register}=fakeRegister();
    const {result}=renderHook(()=>useAppUpdate(register,true));
    expect(result.current.available).toBe(false);

    act(()=>state.options.onNeedRefresh?.());
    expect(result.current.available).toBe(true);
    // The worker is only told to take over once the user accepts.
    expect(state.update).not.toHaveBeenCalled();

    await act(async()=>result.current.apply());
    expect(state.update).toHaveBeenCalledWith(true);
  });

  it('reloads by hand when the worker does not reload the page itself',async()=>{
    const reload=vi.fn();
    vi.stubGlobal('location',{...window.location,reload});
    const {state,register}=fakeRegister();
    const {result}=renderHook(()=>useAppUpdate(register,true));
    act(()=>state.options.onNeedRefresh?.());
    await act(async()=>result.current.apply());
    expect(reload).not.toHaveBeenCalled();
    act(()=>{vi.advanceTimersByTime(RELOAD_FALLBACK_MS)});
    expect(reload).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('lets the user retry when applying the update fails',async()=>{
    const {state,register}=fakeRegister();
    state.update.mockRejectedValueOnce(new Error('boom'));
    const {result}=renderHook(()=>useAppUpdate(register,true));
    act(()=>state.options.onNeedRefresh?.());
    await act(async()=>result.current.apply());
    expect(result.current.applying).toBe(false);
  });

  it('checks for a new version periodically and when the app comes back to the foreground',()=>{
    const {state,register}=fakeRegister();
    const registration={update:vi.fn(async()=>undefined)} as unknown as ServiceWorkerRegistration;
    renderHook(()=>useAppUpdate(register,true));
    act(()=>state.options.onRegisteredSW?.('/sw.js',registration));

    act(()=>{vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)});
    expect(registration.update).toHaveBeenCalledTimes(1);

    act(()=>{document.dispatchEvent(new Event('visibilitychange'))});
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('skips the check while offline',()=>{
    const {state,register}=fakeRegister();
    const registration={update:vi.fn(async()=>undefined)} as unknown as ServiceWorkerRegistration;
    renderHook(()=>useAppUpdate(register,true));
    act(()=>state.options.onRegisteredSW?.('/sw.js',registration));
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    act(()=>{vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)});
    expect(registration.update).not.toHaveBeenCalled();
  });
});
