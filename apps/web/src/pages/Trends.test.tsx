// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { ReactElement,ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { FlowMovement,MonthlyFlow,TrendBucket,TrendMonth } from '../types';
import { AmountPrivacyContext,useAmountPrivacy } from '../lib/amountPrivacyContext';
import { renderPage } from '../test/renderPage';
import { FlowList } from './FlowList';
import { Trends } from './Trends';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock}));

const bucket=(id:string,name:string,balanceCents:string,rest:Partial<TrendBucket>={}):TrendBucket=>({id,name,type:'saving',color:'#B49CFF',includeInTotal:true,inTrends:true,institution:null,archived:false,balanceCents,...rest});
const flow=(month:string,incomeCents:string,expenseCents:string,rest:Partial<MonthlyFlow>={}):MonthlyFlow=>({month,incomeCents,expenseCents,movedCents:'0',uncountedIn:{count:0,cents:'0'},uncountedOut:{count:0,cents:'0'},...rest});
const movement=(id:string,day:string,amountCents:string,rest:Partial<FlowMovement>={}):FlowMovement=>({id,day,kind:'adjustment',note:id,plannedExpense:null,amountCents,bucketName:'Conto',bucketCount:1,countsAs:BigInt(amountCents)>0n?'income':'expense',choice:null,...rest});

let months:TrendMonth[];
let flows:MonthlyFlow[];
let movements:FlowMovement[];
const sentChoices=()=>apiMock.mock.calls.filter(([path])=>String(path).endsWith('/counts-as')).map(([path,request])=>[path,JSON.parse(request.body).countsAs]);
const asked=()=>apiMock.mock.calls.map(([path])=>String(path)).filter(path=>path.startsWith('/trends/movements')).map(path=>Object.fromEntries(new URLSearchParams(path.split('?')[1])));

function Address(){const {pathname,search}=useLocation();return <output data-testid="address">{pathname+search}</output>}
function Privacy({hidden,children}:{hidden:boolean;children:ReactNode}){return <AmountPrivacyContext.Provider value={{...useAmountPrivacy(),hidden}}>{children}</AmountPrivacyContext.Provider>}
const address=()=>screen.getByTestId('address').textContent;
const open=(path='/andamento',hidden=false)=>{
  const page=(element:ReactElement)=><Privacy hidden={hidden}>{element}<Address/></Privacy>;
  return renderPage({path,routes:{'/andamento':page(<Trends/>),'/andamento/entrate':page(<FlowList side="income"/>),'/andamento/uscite':page(<FlowList side="expense"/>)}});
};
const press=async(name:string|RegExp)=>fireEvent.click(await screen.findByRole('button',{name}));
const chart=()=>screen.getByRole('group',{name:'Mese per mese'});
const bars=()=>within(chart()).getAllByRole('button').map(bar=>bar.getAttribute('aria-label'));

describe('Trends',()=>{
  beforeEach(()=>{
    months=[
      {month:'2026-06',totalCents:'10000',buckets:[bucket('a','Risparmi','10000')]},
      {month:'2026-07',totalCents:'20000',buckets:[bucket('a','Risparmi','20000'),bucket('x','Nonna','5000',{includeInTotal:false})]},
      {month:'2026-08',totalCents:'30000',buckets:[bucket('a','Risparmi','30000'),bucket('x','Nonna','9000',{includeInTotal:false})]},
    ];
    flows=[flow('2026-06','12000','2000'),flow('2026-07','20000','5000'),flow('2026-08','15000','1000',{uncountedIn:{count:1,cents:'700'}})];
    movements=[movement('Stipendio','2026-08-27','15000'),movement('Regalo','2026-07-03','20000')];
    apiMock.mockReset();
    apiMock.mockImplementation((path:string)=>{
      if(path==='/trends')return Promise.resolve({months});
      if(path==='/trends/flows')return Promise.resolve({months:flows});
      if(path.startsWith('/trends/movements'))return Promise.resolve({movements,hasMore:false});
      return Promise.resolve(undefined);
    });
  });
  afterEach(()=>{cleanup();vi.useRealTimers()});

  it('starts from the net worth of today, with the buckets left out of Home and the change over the period',async()=>{
    open();
    const figure=await screen.findByRole('region',{name:'Patrimonio oggi'});
    expect(figure).toHaveTextContent('€390,00');
    expect(bars()).toEqual(['Giugno 2026: €100,00','Luglio 2026: €250,00','Agosto 2026: €390,00']);
    expect(screen.getByText('vs lug').closest('.tile')).toHaveTextContent('+€140,00');
    // Lo storico comincia dentro il periodo: si parte da zero, quindi niente percentuale.
    expect(screen.getByText('3 mesi').closest('.tile')).toHaveTextContent('3 mesi+€390,00');
    expect(screen.getByRole('region',{name:'Composizione del patrimonio'})).toHaveTextContent('Nonna23%€90,00+€90,00');
    expect(document.querySelectorAll('[aria-pressed="true"] .trend-point')).toHaveLength(0);
    expect(screen.getByRole('button',{name:'Tutti i bucket'})).toBeInTheDocument();
    expect(figure).not.toHaveTextContent('Senza');
  });

  it('measures the period from the month before it',async()=>{
    months=Array.from({length:9},(_,index)=>({month:`2026-0${index+1}`,totalCents:String((index+1)*1000),buckets:[bucket('a','Risparmi',String((index+1)*1000))]}));
    open('/andamento?periodo=6');
    // Da €30 a fine marzo a €90.
    expect((await screen.findByText('6 mesi')).closest('.tile')).toHaveTextContent('+200%');
    expect(screen.getByText('6 mesi').closest('.tile')).toHaveTextContent('+€60,00');
    // Con un bucket solo non c'è nulla da scegliere.
    expect(screen.queryByRole('button',{name:'Tutti i bucket'})).not.toBeInTheDocument();
  });

  it('picks a month from the chart, moves with the arrows and goes back to the whole period',async()=>{
    open();
    await press(/^Luglio 2026/);
    expect(address()).toBe('/andamento?mese=2026-07');
    expect(screen.getByRole('button',{name:/^Luglio 2026/})).toHaveAttribute('aria-pressed','true');
    expect(screen.getByText('vs giu')).toBeInTheDocument();
    await press('Mese prima');
    expect(screen.getByRole('button',{name:'Mese prima'})).toBeDisabled();
    expect(screen.getByText('Primo mese')).toBeInTheDocument();
    await press('Mese dopo');
    await press('Mese dopo');
    expect(screen.getByRole('button',{name:'Mese dopo'})).toBeDisabled();
    await press('Tutto il periodo');
    expect(address()).toBe('/andamento');
    await press(/^Luglio 2026/);
    await press(/^Luglio 2026/);
    expect(address()).toBe('/andamento');
  });

  it('ignores a month outside the period and what it does not know in the address',async()=>{
    open('/andamento?mese=2020-01&misura=boh&periodo=99&gruppo=x');
    expect(await screen.findByRole('region',{name:'Patrimonio oggi'})).toBeInTheDocument();
    expect(bars()).toHaveLength(3);
  });

  it('keeps in the breakdown the money of a bucket deleted in the period',async()=>{
    months=[
      {month:'2026-07',totalCents:'5000',buckets:[bucket('a','Risparmi','3000'),bucket('old','Vecchio','2000',{archived:true})]},
      {month:'2026-08',totalCents:'4000',buckets:[bucket('a','Risparmi','4000')]},
    ];
    open('/andamento?mese=2026-08');
    const card=await screen.findByRole('region',{name:'Composizione del patrimonio'});
    expect(card).toHaveTextContent('Vecchioeliminato0%€0,00−€20,00');
  });

  it('regroups the breakdown by institution and by type',async()=>{
    months=[{month:'2026-08',totalCents:'40000',buckets:[
      bucket('a','Conto','10000',{type:'spending',institution:'Fineco'}),bucket('b','ETF','20000',{type:'investment',institution:'Fineco'}),bucket('c','Portafoglio','10000',{type:'cash'}),
    ]}];
    open();
    const card=await screen.findByRole('region',{name:'Composizione del patrimonio'});
    fireEvent.click(within(card).getByRole('button',{name:'Istituto'}));
    expect(card).toHaveTextContent('Fineco75%');
    expect(card).toHaveTextContent('Senza istituto25%');
    fireEvent.click(within(card).getByRole('button',{name:'Tipo'}));
    expect(within(card).getByText('Investimento')).toBeInTheDocument();
    expect(within(card).queryByText('Fineco')).not.toBeInTheDocument();
  });

  it('says where to set the institution when no bucket has one',async()=>{
    open('/andamento?gruppo=istituto');
    expect(await screen.findByText(/Nessun bucket ha un istituto/)).toBeInTheDocument();
  });

  it('shows income in green and expenses in red with a minus, with average and highest month',async()=>{
    open();
    await press('Entrate');
    const income=screen.getByRole('region',{name:'Entrate, ultimi 12 mesi'});
    expect(income.querySelector('.trend-total')).toHaveTextContent('+€470,00');
    expect(income.querySelector('.trend-total')).toHaveClass('pos');
    expect(screen.getByText('Media al mese').closest('.tile')).toHaveTextContent('+€156,67');
    expect(screen.getByText('Mese più alto').closest('.tile')).toHaveTextContent('Lug 2026');

    await press('Uscite');
    const expense=screen.getByRole('region',{name:'Uscite, ultimi 12 mesi'});
    expect(expense.querySelector('.trend-total')).toHaveTextContent('−€80,00');
    expect(expense.querySelector('.trend-total')).toHaveClass('neg');
    expect(bars()).toEqual(['Giugno 2026: −€20,00','Luglio 2026: −€50,00','Agosto 2026: −€10,00']);
    expect(chart().querySelectorAll('.trend-bar.neg')).toHaveLength(3);
    // Spendere meno del mese prima è una buona notizia.
    await press(/^Agosto 2026/);
    expect(screen.getByText('Meno di luglio').closest('.tile')?.querySelector('.mono')).toHaveClass('pos');
  });

  it('explains what was set aside only when asked, and lists it month by month',async()=>{
    flows[1]=flow('2026-07','1000','5000');
    flows[2]=flow('2026-08','15000','1000',{movedCents:'-4000'});
    months[2]!.buckets[1]!.inTrends=false;
    open('/andamento?misura=da-parte');
    expect((await screen.findByRole('region',{name:'Messi da parte, ultimi 12 mesi'})).querySelector('.trend-total')).toHaveTextContent('+€160,00');
    expect(screen.queryByText('Spostati in Nonna')).not.toBeInTheDocument();
    await press('Come si arriva a questa cifra');
    // Spostarli in un bucket che non si vede non è spenderli, ma da qui sono andati via.
    expect(screen.getByText('Spostati in Nonna').parentElement).toHaveTextContent('−€40,00');
    expect(screen.getByText('Senza Nonna')).toBeInTheDocument();
    expect(chart().querySelectorAll('.trend-bar.below.neg')).toHaveLength(1);
    const list=screen.getByRole('region',{name:'Mese per mese'});
    expect(within(list).getAllByRole('button').map(row=>row.textContent)).toEqual(['Agosto 2026+€100,00','Luglio 2026−€40,00','Giugno 2026+€100,00']);
    fireEvent.click(within(list).getByRole('button',{name:/^Luglio/}));
    expect(address()).toBe('/andamento?misura=da-parte&mese=2026-07');
  });

  describe('the buckets to count',()=>{
    type Saved={path:string;inTrends:boolean;done:(failed?:boolean)=>void};
    let saved:Saved[];
    beforeEach(()=>{
      saved=[];
      months[0]!.buckets.push(bucket('old','Vecchio','1000',{archived:true}));
      const answer=apiMock.getMockImplementation()!;
      apiMock.mockImplementation((path:string,request?:{body:string})=>path.endsWith('/trends-visibility')
        ?new Promise<void>((resolve,reject)=>{const {inTrends}=JSON.parse(request!.body) as {inTrends:boolean};saved.push({path,inTrends,done:failed=>{
          if(failed){reject(new Error('offline'));return}
          months=months.map(month=>({...month,buckets:month.buckets.map(item=>path===`/buckets/${item.id}/trends-visibility`?{...item,inTrends}:item)}));
          resolve();
        }})})
        :answer(path));
    });
    const reads=()=>apiMock.mock.calls.filter(([path])=>path==='/trends').length;
    const tick=(name:RegExp)=>within(screen.getByRole('dialog',{name:'Bucket in Andamento'})).getByRole('button',{name});
    const figure=()=>screen.getByRole('region',{name:'Patrimonio oggi',hidden:true}).querySelector('.trend-total');

    it('leaves one out at once, saves in order and reads again only after the last',async()=>{
      open();
      await press('Tutti i bucket');
      expect(within(screen.getByRole('dialog')).getAllByRole('button',{pressed:true}).map(row=>row.textContent)).toEqual(['Risparmi€300,00','NonnaEscluso dalla Home€90,00','VecchioEliminato€0,00']);
      fireEvent.click(tick(/^Nonna/));
      await waitFor(()=>expect(figure()).toHaveTextContent('€300,00'));
      expect(tick(/^Nonna/)).toHaveAttribute('aria-pressed','false');
      expect(screen.getByText('Senza Nonna')).toBeInTheDocument();
      fireEvent.click(tick(/^Vecchio/));
      await waitFor(()=>expect(screen.getByText('Senza 2 bucket')).toBeInTheDocument());
      expect(saved.map(({path,inTrends})=>[path,inTrends])).toEqual([['/buckets/x/trends-visibility',false]]);
      saved[0]!.done();
      await waitFor(()=>expect(saved).toHaveLength(2));
      expect(reads()).toBe(1);
      expect(tick(/^Vecchio/)).toHaveAttribute('aria-pressed','false');
      saved[1]!.done();
      await waitFor(()=>expect(reads()).toBe(2));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Chiudi'}));
      expect(await screen.findByRole('button',{name:'1 bucket su 3'})).toBeInTheDocument();
      expect(screen.getByRole('region',{name:'Composizione del patrimonio'})).not.toHaveTextContent('Nonna');
      // Vale in ogni vista, e nell'elenco completo.
      await press('Entrate');
      expect(screen.getByRole('button',{name:'1 bucket su 3'})).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('link',{name:'Vedi tutte'}));
      expect(await screen.findByText('Senza 2 bucket')).toBeInTheDocument();
    });

    it('puts a tick back when it cannot be saved, and says so',async()=>{
      open();
      await press('Tutti i bucket');
      fireEvent.click(tick(/^Nonna/));
      await waitFor(()=>expect(saved).toHaveLength(1));
      saved[0]!.done(true);
      expect(await within(screen.getByRole('dialog')).findByText('Operazione non riuscita. Riprova.')).toBeInTheDocument();
      expect(tick(/^Nonna/)).toHaveAttribute('aria-pressed','true');
      expect(figure()).toHaveTextContent('€390,00');
    });

    it('keeps at least one, and stays usable when none is left',async()=>{
      months=months.map(month=>({...month,buckets:month.buckets.map(item=>({...item,inTrends:item.id==='x'}))}));
      open();
      await press('1 bucket su 3');
      fireEvent.click(tick(/^Nonna/));
      expect(await screen.findByText('Lascia almeno un bucket.')).toBeInTheDocument();
      expect(saved).toHaveLength(0);
      cleanup();
      // L'ultimo mostrato si può sempre eliminare altrove.
      months=months.map(month=>({...month,buckets:month.buckets.map(item=>({...item,inTrends:false}))}));
      flows=[];
      open();
      expect(await screen.findByRole('button',{name:'0 bucket su 3'})).toBeInTheDocument();
      expect(screen.getByRole('region',{name:'Patrimonio oggi'})).toHaveTextContent('€0,00');
    });
  });

  it('counts a movement in another way, and undoes it to what it was before',async()=>{
    open('/andamento?misura=entrate');
    await press(/^Stipendio/);
    const sheet=await screen.findByRole('dialog',{name:'Stipendio'});
    expect(within(sheet).getByRole('button',{name:/^Entrata/})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(within(sheet).getByRole('button',{name:/^Li avevo già/}));
    expect(await screen.findByText('Ora non viene contato')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(()=>expect(asked().length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('button',{name:'Annulla'}));
    await waitFor(()=>expect(sentChoices()).toEqual([['/operations/Stipendio/counts-as','none'],['/operations/Stipendio/counts-as',null]]));
    await waitFor(()=>expect(screen.queryByText('Ora non viene contato')).not.toBeInTheDocument());
  });

  it('keeps the sheet open when the choice cannot be saved',async()=>{
    const answer=apiMock.getMockImplementation()!;
    apiMock.mockImplementation((path:string)=>path.endsWith('/counts-as')?Promise.reject(new Error('offline')):answer(path));
    open('/andamento?misura=entrate');
    await press(/^Stipendio/);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:/^Li avevo già/}));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Ora non viene contato')).not.toBeInTheDocument();
  });

  it('opens the full list on the same month, and those left out of the count',async()=>{
    open('/andamento?misura=entrate&mese=2026-08');
    expect(await screen.findByRole('link',{name:/1 movimento non contato: \+€7,00/})).toHaveAttribute('href','/andamento/entrate?misura=entrate&mese=2026-08&contati=no');
    await waitFor(()=>expect(asked()).toEqual([{side:'income',from:'2026-08',to:'2026-08',show:'counted',limit:'6'}]));
    fireEvent.click(await screen.findByRole('link',{name:'Vedi tutte'}));
    expect(await screen.findByRole('heading',{name:'Entrate',level:1})).toBeInTheDocument();
    expect(asked().at(-1)).toMatchObject({side:'income',from:'2026-08',to:'2026-08',show:'all',offset:'0'});
  });

  it('groups the full list by month, with totals that do not depend on the rows loaded',async()=>{
    movements=[movement('Stipendio','2026-08-27','100'),movement('Trovati','2026-08-02','700',{countsAs:'none',choice:'none'}),movement('Regalo','2026-07-03','20000')];
    open('/andamento/entrate');
    const august=await screen.findByRole('region',{name:'Agosto 2026'});
    expect(august).toHaveTextContent('+€150,00');
    expect(within(august).getByRole('button',{name:/^Trovati/})).toHaveClass('spare');
    expect(august).toHaveTextContent('Li avevo già, Conto');
    await press('Solo i non contati (1)');
    await waitFor(()=>expect(asked().at(-1)).toMatchObject({show:'uncounted'}));
    expect(await screen.findByText('Non contate, ultimi 12 mesi')).toBeInTheDocument();
  });

  it('hides every amount, on the axis and for screen readers too',async()=>{
    open('/andamento?misura=da-parte',true);
    await press('Come si arriva a questa cifra');
    expect(document.body.textContent).not.toMatch(/€|\d,\d|\dk/);
    for(const element of document.querySelectorAll('[aria-label]'))expect(element.getAttribute('aria-label')).not.toMatch(/€/);
    await press('Entrate');
    await screen.findByRole('button',{name:/^Stipendio/});
    for(const element of document.querySelectorAll('[aria-label]'))expect(element.getAttribute('aria-label')).not.toMatch(/€/);
  });

  it('says when there is nothing yet and when the data cannot be loaded',async()=>{
    flows=[];
    // Un conto nuovo: nessun mese, oppure tanti mesi con i bucket ancora a zero.
    for(const empty of [[],months.map(month=>({...month,totalCents:'0',buckets:[bucket('a','Risparmi','0')]}))]){
      months=empty;
      const page=open();
      expect(await screen.findByText('Nessun andamento disponibile')).toBeInTheDocument();
      page.unmount();
    }
    apiMock.mockRejectedValue(new Error('offline'));
    open();
    expect(await screen.findByText('Non riesco a caricare l’andamento.')).toBeInTheDocument();
  });

  it('shows a period without any movement',async()=>{
    flows=[];movements=[];
    open('/andamento?misura=uscite');
    expect(await screen.findByText('Nessuna uscita in questo periodo.')).toBeInTheDocument();
    expect(screen.getByText('Mese più alto').closest('.tile')).toHaveTextContent('nessuno');
    expect(screen.queryByRole('link',{name:'Vedi tutte'})).not.toBeInTheDocument();
    await press('Da parte');
    expect(screen.getByText('Mese più alto').closest('.tile')).toHaveTextContent('nessuno');
  });
});
