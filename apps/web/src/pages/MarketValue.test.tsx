// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { renderPage } from '../test/renderPage';
import type { Bucket,Valuation } from '../types';
import { BucketDetail } from './BucketDetail';
import { MarketValue } from './MarketValue';
import { ValueEntry } from './ValueEntry';

const id='00000000-0000-4000-8000-000000000001';
const base:Bucket={id,name:'Fondo',type:'pension',balanceCents:'622000',monthlyChangeCents:'0',plannedExpenseCents:'0',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true};
const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,newKey:()=>'00000000-0000-4000-8000-000000000004'}));

function show(path:string,bucket:Partial<Bucket>={},valuations:Valuation[]=[]){
  apiMock.mockImplementation((url:string)=>Promise.resolve(url==='/dashboard'?{totalCents:'622000',monthlyChangeCents:'0',buckets:[{...base,...bucket}]}:url.endsWith('/valuations')?{valuations}:url.endsWith('/holdings')?{holdings:[]}:undefined));
  return renderPage({path,routes:{'/bucket/:id':<BucketDetail/>,'/bucket/:id/valore':<MarketValue/>,'/bucket/:id/valore/aggiorna':<ValueEntry/>,'/':<p>Home</p>}});
}
const saved:Valuation={valuedOn:'2020-11-30',valueCents:'654000',balanceCents:'622000'};

describe('market value',()=>{
  beforeEach(()=>{apiMock.mockReset()});
  afterEach(cleanup);

  it('saves the value typed on the keypad',async()=>{
    show(`/bucket/${id}/valore`);
    // Nothing chosen yet: the page asks, and the first value settles it.
    fireEvent.click(await screen.findByRole('link',{name:/A mano/}));
    expect(await screen.findByText('Quanto vale adesso?')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Salva valore'})).toBeDisabled();
    for(const digit of '6540')fireEvent.click(screen.getByRole('button',{name:digit}));
    expect(screen.getByText('+5,1%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Salva valore'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/valuation`,{method:'PUT',body:JSON.stringify({valueCents:'654000'})}));
  });

  it('deletes one value only after a confirmation',async()=>{
    show(`/bucket/${id}/valore`,{valueTracking:'manual',marketValue:saved},[saved]);
    fireEvent.click(await screen.findByRole('button',{name:'Cancella il valore: 30 novembre 2020'}));
    expect(apiMock).not.toHaveBeenCalledWith(expect.anything(),{method:'DELETE'});
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Cancella'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/valuations/2020-11-30`,{method:'DELETE'}));
  });

  it('stops following the value only after a confirmation',async()=>{
    show(`/bucket/${id}/valore`,{valueTracking:'manual',marketValue:saved},[saved]);
    fireEvent.click(await screen.findByRole('button',{name:'Altre azioni'}));
    expect(screen.getByRole('link',{name:/Cambia modo/})).toHaveAttribute('href',`/impostazioni/bucket/${id}`);
    fireEvent.click(screen.getByRole('button',{name:'Smetti di seguire il valore'}));
    fireEvent.click(screen.getByRole('button',{name:'Cancella tutto'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/valuations`,{method:'DELETE'}));
  });

  it('shows value and gain on the bucket, and an invitation only where it makes sense',async()=>{
    show(`/bucket/${id}`,{valueTracking:'manual',marketValue:saved});
    expect(await screen.findByRole('link',{name:'Vale €6.540,00 +5,1%'})).toHaveAttribute('href',`/bucket/${id}/valore`);
    expect(screen.getByText('versato')).toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}/valore`,{valueTracking:'manual',marketValue:saved},[saved]);
    expect(await screen.findByText('Valore del 30 novembre 2020')).toBeInTheDocument();
    await waitFor(()=>expect(screen.getAllByText('+€320,00')).toHaveLength(2));
    // Looking and typing are two screens.
    expect(screen.queryByRole('button',{name:'7'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link',{name:'Aggiorna valore'}));
    expect(await screen.findByRole('button',{name:'7'})).toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}`);
    expect(await screen.findByText('Quanto vale oggi?')).toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}`,{type:'saving',valueTracking:'automatic'});
    expect(await screen.findByText('Aggiungi i titoli')).toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}`,{type:'spending'});
    await screen.findByText('Conta nel patrimonio totale');
    expect(screen.queryByText('Quanto vale oggi?')).not.toBeInTheDocument();
    // Nor in the menu, unless its value is already followed.
    fireEvent.click(screen.getByRole('button',{name:/Altre azioni/}));
    expect(screen.getByRole('link',{name:/Movimenti del bucket/})).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:/Valore di mercato/})).not.toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}`,{type:'spending',valueTracking:'manual',marketValue:saved});
    fireEvent.click(await screen.findByRole('button',{name:/Altre azioni/}));
    expect(screen.getByRole('link',{name:/Valore di mercato/})).toBeInTheDocument();
  });

  it('invites to a first value, and never types one that follows the exchange',async()=>{
    show(`/bucket/${id}/valore`,{valueTracking:'manual'});
    expect(await screen.findByRole('link',{name:'Inserisci valore'})).toHaveAttribute('href',`/bucket/${id}/valore/aggiorna`);
    cleanup();
    show(`/bucket/${id}/valore/aggiorna`,{valueTracking:'automatic'});
    expect(await screen.findByText('Il valore si aggiorna da solo')).toBeInTheDocument();
  });

  it('explains the total of a value typed by hand, also at a loss',async()=>{
    const loss={valuedOn:'2026-12-22',valueCents:'97000',balanceCents:'100000'};
    show(`/bucket/${id}/valore`,{valueTracking:'manual',balanceCents:'100000',marketValue:loss},[loss]);
    fireEvent.click(await screen.findByRole('button',{name:'Come si calcola'}));
    const dialog=await screen.findByRole('dialog',{name:'Come si calcola'});
    expect([...dialog.querySelectorAll('.market-sum > div')].map(row=>row.textContent)).toEqual(['Versato€1.000,00','Perdita−€30,00','Valore€970,00']);
    expect(dialog).toHaveTextContent('In alto vedi valore meno versato: −€30,00, pari a −3,0% del versato.');
    cleanup();
    // Dove il valore si scrive resta la spiegazione di che cosa scrivere.
    show(`/bucket/${id}/valore/aggiorna`,{valueTracking:'manual',balanceCents:'100000',marketValue:loss},[loss]);
    fireEvent.click(await screen.findByRole('button',{name:'Che cos’è il versato'}));
    expect(await screen.findByRole('dialog',{name:'Versato e valore'})).toHaveTextContent('Valore è quanto varrebbe oggi.');
  });

  it('answers a reminder with the value, not with the balance',async()=>{
    show(`/bucket/${id}`,{valueTracking:'manual',marketValue:saved,updateReminder:{everyMonths:3,nextOn:'2027-01-01',dueOn:'2026-10-01'}});
    expect(await screen.findByRole('link',{name:'Aggiorna il valore'})).toHaveAttribute('href',`/bucket/${id}/valore/aggiorna`);
    expect(screen.queryByText('Il saldo è ancora giusto?')).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Aggiungi'})).toHaveAttribute('aria-pressed','true');
  });
});
