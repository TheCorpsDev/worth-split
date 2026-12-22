// @vitest-environment jsdom

import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { BrowserRouter,Link,Route,Routes,useSearchParams } from 'react-router-dom';
import { FlowHeader } from '../components/FlowHeader';
import { useGoBack } from './useGoBack';
import { useScrollMemory } from './useScrollMemory';

function List({name}:{name:string}){
  const [params,setParams]=useSearchParams();
  return <><h1>{name} {params.get('mese')}</h1><button onClick={()=>setParams({mese:'2027-03'},{replace:true})}>Marzo</button><Link to="/dettaglio">Apri</Link></>;
}
function Detail({onBack}:{onBack?:()=>void}){
  const save=useGoBack('/elenco');
  return <><FlowHeader to="/elenco" title="Dettaglio" onBack={onBack}/><button onClick={save}>Salva</button><Link to="/passo">Passo</Link></>;
}
const onBack=vi.fn();
function Shell(){
  useScrollMemory();
  return <Routes><Route path="/elenco" element={<List name="Elenco"/>}/><Route path="/altro" element={<List name="Altro"/>}/><Route path="/dettaglio" element={<Detail/>}/><Route path="/passo" element={<Detail onBack={onBack}/>}/></Routes>;
}
const start=(path:string)=>{window.history.replaceState(null,'',path);render(<BrowserRouter><Shell/></BrowserRouter>)};
const click=(role:'button'|'link',name:string)=>fireEvent.click(screen.getByRole(role,{name}));

describe('going back',()=>{
  beforeEach(()=>{
    // jsdom does not scroll by itself.
    window.scrollTo=vi.fn((options?:ScrollToOptions)=>{Object.defineProperty(window,'scrollY',{value:options?.top??0,configurable:true})}) as typeof window.scrollTo;
  });
  afterEach(()=>{cleanup();vi.clearAllMocks()});

  it('returns to the screen it came from, with its address and position',async()=>{
    start('/altro');
    click('button','Marzo');
    window.scrollTo({top:640});
    fireEvent.scroll(window);
    click('link','Apri');
    expect(window.scrollY).toBe(0);
    click('link','Indietro');
    expect(await screen.findByRole('heading',{name:'Altro 2027-03'})).toBeInTheDocument();
    expect(window.scrollY).toBe(640);
  });

  it('does the same after saving',async()=>{
    start('/altro');
    click('link','Apri');
    click('button','Salva');
    expect(await screen.findByRole('heading',{name:'Altro'})).toBeInTheDocument();
  });

  it('goes to the fallback when the page was opened directly, without staying behind it',async()=>{
    start('/dettaglio');
    const entries=window.history.length;
    click('link','Indietro');
    expect(await screen.findByRole('heading',{name:'Elenco'})).toBeInTheDocument();
    expect(window.history.length).toBe(entries);
  });

  it('lets a step inside the page decide',()=>{
    start('/altro');
    click('link','Apri');
    click('link','Passo');
    click('link','Indietro');
    expect(onBack).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe('/passo');
  });
});
