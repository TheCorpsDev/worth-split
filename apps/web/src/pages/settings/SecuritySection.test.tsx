// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { cleanup,fireEvent,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import type { CurrentUser } from '../../types';
import { hasPin,savePin,tryPin } from '../../lib/pinLock';
import { SecurityPage } from './SecuritySection';

vi.mock('../../lib/api',()=>({api:vi.fn(),ApiError:class extends Error{}}));
const user={id:'u1',email:'anna@example.it',role:'user'} as CurrentUser;
const open=()=>renderPage({path:'/impostazioni/sicurezza',routes:{'/impostazioni/sicurezza':<SecurityPage user={user}/>}});
const type=(pin:string)=>{for(const key of pin)fireEvent.click(screen.getByRole('button',{name:key}))};

describe('security page',()=>{
  beforeEach(()=>{vi.stubGlobal('crypto',webcrypto);localStorage.clear();document.documentElement.dataset.mobileUi='true'});
  afterEach(()=>{cleanup();vi.unstubAllGlobals()});

  it('turns the PIN on only when both entries match, and refuses an obvious one',async()=>{
    open();
    fireEvent.click(screen.getByRole('button',{name:'Attiva il PIN'}));
    type('123456');
    expect(screen.getByText(/Troppo facile/)).toBeInTheDocument();
    type('482913');
    expect(screen.getByText('Ripeti il nuovo PIN')).toBeInTheDocument();
    type('482914');
    expect(screen.getByText(/non coincidono/)).toBeInTheDocument();
    expect(hasPin('u1')).toBe(false);
    type('482913');type('482913');
    expect(await screen.findByText('Fatto: alla prossima apertura ti chiederà il PIN.')).toBeInTheDocument();
    await expect(tryPin('u1','482913')).resolves.toEqual({result:'ok'});
  });

  it('asks for the current PIN before turning it off',async()=>{
    await savePin('u1','482913');
    open();
    fireEvent.click(screen.getByRole('button',{name:'Disattiva'}));
    expect(screen.getByText('Inserisci il PIN attuale')).toBeInTheDocument();
    expect(hasPin('u1')).toBe(true);
    type('482913');
    expect(await screen.findByText('PIN disattivato.')).toBeInTheDocument();
    expect(hasPin('u1')).toBe(false);
  });
});
