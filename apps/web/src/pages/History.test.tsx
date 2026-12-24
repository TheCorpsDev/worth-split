// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Operation } from '../types';
import { renderPage } from '../test/renderPage';
import { History } from './History';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,ApiError:class extends Error{constructor(public status:number,public code:string){super(code)}}}));

class ImmediateIntersectionObserver {
  private connected=true;

  constructor(private readonly callback:IntersectionObserverCallback){}

  observe(){
    queueMicrotask(()=>{
      if(this.connected)this.callback([{isIntersecting:true} as IntersectionObserverEntry],this as unknown as IntersectionObserver);
    });
  }

  disconnect(){this.connected=false}
  unobserve(){}
  takeRecords(){return []}
}

const operations:Operation[]=[
  {id:'op-1',kind:'distribution',note:'Template: Stipendio',occurredAt:'2026-08-24T12:00:00.000Z',entries:[
    {bucketId:'bucket-1',bucketName:'Risparmi',bucketIcon:'',bucketType:'saving',amountCents:'75000',balanceAfterCents:'75000'},
    {bucketId:'bucket-2',bucketName:'Spese',bucketIcon:'',bucketType:'spending',amountCents:'15000',balanceAfterCents:'15000'},
  ]},
  {id:'op-2',kind:'transfer',note:'Weekend',occurredAt:'2026-08-20T12:00:00.000Z',entries:[
    {bucketId:'bucket-2',bucketName:'Spese',bucketIcon:'',bucketType:'spending',amountCents:'-5000',balanceAfterCents:'10000'},
    {bucketId:'bucket-1',bucketName:'Risparmi',bucketIcon:'',bucketType:'saving',amountCents:'5000',balanceAfterCents:'80000'},
  ]},
  {id:'op-3',kind:'adjustment',note:null,occurredAt:'2026-08-18T12:00:00.000Z',entries:[
    {bucketId:'bucket-2',bucketName:'Spese',bucketIcon:'',bucketType:'spending',amountCents:'-4500',balanceAfterCents:'5500'},
  ]},
];

function renderHistory(path='/storico'){return renderPage({path,routes:{'/storico':<History/>}})}

describe('History',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    vi.stubGlobal('IntersectionObserver',ImmediateIntersectionObserver);
  });

  afterEach(()=>{
    cleanup();
    vi.unstubAllGlobals();
  });

  it('stops automatic pagination after a failed next page and offers a manual retry',async()=>{
    let operationRequests=0;
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
      if(path.startsWith('/operations?')){
        operationRequests+=1;
        if(operationRequests===1)return Promise.resolve({operations:[operations[2]],hasMore:true,availableYears:[2026]});
        return Promise.reject(new Error('NETWORK_ERROR'));
      }
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderHistory();

    const retry=await screen.findByRole('button',{name:'Riprova a caricare'},{timeout:4000});
    expect(operationRequests).toBe(2);

    await new Promise(resolve=>setTimeout(resolve,25));
    expect(operationRequests).toBe(2);

    fireEvent.click(retry);
    await waitFor(()=>expect(operationRequests).toBe(3));
  });

  it('summarises each operation and filters them by kind and text',async()=>{
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
      if(path.startsWith('/operations?'))return Promise.resolve({operations,hasMore:false,availableYears:[2026]});
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderHistory();

    expect(await screen.findByText('Distribuzione')).toBeInTheDocument();
    expect(screen.getByLabelText(/Bucket destinatari/)).toHaveAccessibleName(/Risparmi \+€750,00.*Spese \+€150,00/);
    expect(screen.getByText('+€900,00')).toBeInTheDocument();
    expect(screen.getByText('Spese → Risparmi')).toBeInTheDocument();
    expect(screen.getByText('Weekend')).toBeInTheDocument();
    expect(screen.getByText('€50,00')).toBeInTheDocument();
    expect(screen.getByText('−€45,00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button',{name:'Trasferimenti'}));
    expect(screen.queryByText('Distribuzione')).not.toBeInTheDocument();
    expect(screen.getByText('Trasferimento')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button',{name:'Tutti'}));
    fireEvent.click(screen.getByRole('button',{name:'Cerca'}));
    fireEvent.change(screen.getByLabelText('Cerca nei movimenti'),{target:{value:'stipendio'}});
    expect(screen.getByText('Distribuzione')).toBeInTheDocument();
    expect(screen.queryByText('Trasferimento')).not.toBeInTheDocument();
  });

  it('shows amount and share of every bucket when a distribution is opened',async()=>{
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
      if(path.startsWith('/operations?'))return Promise.resolve({operations,hasMore:false,availableYears:[2026]});
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderHistory();

    const toggle=await screen.findByRole('button',{name:/Distribuzione/});
    expect(toggle).toHaveAttribute('aria-expanded','false');
    expect(screen.queryByRole('region',{name:'Dettaglio distribuzione'})).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded','true');
    const detail=screen.getByRole('region',{name:'Dettaglio distribuzione'});
    const rows=within(detail).getAllByRole('listitem');
    expect(rows.map(row=>row.textContent)).toEqual(['Risparmi83,3%€750,00','Spese16,7%€150,00']);

    fireEvent.click(toggle);
    expect(screen.queryByRole('region',{name:'Dettaglio distribuzione'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:/Trasferimento/})).not.toBeInTheDocument();
  });

  it('starts filtered on the bucket opened from its detail page',async()=>{
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
      if(path.startsWith('/operations?'))return Promise.resolve({operations:[],hasMore:false,availableYears:[]});
      throw new Error(`Unexpected API request: ${path}`);
    });

    renderHistory('/storico?bucket=bucket-2');

    await waitFor(()=>expect(apiMock.mock.calls.some(([path])=>String(path).startsWith('/operations?')&&String(path).includes('bucketId=bucket-2'))).toBe(true));
  });

  describe('CSV export',()=>{
    const clicked:{href:string;download:string}[]=[];
    const csvResponse=()=>new Response('\uFEFFData;Ora\r\n',{status:200,headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="movimenti-2026-12-21.csv"'}});
    function setupExport(response:()=>Response=csvResponse){
      clicked.length=0;
      const fetchMock=vi.fn(async()=>response());
      vi.stubGlobal('fetch',fetchMock);
      Object.assign(URL,{createObjectURL:vi.fn(()=>'blob:csv'),revokeObjectURL:vi.fn()});
      vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){clicked.push({href:this.href,download:this.download})});
      apiMock.mockImplementation((path:string)=>{
        if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
        if(path.startsWith('/operations?'))return Promise.resolve({operations,hasMore:false,availableYears:[2026]});
        throw new Error(`Unexpected API request: ${path}`);
      });
      return fetchMock;
    }
    afterEach(()=>{vi.restoreAllMocks()});

    it('exports exactly what the filters and the search show, and downloads the file',async()=>{
      document.documentElement.dataset.mobileUi='true';
      const fetchMock=setupExport();
      renderHistory();
      await screen.findByText('Distribuzione');
      fireEvent.click(screen.getByRole('button',{name:'Trasferimenti'}));
      fireEvent.click(screen.getByRole('button',{name:'Cerca'}));
      fireEvent.change(screen.getByLabelText('Cerca nei movimenti'),{target:{value:'  weekend '}});
      fireEvent.click(screen.getByRole('button',{name:'Esporta in CSV i movimenti filtrati'}));
      await waitFor(()=>expect(clicked).toHaveLength(1));
      expect(fetchMock).toHaveBeenCalledWith('/api/operations/export',expect.objectContaining({method:'POST',credentials:'include',body:JSON.stringify({kind:'transfer',q:'weekend'})}));
      expect(clicked[0]!.download).toBe('movimenti-2026-12-21.csv');
    });

    it('exports everything when nothing is filtered, from the desktop button',async()=>{
      document.documentElement.dataset.mobileUi='false';
      const fetchMock=setupExport();
      renderHistory();
      await screen.findByText('Distribuzione');
      fireEvent.click(screen.getByRole('button',{name:'Esporta in CSV tutti i movimenti'}));
      await waitFor(()=>expect(clicked).toHaveLength(1));
      expect(fetchMock).toHaveBeenCalledWith('/api/operations/export',expect.objectContaining({method:'POST',credentials:'include',body:'{}'}));
    });

    it('explains when the export is refused or fails',async()=>{
      document.documentElement.dataset.mobileUi='true';
      setupExport(()=>new Response(JSON.stringify({error:'EXPORT_TOO_LARGE'}),{status:413}));
      renderHistory();
      await screen.findByText('Distribuzione');
      fireEvent.click(screen.getByRole('button',{name:'Esporta in CSV tutti i movimenti'}));
      expect(await screen.findByRole('alert')).toHaveTextContent('Sono troppi movimenti');
      expect(clicked).toHaveLength(0);
    });
  });

  it('paginates the history on desktop, loading more operations only when needed',async()=>{
    document.documentElement.dataset.mobileUi='false';
    const many=Array.from({length:45},(_,index):Operation=>({id:`op-${index+1}`,kind:'adjustment',note:`Voce ${index+1}`,occurredAt:'2026-08-18T12:00:00.000Z',entries:[{bucketId:'bucket-2',bucketName:'Spese',bucketIcon:'',bucketType:'spending',amountCents:'-100',balanceAfterCents:'0'}]}));
    const offsets:string[]=[];
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({totalCents:'0',monthlyChangeCents:'0',buckets:[]});
      if(path.startsWith('/operations?')){
        const offset=Number(new URLSearchParams(path.split('?')[1]).get('offset'));
        offsets.push(String(offset));
        return Promise.resolve({operations:many.slice(offset,offset+30),hasMore:offset+30<many.length,availableYears:[2026]});
      }
      throw new Error(`Unexpected API request: ${path}`);
    });
    try{
      renderHistory();

      expect(await screen.findByText('Voce 1')).toBeInTheDocument();
      expect(screen.queryByText('Voce 21')).not.toBeInTheDocument();
      expect(screen.getByText('1–20 di 30+')).toBeInTheDocument();
      expect(offsets).toEqual(['0']);

      fireEvent.click(screen.getByRole('button',{name:'Pagina successiva'}));
      expect(await screen.findByText('Voce 21')).toBeInTheDocument();
      await waitFor(()=>expect(offsets).toEqual(['0','30']));
      expect(await screen.findByText('21–40 di 45')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button',{name:'Pagina 3'}));
      expect(await screen.findByText('Voce 45')).toBeInTheDocument();
      expect(screen.getByRole('button',{name:'Pagina successiva'})).toBeDisabled();
    }finally{
      delete document.documentElement.dataset.mobileUi;
    }
  });
});
