// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { renderPage } from '../test/renderPage';
import type { Bucket,Holding,HoldingMovement } from '../types';
import { HoldingCashback,HoldingEditor,HoldingPurchase } from './Holdings';
import { HoldingMovements } from './HoldingMovements';
import { MarketValue } from './MarketValue';

const id='00000000-0000-4000-8000-000000000001';
const bucket:Bucket={id,name:'ETF',type:'investment',balanceCents:'100000',monthlyChangeCents:'0',plannedExpenseCents:'0',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true};
const pricedAt=new Date().toISOString();
const world:Holding={id:'h1',isin:'IE00B4L5Y983',name:'MSCI World',quantity:'5',costCents:'60000',lastPurchaseCents:null,cashbackCents:'0',valueCents:'65515',priceEur:'131.03',pricedAt};
const apple:Holding={id:'h2',isin:'US0378331005',name:'Apple',quantity:'0.5',costCents:'5000',lastPurchaseCents:null,cashbackCents:'0',valueCents:'2890',priceEur:'57.79',pricedAt};
const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,ApiError:class extends Error{constructor(public status:number,public code:string){super(code)}}}));

const securities=[{isin:world.isin,name:world.name},{isin:apple.isin,name:apple.name}];
function show(path:string,holdings:Holding[],value:Bucket['marketValue']=null,movements:HoldingMovement[]=[]){
  apiMock.mockImplementation((url:string,init?:RequestInit)=>Promise.resolve(
    init?.method?undefined
    :url==='/dashboard'?{totalCents:'100000',monthlyChangeCents:'0',buckets:[{...bucket,valueTracking:value?'automatic':null,marketValue:value}]}
    :url.endsWith('/holdings')?{holdings}
    :url.includes('/movements?')?{movements:movements.filter(row=>!url.includes('isin=')||url.includes(`isin=${row.isin}`)),hasMore:false,securities}
    :url.endsWith('/valuations')?{valuations:[]}
    :{isin:'IE00B4L5Y983',name:'iShares Core MSCI World UCITS ETF USD (Acc)',priceEur:'131.03',pricedAt}));
  return renderPage({path,routes:{'/bucket/:id/valore':<MarketValue/>,'/bucket/:id/valore/movimenti':<HoldingMovements/>,'/bucket/:id/valore/titoli/nuovo':<HoldingEditor/>,'/bucket/:id/valore/titoli/acquisto':<HoldingPurchase/>,'/bucket/:id/valore/titoli/cashback':<HoldingCashback/>,'/bucket/:id/valore/titoli/:holdingId':<HoldingEditor/>,'/':<p>Home</p>}});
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

  it('keeps the cashback out of the gain of the security and shows it in the total',async()=>{
    const value={valuedOn:'2026-12-23',valueCents:'105515',balanceCents:'100000',investedCents:'60000'};
    // 600 € messi e 40 € di cashback: il titolo guadagna 15,15 € e il bucket conta anche i 40.
    show(`/bucket/${id}/valore`,[{...world,cashbackCents:'4000'}],value);
    const row=await screen.findByRole('link',{name:/MSCI World/});
    expect(row).toHaveTextContent('+2,4%');
    expect(row).toHaveTextContent('+€15,15');
    expect(screen.getByText('Compresi €40,00 di cashback')).toBeInTheDocument();
    cleanup();
    show(`/bucket/${id}/valore`,[world],value);
    expect(await screen.findByRole('link',{name:/MSCI World/})).toHaveTextContent('+9,2%');
    expect(screen.queryByText(/di cashback/)).not.toBeInTheDocument();
  });

  it('explains the total with the figures of the bucket, cashback only when there is some',async()=>{
    const value={valuedOn:'2026-12-23',valueCents:'105515',balanceCents:'100000',investedCents:'60000'};
    const rows=(dialog:HTMLElement)=>[...dialog.querySelectorAll('.market-sum > div')].map(row=>row.textContent);
    show(`/bucket/${id}/valore`,[{...world,cashbackCents:'4000'}],value);
    fireEvent.click(await screen.findByRole('button',{name:'Come si calcola'}));
    let dialog=await screen.findByRole('dialog',{name:'Come si calcola'});
    // 655,15 € nel titolo e 400 € da investire: «Dai titoli» è il guadagno della riga.
    expect(screen.getByRole('link',{name:/MSCI World/,hidden:true})).toHaveTextContent('+€15,15');
    expect(rows(dialog)).toEqual(['Versato€1.000,00','Dai titoli+€15,15','Dal cashback+€40,00','Valore€1.055,15']);
    expect(dialog).toHaveTextContent('In alto vedi valore meno versato: +€55,15, pari a +5,5% del versato.');
    expect(dialog).toHaveTextContent('Il cashback conta in alto ma non nei singoli titoli.');
    cleanup();
    show(`/bucket/${id}/valore`,[world],value);
    fireEvent.click(await screen.findByRole('button',{name:'Come si calcola'}));
    dialog=await screen.findByRole('dialog',{name:'Come si calcola'});
    expect(rows(dialog)).toEqual(['Versato€1.000,00','Dai titoli+€55,15','Valore€1.055,15']);
    expect(dialog).not.toHaveTextContent('cashback');
  });

  it('shows the same gain in the form of the security, also at a loss',async()=>{
    show(`/bucket/${id}/valore/titoli/h1`,[{...world,cashbackCents:'4000'}]);
    const result=(await screen.findByText('Cashback escluso')).closest('p')!;
    expect(result).toHaveTextContent('Guadagno');
    expect(result).toHaveTextContent('+€15,15');
    expect(result).toHaveTextContent('+2,4%');
    expect(screen.getByText(/senza i €40,00 di cashback/)).toBeInTheDocument();
    type('Valore attuale','620');
    expect(result).toHaveTextContent('Perdita');
    expect(result).toHaveTextContent('€20,00');
    cleanup();
    show(`/bucket/${id}/valore/titoli/h1`,[world]);
    expect(await screen.findByText('Guadagno')).toBeInTheDocument();
    expect(screen.queryByText('Cashback escluso')).not.toBeInTheDocument();
  });

  it('shows the logo of every security, or its initials when there is none',async()=>{
    const {container}=show(`/bucket/${id}/valore`,[world,apple],{valuedOn:'2026-12-23',valueCents:'103405',balanceCents:'100000',investedCents:'65000'});
    const row=await screen.findByRole('link',{name:/MSCI World/});
    expect([...container.querySelectorAll('.holding-logo img')].map(image=>image.getAttribute('src'))).toEqual([world,apple].flatMap(({isin})=>['dark','light'].map(theme=>`/api/instruments/${isin}/logo?theme=${theme}`)));
    fireEvent.error(row.querySelector('.holding-logo img')!);
    expect(row.querySelector('.holding-logo')).toHaveTextContent('MW');
    expect(screen.getByRole('link',{name:/Apple/}).querySelector('.holding-logo img')).toBeInTheDocument();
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

  it('records a purchase once the whole amount is divided, with what it saw',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[world,apple]);
    // Starts from the money still to invest.
    expect(await screen.findByLabelText('Totale investito')).toHaveValue('350');
    expect(screen.getByRole('button',{name:'Registra €350,00'})).toBeDisabled();
    type('Totale investito','400');
    type('Importo per MSCI World','300');
    expect(screen.getByRole('button',{name:'Registra €400,00'})).toBeDisabled();
    expect(screen.getByText(/Superi di €50,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Assegna €100,00'}));
    expect(screen.getByRole('status')).toHaveTextContent('Scegli il titolo');
    fireEvent.click(screen.getByRole('button',{name:'Metti €100,00 in MSCI World'}));
    expect(screen.getByLabelText('Importo per MSCI World')).toHaveValue('400');
    fireEvent.click(screen.getByRole('button',{name:'Registra €400,00'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/purchases`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({items:[{holdingId:'h1',amountCents:'40000',costCents:'60000'}]});
  });

  it('starts empty and repeats the split of the last purchase only when asked',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[{...world,lastPurchaseCents:'2500'},{...apple,lastPurchaseCents:'30000'}]);
    expect(await screen.findByLabelText('Importo per MSCI World')).toHaveValue('');
    expect(screen.getByLabelText('Importo per Apple')).toHaveValue('');
    fireEvent.click(screen.getByRole('button',{name:'Come l’ultima volta'}));
    expect(screen.getByLabelText('Importo per MSCI World')).toHaveValue('25');
    expect(screen.getByLabelText('Importo per Apple')).toHaveValue('300');
    fireEvent.click(screen.getByRole('button',{name:'Assegna €25,00'}));
    fireEvent.click(screen.getByRole('button',{name:'Metti €25,00 in Apple'}));
    fireEvent.click(screen.getByRole('button',{name:'Registra €350,00'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/purchases`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({items:[{holdingId:'h1',amountCents:'2500',costCents:'60000'},{holdingId:'h2',amountCents:'32500',costCents:'5000'}]});
  });

  it('repeats the whole last split even when it is more than the money left',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[{...world,lastPurchaseCents:'40000'},apple]);
    expect(await screen.findByRole('button',{name:'Registra €350,00'})).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'Come l’ultima volta'}));
    expect(screen.getByRole('button',{name:'Registra €400,00'})).toBeEnabled();
    expect(screen.getByText(/Superi di €50,00/)).toBeInTheDocument();
  });

  it('divides a purchase by percentage and leaves out a security without a price',async()=>{
    show(`/bucket/${id}/valore/titoli/acquisto`,[world,apple,{...apple,id:'h3',isin:'GB0005405286',name:'HSBC',priceEur:null,valueCents:null}]);
    type('Totale investito',await screen.findByLabelText('Totale investito')&&'100,01');
    fireEvent.click(screen.getByRole('button',{name:'%'}));
    type('Percentuale per MSCI World','50');
    type('Percentuale per Apple','50');
    expect(screen.queryByLabelText('Percentuale per HSBC')).not.toBeInTheDocument();
    expect(screen.getByText('Prezzo in arrivo per HSBC.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Registra €100,01'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${id}/holdings/purchases`,expect.objectContaining({method:'POST'})));
    expect(body('POST')).toEqual({items:[{holdingId:'h1',amountCents:'5001',costCents:'60000'},{holdingId:'h2',amountCents:'5000',costCents:'5000'}]});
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

  it('shows how each purchase was split, also for one security alone',async()=>{
    const line=(row:Holding,amountCents:string):HoldingMovement=>({id:row.id,kind:'purchase',isin:row.isin,name:row.name,quantity:'0.5',amountCents,priceEur:'50',createdAt:'2026-12-23T10:00:00.000Z'});
    show(`/bucket/${id}/valore/movimenti`,[world,apple],null,[line(world,'2500'),line(apple,'1000')]);
    const event=await screen.findByRole('article');
    expect(event).toHaveTextContent('Acquisto');
    expect(event).toHaveTextContent('2 titoli');
    expect(event).toHaveTextContent('+€35,00');
    expect(within(event).getAllByRole('listitem').map(row=>row.textContent)).toEqual(['MSCI World0,5 quote a €50,00€25,00','Apple0,5 quote a €50,00€10,00']);
    fireEvent.click(screen.getByRole('button',{name:'Apple'}));
    await waitFor(()=>expect(screen.getByRole('article')).toHaveTextContent('+€10,00'));
    expect(screen.getByRole('article')).not.toHaveTextContent('MSCI World');
    expect(screen.getByRole('button',{name:'Apple'})).toHaveAttribute('aria-pressed','true');
  });
});
