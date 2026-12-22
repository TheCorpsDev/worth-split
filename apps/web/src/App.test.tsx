// @vitest-environment jsdom

import { webcrypto } from 'node:crypto';
import { act,cleanup,configure,fireEvent,render,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { onlineManager,QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { App } from './App';
import { hasPin,savePin } from './lib/pinLock';
import { closeSession } from './lib/queryInvalidation';

const {apiMock,ApiErrorMock}=vi.hoisted(()=>({apiMock:vi.fn(),ApiErrorMock:class extends Error{constructor(public status:number,public code:string){super(code)}}}));
vi.mock('./lib/api',()=>({api:apiMock,ApiError:ApiErrorMock,newKey:()=>'k'}));
vi.mock('./components/Layout',()=>({Layout:()=><><p>Patrimonio €1.234,00</p><input aria-label="Nota"/></>}));
// The same attempts, without the pauses between them.
vi.mock('./lib/session',async original=>{
  const actual=await original<typeof import('./lib/session')>();
  return {...actual,sessionQuery:{...actual.sessionQuery,retryDelay:0}};
});

const user={id:'u1',email:'anna@example.it',role:'user',firstName:'Anna',lastName:null,gender:null,isActive:true,mustChangePassword:false};
let session:'open'|'closed'|'offline'|'broken'|'limited';
let client:QueryClient;

function renderApp(){
  client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  return render(<QueryClientProvider client={client}><MemoryRouter><App/></MemoryRouter></QueryClientProvider>);
}
const content=()=>screen.queryByText('Patrimonio €1.234,00');
const type=(pin:string)=>{for(const key of pin)fireEvent.keyDown(window,{key})};
let visibility='visible';
function show(state:'visible'|'hidden'){visibility=state;act(()=>{document.dispatchEvent(new Event('visibilitychange'))})}

// The pause after a mistake lasts two seconds.
configure({asyncUtilTimeout:4000});

describe('app lock',()=>{
  beforeEach(()=>{
    vi.stubGlobal('crypto',webcrypto);
    localStorage.clear();
    sessionStorage.clear();
    session='open';
    visibility='visible';
    vi.spyOn(document,'visibilityState','get').mockImplementation(()=>visibility as DocumentVisibilityState);
    apiMock.mockReset();
    apiMock.mockImplementation(async(path:string)=>{
      if(path==='/auth/me'){
        if(session==='open')return {user};
        if(session==='closed')throw new ApiErrorMock(401,'UNAUTHENTICATED');
        if(session==='broken')throw new ApiErrorMock(502,'NETWORK_ERROR');
        if(session==='limited')throw new ApiErrorMock(429,'RATE_LIMITED');
        throw new TypeError('offline');
      }
      if(path==='/auth/logout'){if(session==='offline')throw new TypeError('offline');session='closed';return undefined}
      if(path==='/auth/login'){session='open';return {user}}
      return {settings:{currency:'EUR',locale:'it-IT',theme:'system',hideAmounts:false,quickAmountsCents:['5000']}};
    });
  });
  afterEach(()=>{cleanup();onlineManager.setOnline(true);vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals()});

  it('opens straight away without a PIN',async()=>{
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('asks for the PIN on opening, without loading anything first',async()=>{
    await savePin('u1','482913');
    renderApp();
    expect(await screen.findByText('Inserisci il PIN')).toBeInTheDocument();
    expect(content()).not.toBeInTheDocument();
    expect(apiMock.mock.calls.map(call=>call[0])).toEqual(['/auth/me']);
    type('111112');
    expect(await screen.findByText(/PIN errato, 4 tentativi rimasti/)).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'1'})).toBeDisabled();
    await waitFor(()=>expect(screen.getByRole('button',{name:'1'})).toBeEnabled());
    type('482913');
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  const installed=()=>vi.stubGlobal('matchMedia',(query:string)=>({matches:query.includes('standalone')}));

  it('locks the installed app after five minutes in the background, dropping the data',async()=>{
    installed();
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
    await savePin('u1','482913');
    client.setQueryData(['dashboard'],{totalCents:'123400'});
    vi.useFakeTimers({toFake:['Date']});

    show('hidden');
    expect(document.documentElement).toHaveAttribute('data-covered');
    vi.setSystemTime(Date.now()+299_000);
    show('visible');
    expect(document.documentElement).not.toHaveAttribute('data-covered');
    expect(content()).toBeInTheDocument();

    show('hidden');
    vi.setSystemTime(Date.now()+300_000);
    show('visible');
    expect(content()).not.toBeInTheDocument();
    expect(screen.getByText('Inserisci il PIN')).toBeInTheDocument();
    expect(client.getQueryData(['dashboard'])).toBeUndefined();

    // Reloading does not get around it.
    cleanup();
    renderApp();
    expect(await screen.findByText('Inserisci il PIN')).toBeInTheDocument();
  });

  it('never locks a browser tab left in the background, nor on a reload',async()=>{
    await savePin('u1','482913');
    renderApp();
    await screen.findByText('Inserisci il PIN');
    type('482913');
    await waitFor(()=>expect(content()).toBeInTheDocument());
    vi.useFakeTimers({toFake:['Date']});
    show('hidden');
    vi.setSystemTime(Date.now()+3_600_000);
    show('visible');
    expect(content()).toBeInTheDocument();
    cleanup();
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('opens a second browser tab without the PIN, but not the installed app',async()=>{
    await savePin('u1','482913');
    vi.stubGlobal('navigator',Object.assign(Object.create(navigator) as Navigator,{locks:{query:async()=>({held:[{name:'worth-split-unlocked:u1'}]}),request:async()=>undefined}}));
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
    cleanup();
    sessionStorage.clear();
    installed();
    renderApp();
    expect(await screen.findByText('Inserisci il PIN')).toBeInTheDocument();
  });

  it('signs out and removes the PIN when it is forgotten; the password then opens the app',async()=>{
    await savePin('u1','482913');
    renderApp();
    fireEvent.click(await screen.findByRole('button',{name:'PIN dimenticato?'}));
    fireEvent.click(screen.getByRole('button',{name:'Esci e usa la password'}));
    expect(await screen.findByText(/Il PIN è stato tolto/)).toBeInTheDocument();
    expect(hasPin('u1')).toBe(false);
    fireEvent.change(screen.getByLabelText('Email'),{target:{value:'anna@example.it'}});
    fireEvent.change(document.querySelector('input[name=password]')!,{target:{value:'una-password'}});
    fireEvent.click(screen.getByRole('button',{name:'Accedi'}));
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('stays locked after too many mistakes when it cannot sign out',async()=>{
    await savePin('u1','482913');
    const key='worth-split-pin:u1';
    localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)!),failures:4}));
    renderApp();
    await screen.findByText('Inserisci il PIN');
    session='offline';
    type('111112');
    expect(await screen.findByText(/Serve la connessione per uscire/)).toBeInTheDocument();
    expect(hasPin('u1')).toBe(true);
    expect(content()).not.toBeInTheDocument();
    session='open';
    fireEvent.click(screen.getByRole('button',{name:'Riprova'}));
    expect(await screen.findByText(/Il PIN è stato tolto/)).toBeInTheDocument();
  });

  it('does not open without the PIN when the app starts offline and the connection comes back',async()=>{
    await savePin('u1','482913');
    session='offline';
    renderApp();
    const retry=await screen.findByRole('button',{name:'Riprova'});
    session='open';
    fireEvent.click(retry);
    expect(await screen.findByText('Inserisci il PIN')).toBeInTheDocument();
    expect(content()).not.toBeInTheDocument();
  });

  it('does not ask the PIN after the password when the app had started offline',async()=>{
    await savePin('u1','482913');
    session='offline';
    renderApp();
    const retry=await screen.findByRole('button',{name:'Riprova'});
    session='closed';
    fireEvent.click(retry);
    fireEvent.change(await screen.findByLabelText('Email'),{target:{value:'anna@example.it'}});
    fireEvent.change(document.querySelector('input[name=password]')!,{target:{value:'una-password'}});
    fireEvent.click(screen.getByRole('button',{name:'Accedi'}));
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('does not ask the PIN right after signing in with the password',async()=>{
    await savePin('u1','482913');
    session='closed';
    renderApp();
    await screen.findByRole('button',{name:'Accedi'});
    session='open';
    act(()=>{client.setQueryData(['me'],{user})});
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  const check=()=>act(()=>client.refetchQueries({queryKey:['me']}));
  const login=()=>screen.queryByRole('button',{name:'Accedi'});

  it.each(['offline','broken','limited'] as const)('offers to retry, not the login, when the server cannot answer on opening (%s)',async failure=>{
    session=failure;
    renderApp();
    const retry=await screen.findByRole('button',{name:'Riprova'});
    // It tried on its own first.
    expect(apiMock).toHaveBeenCalledTimes(3);
    expect(login()).not.toBeInTheDocument();
    session='open';
    fireEvent.click(retry);
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('keeps the screen and what was typed when a check fails while in use',async()=>{
    renderApp();
    fireEvent.change(await screen.findByLabelText('Nota'),{target:{value:'spesa'}});
    client.setQueryData(['dashboard'],{totalCents:'123400'});
    session='offline';
    await check();
    expect(client.getQueryState(['me'])?.status).toBe('error');
    expect(screen.getByLabelText('Nota')).toHaveValue('spesa');
    expect(client.getQueryData(['dashboard'])).toBeDefined();
  });

  it('asks for the password when the session is refused while in use, and a later network error does not reopen the app',async()=>{
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
    client.setQueryData(['dashboard'],{totalCents:'123400'});
    session='closed';
    await check();
    await waitFor(()=>expect(login()).toBeInTheDocument());
    expect(client.getQueryData(['dashboard'])).toBeUndefined();
    session='offline';
    await check();
    expect(login()).toBeInTheDocument();
    expect(content()).not.toBeInTheDocument();
  });

  it('shows the login after signing out even without a connection, ignoring a check still on its way',async()=>{
    renderApp();
    await waitFor(()=>expect(content()).toBeInTheDocument());
    let answer:(value:unknown)=>void=()=>{};
    apiMock.mockImplementationOnce(()=>new Promise(resolve=>{answer=resolve}));
    void client.refetchQueries({queryKey:['me']});
    session='offline';
    await act(()=>closeSession(client));
    await act(async()=>answer({user}));
    await waitFor(()=>expect(login()).toBeInTheDocument());
    await check();
    expect(login()).toBeInTheDocument();
    expect(content()).not.toBeInTheDocument();
  });

  it('does not stay on the logo when the device knows it is offline',async()=>{
    onlineManager.setOnline(false);
    session='offline';
    renderApp();
    expect(await screen.findByRole('button',{name:'Riprova'})).toBeEnabled();
    session='open';
    act(()=>onlineManager.setOnline(true));
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('tries again by itself when the connection comes back after opening offline',async()=>{
    session='offline';
    renderApp();
    await screen.findByRole('button',{name:'Riprova'});
    session='open';
    act(()=>{window.dispatchEvent(new Event('online'))});
    await waitFor(()=>expect(content()).toBeInTheDocument());
  });

  it('stays locked by the PIN when a check fails',async()=>{
    await savePin('u1','482913');
    renderApp();
    await screen.findByText('Inserisci il PIN');
    session='offline';
    await check();
    expect(screen.getByText('Inserisci il PIN')).toBeInTheDocument();
    expect(content()).not.toBeInTheDocument();
  });
});
