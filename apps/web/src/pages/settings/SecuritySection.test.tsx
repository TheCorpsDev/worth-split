// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useQuery } from '@tanstack/react-query';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { sessionQuery } from '../../lib/session';
import { renderPage } from '../../test/renderPage';
import { SecurityPage } from './SecuritySection';

const {apiMock,ApiErrorMock}=vi.hoisted(()=>({apiMock:vi.fn(),ApiErrorMock:class extends Error{constructor(public status:number,public code:string){super(code)}}}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:ApiErrorMock}));
let accountPin:string|null;
let onSave:()=>void;
/** As in the app, the page follows what the server says about the account. */
function Page(){
  const me=useQuery(sessionQuery);
  return me.data?<SecurityPage user={me.data.user}/>:null;
}
const open=async()=>{renderPage({path:'/impostazioni/sicurezza',routes:{'/impostazioni/sicurezza':<Page/>}});await screen.findByText('PIN dell’app')};
const type=(pin:string)=>{for(const key of pin)fireEvent.click(screen.getByRole('button',{name:key}))};

// Six keys at a time on a real keypad: a machine busy with the other files needs more than the usual limit.
vi.setConfig({testTimeout:20_000});

describe('security page',()=>{
  beforeEach(()=>{
    localStorage.clear();
    document.documentElement.dataset.mobileUi='true';
    accountPin=null;
    onSave=()=>undefined;
    apiMock.mockReset();
    apiMock.mockImplementation(async(path:string,init?:{body?:string})=>{
      const body=JSON.parse(init?.body??'{}');
      if(path==='/auth/me')return {user:{id:'u1',email:'anna@example.it',role:'user',hasPin:accountPin!==null}};
      const wrong={result:'wrong',left:4,waitMs:2000};
      if(path==='/pin/verify')return body.pin===accountPin?{result:'ok'}:wrong;
      if(path==='/pin/remove'){if(body.currentPin!==accountPin)return wrong;accountPin=null;return {result:'ok'}}
      onSave();
      if(accountPin!==null&&body.currentPin===undefined)throw new ApiErrorMock(409,'PIN_REQUIRED');
      if(accountPin!==null&&body.currentPin!==accountPin)return wrong;
      accountPin=body.pin;
      return {result:'ok'};
    });
  });
  afterEach(cleanup);

  it('turns the PIN on only when both entries match, and refuses an obvious one',async()=>{
    await open();
    fireEvent.click(screen.getByRole('button',{name:'Attiva il PIN'}));
    type('123456');
    expect(screen.getByText(/Troppo facile/)).toBeInTheDocument();
    type('482913');
    expect(screen.getByText('Ripeti il nuovo PIN')).toBeInTheDocument();
    type('482914');
    expect(screen.getByText(/non coincidono/)).toBeInTheDocument();
    expect(accountPin).toBeNull();
    type('482913');type('482913');
    expect(await screen.findByText(/chiederà il PIN su tutti i tuoi dispositivi/)).toBeInTheDocument();
    expect(accountPin).toBe('482913');
    expect(await screen.findByRole('button',{name:'Cambia PIN'})).toBeInTheDocument();
  });

  it('changes it after checking the current one',async()=>{
    accountPin='482913';
    await open();
    fireEvent.click(screen.getByRole('button',{name:'Cambia PIN'}));
    type('482913');
    await screen.findByText('Scegli un PIN di 6 cifre');
    type('730164');type('730164');
    expect(await screen.findByText('PIN cambiato.')).toBeInTheDocument();
    expect(accountPin).toBe('730164');
  });

  it('asks for the current PIN before turning it off',async()=>{
    accountPin='482913';
    await open();
    fireEvent.click(screen.getByRole('button',{name:'Disattiva'}));
    expect(screen.getByText('Inserisci il PIN attuale')).toBeInTheDocument();
    type('730164');
    expect(await screen.findByText(/PIN errato/)).toBeInTheDocument();
    expect(accountPin).toBe('482913');
    await waitFor(()=>expect(screen.getByRole('button',{name:'1'})).toBeEnabled(),{timeout:3000});
    type('482913');
    expect(await screen.findByText('PIN disattivato su tutti i tuoi dispositivi.')).toBeInTheDocument();
    expect(accountPin).toBeNull();
  });

  it('says so when another device chose one in the meantime, or the server is out of reach',async()=>{
    await open();
    fireEvent.click(screen.getByRole('button',{name:'Attiva il PIN'}));
    onSave=()=>{accountPin='730164'};
    type('482913');type('482913');
    expect(await screen.findByText(/su un altro dispositivo. Riprova/)).toBeInTheDocument();
    expect(accountPin).toBe('730164');
    fireEvent.click(await screen.findByRole('button',{name:'Cambia PIN'}));
    type('730164');
    await screen.findByText('Scegli un PIN di 6 cifre');
    onSave=()=>{throw new TypeError('offline')};
    type('482913');type('482913');
    expect(await screen.findByText(/Controlla la connessione e riprova/)).toBeInTheDocument();
    expect(accountPin).toBe('730164');
  });
});
