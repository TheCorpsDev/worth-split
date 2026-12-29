// @vitest-environment jsdom

import { act,cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest';
import { App } from './App';
import { ApiError } from './lib/api';
import { applyLanguage,installLanguage,type Locale } from './lib/language';
import type { Bucket,CurrentUser } from './types';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('./lib/api',async()=>({...await vi.importActual<typeof import('./lib/api')>('./lib/api'),api:apiMock}));

const user:CurrentUser={id:'00000000-0000-4000-8000-000000000001',email:'pippo@example.it',role:'user',firstName:'Pippo',lastName:'La Foca',gender:null,isActive:true,mustChangePassword:false,hasPin:false};
const bucket:Bucket={id:'00000000-0000-4000-8000-0000000000b1',name:'Vacanze',type:'saving',balanceCents:'1234550',monthlyChangeCents:'0',currency:'EUR',icon:'💰',color:'#F2614D',monthlyTargetCents:null,sortOrder:0,includeInTotal:true};

/** Un server in miniatura: tiene la lingua dell'account e risponde come quello vero. */
function server({locale,signedIn=true,...account}:{locale:Locale;signedIn?:boolean}&Partial<CurrentUser>){
  const state={locale,signedIn,failSaving:false,saved:[] as unknown[]};
  const settings=()=>({settings:{theme:'light',hideAmounts:false,quickAmountsCents:['5000'],locale:state.locale}});
  apiMock.mockImplementation(async(path:string,init?:RequestInit)=>{
    if(path==='/auth/me'){
      if(!state.signedIn)throw new ApiError(401,'UNAUTHENTICATED');
      return {user:{...user,...account,locale:state.locale}};
    }
    if(path==='/settings'&&init?.method==='PUT'){
      const body=JSON.parse(String(init.body)) as {locale?:Locale};
      state.saved.push(body);
      if(state.failSaving)throw new ApiError(503,'UNAVAILABLE');
      if(body.locale)state.locale=body.locale;
      return settings();
    }
    if(path==='/settings')return settings();
    if(path==='/dashboard')return {totalCents:'1234550',monthlyChangeCents:'0',buckets:[bucket]};
    if(path==='/templates')return {templates:[]};
    if(path==='/planned-expenses/manage')return {expenses:[]};
    if(path==='/notifications')return {emailAvailable:true,staleReminder:false,plannedDue:false,balanceReminder:true};
    if(path==='/agent-keys')return {keys:[]};
    if(path.startsWith('/operations'))return {operations:[],hasMore:false,availableYears:[]};
    return {};
  });
  return state;
}
function openApp(path:string){
  window.history.replaceState(null,'',path);
  installLanguage();
  const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><App/></MemoryRouter></QueryClientProvider>);
}
const page=()=>document.documentElement.lang;

describe('language of the whole app',()=>{
  // Le pagine si caricano alla prima apertura: qui, così la preparazione non consuma l'attesa dei test.
  beforeAll(()=>Promise.all([import('./pages/Settings'),import('./pages/Login'),import('./pages/Home'),import('./pages/ResetPassword')]),30_000);
  beforeEach(()=>{
    apiMock.mockReset();
    window.localStorage.clear();window.sessionStorage.clear();
    document.documentElement.dataset.mobileUi='true';
    vi.spyOn(window.navigator,'languages','get').mockReturnValue(['it-IT']);
    window.scrollTo=vi.fn();
  });
  afterEach(()=>{
    cleanup();vi.restoreAllMocks();
    delete document.documentElement.dataset.mobileUi;
    window.history.replaceState(null,'','/');
    applyLanguage('it-IT',{remember:false});
  });

  it('changes everything at once, saves only the language and keeps the page where it is',async()=>{
    const state=server({locale:'it-IT'});
    openApp('/impostazioni');
    expect(await screen.findByRole('heading',{name:'Impostazioni'})).toBeInTheDocument();
    const choice=screen.getByRole('radio',{name:'English'});

    fireEvent.click(choice);
    expect(await screen.findByRole('heading',{name:'Settings'})).toBeInTheDocument();
    expect(page()).toBe('en');
    // Lo stesso pulsante, non uno nuovo: la schermata non è ripartita.
    expect(screen.getByRole('radio',{name:'English'})).toBe(choice);
    expect(choice).toHaveAttribute('aria-checked','true');
    expect(screen.getByRole('radio',{name:'Dark'})).toBeInTheDocument();
    expect(screen.getByRole('link',{name:/Planned expenses/})).toBeInTheDocument();
    await waitFor(()=>expect(state.locale).toBe('en-GB'));
    expect(state.saved).toEqual([{theme:'light',hideAmounts:false,quickAmountsCents:['5000'],locale:'en-GB'}]);

    // Cambiando il tema la lingua non viaggia: potrebbe averla cambiata un altro dispositivo.
    fireEvent.click(screen.getByRole('radio',{name:'Dark'}));
    await waitFor(()=>expect(state.saved).toHaveLength(2));
    expect(state.saved[1]).toEqual({theme:'dark',hideAmounts:false,quickAmountsCents:['5000']});

    fireEvent.click(screen.getByRole('radio',{name:'Italiano'}));
    expect(await screen.findByRole('heading',{name:'Impostazioni'})).toBeInTheDocument();
    expect(page()).toBe('it');
  });

  it('goes back to the previous language when it cannot be saved',async()=>{
    server({locale:'it-IT'}).failSaving=true;
    openApp('/impostazioni');
    fireEvent.click(await screen.findByRole('radio',{name:'English'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/settings',expect.objectContaining({method:'PUT'})));
    expect(await screen.findByRole('heading',{name:'Impostazioni'})).toBeInTheDocument();
    expect(page()).toBe('it');
  });

  it('uses the language of the account on a new device, for amounts too',async()=>{
    server({locale:'en-GB'});
    const {container}=openApp('/');
    expect(await screen.findByText('Vacanze')).toBeInTheDocument();
    expect(page()).toBe('en');
    expect(container.textContent).toContain('12,345');
    expect(container.textContent).not.toContain('12.345');
    expect(window.localStorage.getItem('worth-split-locale')).toBe('en-GB');
  });

  it('shows the sign-in page in the language of the browser, or in the last one used here',async()=>{
    server({locale:'it-IT',signedIn:false});
    vi.spyOn(window.navigator,'languages','get').mockReturnValue(['de-DE']);
    const first=openApp('/login');
    expect(await screen.findByRole('button',{name:'Sign in'})).toBeInTheDocument();
    first.unmount();
    act(()=>applyLanguage('it-IT'));
    openApp('/login');
    expect(await screen.findByRole('button',{name:'Accedi'})).toBeInTheDocument();
  });

  it('asks for a new password in the language of the account',async()=>{
    server({locale:'en-GB',mustChangePassword:true});
    openApp('/');
    expect(await screen.findByRole('button',{name:/save|continue/i})).toBeInTheDocument();
    expect(page()).toBe('en');
  });

  it('keeps the language of an e-mail link, even over the account signed in here',async()=>{
    server({locale:'it-IT'});
    openApp('/reimposta-password#token=abc&lang=en');
    expect(await screen.findByRole('button',{name:'Save password'})).toBeInTheDocument();
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/auth/me',expect.anything()));
    expect(page()).toBe('en');
  });
});
