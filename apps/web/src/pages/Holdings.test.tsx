// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { renderPage } from '../test/renderPage';
import type { Bucket,Holding } from '../types';
import { HoldingCashback,HoldingEditor,HoldingPurchase } from './Holdings';
import { MarketValue } from './MarketValue';

const id='00000000-0000-4000-8000-000000000001';
const bucket:Bucket={id,name:'ETF',type:'investment',balanceCents:'100000',monthlyChangeCents:'0',plannedExpenseCents:'0',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true};
const pricedAt=new Date().toISOString();
const world:Holding={id:'h1',isin:'IE00B4L5Y983',name:'MSCI World',quantity:'5',costCents:'60000',lastPurchaseCents:null,cashbackCents:'0',valueCents:'65515',priceEur:'131.03',pricedAt};
const apple:Holding={id:'h2',isin:'US0378331005',name:'Apple',quantity:'0.5',costCents:'5000',lastPurchaseCents:null,cashbackCents:'0',valueCents:'2890',priceEur:'57.79',pricedAt};
const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,ApiError:class extends Error{constructor(public status:number,public code:string){super(code)}}}));

function show(path:string,holdings:Holding[],value:Bucket['marketValue']=null){
  apiMock.mockImplementation((url:string,init?:RequestInit)=>Promise.resolve(
    init?.method?undefined
    :url==='/dashboard'?{totalCents:'100000',monthlyChangeCents:'0',buckets:[{...bucket,valueTracking:value?'automatic':null,marketValue:value}]}
    :url.endsWith('/holdings')?{holdings}
    :url.endsWith('/valuations')?{valuations:[]}
    :{isin:'IE00B4L5Y983',name:'iShares Core MSCI World UCITS ETF USD (Acc)',priceEur:'131.03',pricedAt}));
  return renderPage({path,routes:{'/bucket/:id/valore':<MarketValue/>,'/bucket/:id/valore/titoli/nuovo':<HoldingEditor/>,'/bucket/:id/valore/titoli/acquisto':<HoldingPurchase/>,'/bucket/:id/valore/titoli/cashback':<HoldingCashback/>,'/bucket/:id/valore/titoli/:holdingId':<HoldingEditor/>,'/':<p>Home</p>}});
}
const type=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)),{target:{value}});
const body=(method:string)=>JSON.parse((apiMock.mock.calls.find(([,init])=>init?.method===method)![1] as RequestInit).body as string);

describe('securities',()=>{
  beforeEach(()=>{apiMock.mockReset()});
  afterEach(cleanup);

  it('lets a bucket without values choose between the two ways',async()=>{
    show(`/bucket/${id}/valore`,[]);
    expect(await screen.findByRole('link',{name:/A mano/})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link',{name:/Automatico/}));
    expect(await screen.findByRole('link',{name:'Aggiungi titolo'})).toHaveAttribute('href',`/bucket/${id}/valore/titoli/nuovo`);
    expect(screen.queryByRole('button',{name:'Salva valore'})).not.toBeInTheDocument();
  });

  it('shows total, gain per security and the money still to invest',async()=>{
    show(`/bucket/${id}/valore`,[world,apple],{valuedOn:'2026-12-23',valueCents:'103405',balanceCents:'100000',investedCents:'65000'});
    const row=await screen.findByRole('link',{name:/MSCI World/});
    expect(row).toHaveTextContent('€655,15');
    expect(row).toHaveTextContent('+9,2%');
    expect(screen.getByRole('link',{name:/Apple/})).toHaveTextContent('−42,2%');
    expect(screen.getByText('+€34,05')).toBeInTheDocument();
    expect(screen.getByText('Da investire').closest('li')).toHaveTextContent('€350,00');
    expect(screen.getByText(/^Prezzi di oggi alle/)).toBeInTheDocument();
    expect(screen.queryByText('Come vuoi seguire il valore?')).not.toBeInTheDocument();
  });

  it('warns when more is invested than paid in',async()=>{
    show(`/bucket/${id}/valore`,[{...world,costCents:'120000'}],{valuedOn:'2026-12-23',valueCents:'65515',balanceCents:'100000',investedCents:'120000'});
    expect(await screen.findByText(/€200,00 in più del versato/)).toBeInTheDocument();
  });

  it('finds a security by ISIN and saves it only once name, price and amounts are there',async()=>{
    show(`/bucket/${id}/valore/titoli/nuovo`,[]);
    const search=await screen.findByRole('button',{name:'Cerca titolo'});
    expect(search).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('Es. IE00B4L5Y983'),{target:{value:'ie00 b4l5y983'}});
    fireEvent.click(search);
    expect(await screen.findByText('€131,03')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveValue('iShares Core MSCI World');
    const save=screen.getByRole('button',{name:'Aggiungi titolo'});
    expect(save).toBeDisabled();
    type('Valore iniziale','300');
    expect(save).toBeDisabled();
    type('Valore attuale','330');
    expect(screen.getByText('Guadagno').parentElement).toHaveTextContent('+€30,00+10,0%');
    fireEvent.click(save);
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({isin:'IE00B4L5Y983',name:'iShares Core MSCI World',valueCents:'33000',costCents:'30000'});
  });

  it('keeps the exact shares until the current value is changed',async()=>{
    show(`/bucket/${id}/valore/titoli/h1`,[world]);
    expect(await screen.findByLabelText(/^Valore attuale/)).toHaveValue('655,15');
    type('Valore iniziale','610');
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/h1`,expect.objectContaining({method:'PATCH'})));
    expect(body('PATCH')).toEqual({name:'MSCI World',quantity:'5',costCents:'61000'});
    cleanup();
    apiMock.mockReset();
    show(`/bucket/${id}/valore/titoli/h1`,[world]);
    await screen.findByLabelText(/^Valore attuale/);
    type('Valore attuale','700,50');
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/h1`,expect.objectContaining({method:'PATCH'})));
    expect(body('PATCH')).toEqual({name:'MSCI World',valueCents:'70050',costCents:'60000'});
  });

  it('takes the number of shares too, showing what they are worth',async()=>{
    show(`/bucket/${id}/valore/titoli/h2`,[apple]);
    fireEvent.click(await screen.findByRole('button',{name:'Usa il numero di quote'}));
    type('Numero di quote','0,25');
    expect(screen.getByText('Valore attuale €14,45')).toBeInTheDocument();
    expect(screen.getByText('Perdita').parentElement).toHaveTextContent('−€35,55');
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/h2`,expect.objectContaining({method:'PATCH'})));
    expect(body('PATCH')).toEqual({name:'Apple',quantity:'0.25',costCents:'5000'});
  });

  it('removes a security only after a confirmation',async()=>{
    show(`/bucket/${id}/valore/titoli/h1`,[world]);
    fireEvent.click(await screen.findByRole('button',{name:'Togli titolo'}));
    expect(apiMock).not.toHaveBeenCalledWith(expect.anything(),{method:'DELETE'});
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Togli'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/h1`,{method:'DELETE'}));
  });

  it('records a purchase for the securities filled in, with what it saw',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[world,apple]);
    expect(await screen.findByText('Da investire €350,00')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Registra €0,00'})).toBeDisabled();
    type('Speso per MSCI World','400');
    expect(screen.getByText(/Superi di €50,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Registra €400,00'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/purchases`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({items:[{holdingId:'h1',amountCents:'40000',costCents:'60000'}]});
  });

  it('offers the split of the last purchase again, to confirm or change',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[{...world,lastPurchaseCents:'2500'},apple]);
    expect(await screen.findByText(/la divisione dell’ultima volta/)).toBeInTheDocument();
    expect(screen.getByLabelText('Speso per MSCI World')).toHaveValue('25');
    expect(screen.getByLabelText('Speso per Apple')).toHaveValue('');
    type('Speso per Apple','10');
    fireEvent.click(screen.getByRole('button',{name:'Registra €35,00'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/purchases`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({items:[{holdingId:'h1',amountCents:'2500',costCents:'60000'},{holdingId:'h2',amountCents:'1000',costCents:'5000'}]});
  });

  it('records cashback on the security that usually gets it',async()=>{
    show(`/bucket/${id}/valore/titoli/cashback`,[world,{...apple,cashbackCents:'700'}]);
    expect(await screen.findByRole('button',{name:'Apple'})).toHaveAttribute('aria-pressed','true');
    expect(screen.getByRole('button',{name:'Registra €0,00'})).toBeDisabled();
    type('Importo ricevuto','5,20');
    fireEvent.click(screen.getByRole('button',{name:'Registra €5,20'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/h2/cashback`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({amountCents:'520',cashbackCents:'700'});
  });
});
