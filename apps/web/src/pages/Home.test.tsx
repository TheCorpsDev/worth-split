// @vitest-environment jsdom

import type { ReactNode } from 'react';
import { act,cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { DragEndEvent } from '@dnd-kit/core';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Dashboard,PlannedExpensesResponse } from '../types';
import { renderPage } from '../test/renderPage';
import { Home } from './Home';

const firstBucketId='00000000-0000-4000-8000-000000000001';
const secondBucketId='00000000-0000-4000-8000-000000000002';
const dashboard:Dashboard={
  totalCents:'30000',
  monthlyChangeCents:'12345',
  buckets:[
    {id:firstBucketId,name:'Spese',type:'spending',balanceCents:'10000',monthlyChangeCents:'0',plannedExpenseCents:'2500',currency:'EUR',icon:'wallet',color:'#FF826F',monthlyTargetCents:null,sortOrder:0,includeInTotal:true},
    {id:secondBucketId,name:'Risparmi',type:'saving',balanceCents:'20000',monthlyChangeCents:'0',currency:'EUR',icon:'piggy-bank',color:'#B49CFF',monthlyTargetCents:null,sortOrder:1,includeInTotal:true},
  ],
};
const planned:PlannedExpensesResponse={
  expenses:[
    {id:'p1',name:'Luce',description:null,category:'other',bucketId:firstBucketId,bucketName:'Spese',bucketIcon:null,bucketType:'spending',bucketColor:'#FF826F',amountCents:'4000',configuredAmountCents:'4000',amountMode:'estimated',frequency:'monthly',dueRule:'month',dueDay:null,dueDate:null,startMonth:'2026-01',durationMonths:null,archivedAt:null,includedInEstimatedTotal:true,period:'2026-08',status:'open',actualAmountCents:'1500',paymentCount:1,completedAt:null},
    {id:'p2',name:'Palestra',description:null,category:'subscription',bucketId:firstBucketId,bucketName:'Spese',bucketIcon:null,bucketType:'spending',bucketColor:'#FF826F',amountCents:'9900',configuredAmountCents:'9900',amountMode:'fixed',frequency:'monthly',dueRule:'month',dueDay:null,dueDate:null,startMonth:'2026-01',durationMonths:null,archivedAt:null,includedInEstimatedTotal:false,period:'2026-08',status:'open',actualAmountCents:'0',paymentCount:0,completedAt:null},
  ],
  endedExpenses:[],
};

const {apiMock,dndHarness}=vi.hoisted(()=>({
  apiMock:vi.fn(),
  dndHarness:{onDragEnd:undefined as ((event:DragEndEvent)=>void)|undefined},
}));

vi.mock('../lib/api',()=>({api:apiMock,newKey:()=> '00000000-0000-4000-8000-000000000099'}));
vi.mock('@dnd-kit/core',async importOriginal=>{
  const actual=await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...actual,
    DndContext:({children,onDragEnd}:{children:ReactNode;onDragEnd?:(event:DragEndEvent)=>void})=>{dndHarness.onDragEnd=onDragEnd;return <>{children}</>},
    DragOverlay:({children}:{children:ReactNode})=><>{children}</>,
  };
});
vi.mock('@dnd-kit/sortable',async importOriginal=>{
  const actual=await importOriginal<typeof import('@dnd-kit/sortable')>();
  return {
    ...actual,
    SortableContext:({children}:{children:ReactNode})=><>{children}</>,
    useSortable:()=>({attributes:{role:'button'},listeners:{},setNodeRef:()=>undefined,setActivatorNodeRef:()=>undefined,transform:null,transition:undefined,isDragging:false}),
  };
});

function renderHome(){return renderPage({routes:{'/':<Home/>,'/bucket/:id':<p>Dettaglio aperto</p>}})}

describe('Home',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    dndHarness.onDragEnd=undefined;
    apiMock.mockImplementation(async(path:string,init?:RequestInit)=>{
      if(path==='/dashboard')return dashboard;
      if(path.startsWith('/planned-expenses?'))return planned;
      if(path==='/trends')return {months:[]};
      if(path==='/auth/me')return {user:{id:'u1',email:'giulia@example.com',role:'user',firstName:'Giulia',lastName:null,gender:null,isActive:true,mustChangePassword:false}};
      if(path==='/buckets/order'&&init?.method==='PUT')return undefined;
      throw new Error(`Unexpected API request: ${path}`);
    });
  });

  afterEach(cleanup);

  it('shows the net worth, the residual still due this month and what remains after it',async()=>{
    renderHome();

    const hero=await screen.findByLabelText('Patrimonio');
    expect(hero).toHaveTextContent('€300,00');
    expect(hero).toHaveTextContent('+123,45');
    const due=screen.getByLabelText('Spese previste del mese');
    // Only the included estimate counts, and only its residual (40 − 15).
    await waitFor(()=>expect(due).toHaveTextContent(/Da pagare a \S+ 1/));
    expect(due).toHaveTextContent('€25,00');
    expect(due).toHaveTextContent('€275,00');
    expect(await screen.findByText('Ciao, Giulia')).toBeInTheDocument();
  });

  it('draws the last twelve months as bars that start from zero, on the phone and on the desktop',async()=>{
    const totals=['99900','0','5000','10000','10000','10000','10000','10000','10000','10000','10000','15000','20000'];
    const fallback=apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async(path:string,init?:RequestInit)=>path==='/trends'?{months:totals.map((totalCents,index)=>({month:`${index===0?2025:2026}-${String(index===0?12:index).padStart(2,'0')}`,totalCents,buckets:[]}))}:fallback(path,init));
    const heights=()=>[...document.querySelectorAll<HTMLElement>('.month-bars span')].map(bar=>bar.style.height);
    for(const mobileUi of ['true','false']){
      document.documentElement.dataset.mobileUi=mobileUi;
      renderHome();
      // The month before the last twelve is left out, so it does not flatten the others.
      await waitFor(()=>expect(heights()).toEqual(['0%','25%',...Array<string>(8).fill('50%'),'75%','100%']));
      cleanup();
    }
    delete document.documentElement.dataset.mobileUi;
  });

  it('leaves the bars out until there are two months to compare',async()=>{
    const fallback=apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async(path:string,init?:RequestInit)=>path==='/trends'?{months:[{month:'2026-07',totalCents:'30000',buckets:[]}]}:fallback(path,init));
    const {client}=renderHome();
    await screen.findByLabelText('Patrimonio');
    await waitFor(()=>expect(client.getQueryState(['trends'])?.status).toBe('success'));
    expect(document.querySelector('.month-bars')).not.toBeInTheDocument();
  });

  it('marks the market values that follow the exchange, not the ones typed by hand',async()=>{
    const value={valuedOn:'2026-07-01',valueCents:'22000',balanceCents:'20000'};
    const withValues=(first:string|null,second:string|null):Dashboard=>({...dashboard,buckets:[{...dashboard.buckets[0]!,plannedExpenseCents:'0',marketValue:{...value,investedCents:first}},{...dashboard.buckets[1]!,marketValue:{...value,investedCents:second}}]});
    const fallback=apiMock.getMockImplementation()!;
    apiMock.mockImplementation(async(path:string,init?:RequestInit)=>path==='/dashboard'?withValues(null,'20000'):fallback(path,init));
    renderHome();
    const automatic=await screen.findByRole('link',{name:'Apri Risparmi'});
    expect(automatic).toHaveTextContent('Vale €220');
    expect(automatic.querySelector('.bucket-bar > span')).toBeInTheDocument();
    expect(within(automatic).getByLabelText('Si aggiorna da solo')).toBeInTheDocument();
    const manual=screen.getByRole('link',{name:'Apri Spese'});
    expect(manual).toHaveTextContent('Vale');
    expect(within(manual).queryByLabelText('Si aggiorna da solo')).not.toBeInTheDocument();
  });

  it('explains on desktop how the month adds up',async()=>{
    document.documentElement.dataset.mobileUi='false';
    renderHome();
    const row=(label:string)=>screen.getAllByText(label).find(element=>element.tagName==='DT')?.nextElementSibling;
    await waitFor(()=>expect(row('Spese aperte')).toHaveTextContent('1'));
    expect(row('Patrimonio oggi')).toHaveTextContent('€300,00');
    expect(row('Da pagare')).toHaveTextContent('−€25,00');
    expect(row('Bucket scoperti')).toBeInTheDocument();
    delete document.documentElement.dataset.mobileUi;
  });

  it('shows on each tile what is left after this month\'s planned expenses',async()=>{
    renderHome();
    const spending=await screen.findByRole('link',{name:'Apri Spese'});
    expect(within(spending).getByText('Restano')).toBeInTheDocument();
    expect(within(spending).getByText('€75,00')).toBeInTheDocument();
    expect(within(spending).getByTitle('Spese previste del mese: €25,00')).toBeInTheDocument();
    expect(within(screen.getByRole('link',{name:'Apri Risparmi'})).getByText('Nessuna spesa prevista')).toBeInTheDocument();
  });

  it('opens a bucket from its tile',async()=>{
    renderHome();
    fireEvent.click(await screen.findByRole('link',{name:'Apri Risparmi'}));
    expect(await screen.findByText('Dettaglio aperto')).toBeInTheDocument();
  });

  it('keeps the same tiles while reordering, and saves as soon as one is dropped',async()=>{
    renderHome();
    fireEvent.click(await screen.findByRole('button',{name:'Riordina'}));
    expect(screen.getByRole('status')).toHaveTextContent('Tieni premuto un bucket');
    // Same tiles as before, but a tap opens nothing until "Fatto".
    fireEvent.click(screen.getByRole('link',{name:'Apri Risparmi'}));
    expect(screen.queryByText('Dettaglio aperto')).toBeNull();

    act(()=>dndHarness.onDragEnd?.({active:{id:firstBucketId},over:{id:secondBucketId}} as DragEndEvent));
    const grid=document.querySelector<HTMLElement>('.bucket-grid')!;
    expect(within(grid).getAllByRole('heading',{level:3}).map(heading=>heading.textContent)).toEqual(['Risparmi','Spese']);
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/buckets/order',{method:'PUT',body:JSON.stringify({ids:[secondBucketId,firstBucketId]})}));

    fireEvent.click(screen.getByRole('button',{name:'Fatto'}));
    fireEvent.click(screen.getByRole('link',{name:'Apri Risparmi'}));
    expect(await screen.findByText('Dettaglio aperto')).toBeInTheDocument();
  });

  it('puts the tiles back when the new order cannot be saved',async()=>{
    const normal=apiMock.getMockImplementation()!;
    apiMock.mockImplementation((path:string,init?:RequestInit)=>path==='/buckets/order'?Promise.reject(new Error('offline')):normal(path,init));
    renderHome();
    await screen.findByRole('link',{name:'Apri Spese'});
    act(()=>dndHarness.onDragEnd?.({active:{id:firstBucketId},over:{id:secondBucketId}} as DragEndEvent));
    expect(await screen.findByText(/Impossibile salvare l’ordine/)).toBeInTheDocument();
    const grid=document.querySelector<HTMLElement>('.bucket-grid')!;
    expect(within(grid).getAllByRole('heading',{level:3}).map(heading=>heading.textContent)).toEqual(['Spese','Risparmi']);
  });

  it('marks only the buckets whose balance is waiting for a check',async()=>{
    const [first,...others]=dashboard.buckets;
    apiMock.mockImplementation(async(path:string)=>{
      if(path==='/dashboard')return {...dashboard,buckets:[{...first!,updateReminder:{everyMonths:3,nextOn:'2027-01-10',dueOn:'2026-10-10'}},...others]};
      if(path.startsWith('/planned-expenses?'))return planned;
      return path==='/trends'?{months:[]}:{};
    });
    renderHome();
    expect(await screen.findByRole('link',{name:'Apri Spese, saldo da controllare'})).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Apri Risparmi'})).toBeInTheDocument();
  });
});
