// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Dashboard } from '../../types';
import { renderPage } from '../../test/renderPage';
import { shiftMonth } from '../../lib/planned';
import { monthsFromNow } from '../../lib/updateReminder';
import { BucketEditorPage } from './BucketsSection';

const bucketId='00000000-0000-4000-8000-000000000001';
const dashboard:Dashboard={totalCents:'1000',monthlyChangeCents:'0',buckets:[
  {id:bucketId,name:'Conto',type:'spending',balanceCents:'1000',monthlyChangeCents:'0',plannedExpenseCents:'0',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true,institution:'Fineco',productType:'current_account',logoVersion:'3'},
]};

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:class extends Error{code?:string},newKey:()=> 'k'}));

function renderEditor(path:string){
  return renderPage({path,routes:{'/impostazioni/bucket/nuovo':<BucketEditorPage/>,'/impostazioni/bucket/:id':<BucketEditorPage/>,'/impostazioni/bucket':<p>Elenco</p>}});
}

describe('bucket editor',()=>{
  beforeEach(()=>{apiMock.mockReset();apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(dashboard):Promise.resolve({}))});
  afterEach(cleanup);

  it('previews the bucket live and splits the fields in three tabs',async()=>{
    renderEditor(`/impostazioni/bucket/${bucketId}`);

    const preview=await screen.findByRole('region',{name:'Anteprima del bucket'});
    expect(preview).toHaveTextContent('Conto');
    expect(preview).toHaveTextContent('Fineco Conto corrente');
    expect(screen.getByLabelText('Nome')).toBeVisible();
    expect(screen.getByLabelText('Banca o istituto')).not.toBeVisible();

    fireEvent.click(screen.getByRole('tab',{name:'Posizione'}));
    expect(screen.getByLabelText('Banca o istituto')).toBeVisible();
    expect(screen.getByLabelText('Nome')).not.toBeVisible();

    fireEvent.click(screen.getByRole('tab',{name:'Generale'}));
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Conto Fineco'}});
    expect(preview).toHaveTextContent('Conto Fineco');
  });

  it('saves the fields of every tab, even the hidden ones',async()=>{
    renderEditor(`/impostazioni/bucket/${bucketId}`);
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    fireEvent.click(screen.getByRole('tab',{name:'Posizione'}));
    fireEvent.change(screen.getByLabelText('Riferimento del conto'),{target:{value:'4821'}});
    fireEvent.click(screen.getByRole('tab',{name:'Aspetto'}));
    fireEvent.click(screen.getByRole('button',{name:'Nero'}));
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}`,expect.objectContaining({method:'PATCH'})));
    const body=JSON.parse(apiMock.mock.calls.find(call=>call[0]===`/buckets/${bucketId}`)![1].body);
    expect(body).toMatchObject({name:'Conto',institution:'Fineco',productType:'current_account',accountReference:'4821',logoBackground:'black'});
    expect(await screen.findByText('Elenco')).toBeInTheDocument();
  });

  it('offers every bucket type and starts a new bucket in the colour of its type',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    const preview=await screen.findByRole('region',{name:'Anteprima del bucket'});
    for(const label of ['Spese','Risparmio','Obiettivo','Investimento','Fondo pensione','Contanti','Altro'])expect(screen.getByRole('button',{name:label})).toBeVisible();

    fireEvent.click(screen.getByRole('button',{name:'Contanti'}));
    expect(preview.style.background).toContain('rgb(70, 201, 135)');
    expect(preview).toHaveTextContent('Contanti');
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Cassetto'}});
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/buckets',expect.objectContaining({method:'POST'})));
    expect(JSON.parse(apiMock.mock.calls.find(call=>call[0]==='/buckets')![1].body)).toMatchObject({type:'cash',icon:'💶',color:'#46C987'});
  });

  it('chooses how to follow the market value, only where it makes sense',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    expect(screen.queryByRole('button',{name:'Automatico'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Investimento'}));
    const choice=screen.getByRole('group',{name:'Segui il valore di mercato'});
    expect(choice).toHaveTextContent('NoA manoAutomatico');
    fireEvent.click(screen.getByRole('button',{name:'Automatico'}));
    expect(screen.getByText(/i prezzi arrivano dalla borsa/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'ETF'}});
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/buckets',expect.objectContaining({method:'POST'})));
    expect(JSON.parse(apiMock.mock.calls.find(call=>call[0]==='/buckets')![1].body)).toMatchObject({type:'investment',valueTracking:'automatic'});
  });

  it('asks for the amount and date of a goal only on a goal bucket, and saves them',async()=>{
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve({...dashboard,buckets:[{...dashboard.buckets[0]!,type:'goal',goalTargetCents:'300050',goalDate:'2027-09-30'}]}):Promise.resolve({}));
    renderEditor(`/impostazioni/bucket/${bucketId}`);
    await screen.findByRole('region',{name:'Anteprima del bucket'});

    expect(screen.getByLabelText(/Importo da raggiungere/)).toHaveValue('3000,50');
    expect(screen.getByRole('button',{name:'Entro il: giovedì 30 settembre 2027'})).toHaveTextContent('30 set 2027');
    fireEvent.change(screen.getByLabelText(/Importo da raggiungere/),{target:{value:'4000,25'}});
    fireEvent.click(screen.getByRole('button',{name:/^Entro il:/}));
    fireEvent.click(screen.getByRole('button',{name:'Togli la data'}));
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}`,expect.objectContaining({method:'PATCH'})));
    expect(JSON.parse(apiMock.mock.calls.find(call=>call[0]===`/buckets/${bucketId}`)![1].body)).toMatchObject({type:'goal',goalTargetCents:'400025',goalDate:null});
  });

  it('does not show or send goal fields for other types',async()=>{
    renderEditor(`/impostazioni/bucket/${bucketId}`);
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    expect(screen.queryByLabelText(/Importo da raggiungere/)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}`,expect.objectContaining({method:'PATCH'})));
    expect(JSON.parse(apiMock.mock.calls.find(call=>call[0]===`/buckets/${bucketId}`)![1].body)).not.toHaveProperty('goalTargetCents');
  });

  it('refuses a goal amount of zero on the first tab',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    fireEvent.click(screen.getByRole('button',{name:'Obiettivo'}));
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Vacanze'}});
    fireEvent.change(screen.getByLabelText(/Importo da raggiungere/),{target:{value:'0'}});
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));
    expect(await screen.findByText(/maggiore di zero/)).toBeVisible();
    expect(apiMock).not.toHaveBeenCalledWith('/buckets',expect.anything());
  });

  it('asks for a name on the first tab instead of failing on a hidden field',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    fireEvent.click(screen.getByRole('tab',{name:'Posizione'}));
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));

    expect(await screen.findByText('Dai un nome al bucket.')).toBeVisible();
    expect(screen.getByRole('tab',{name:'Generale'})).toHaveAttribute('aria-selected','true');
    expect(apiMock).not.toHaveBeenCalledWith('/buckets',expect.anything());
  });

  const patched=async()=>{
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}`,expect.objectContaining({method:'PATCH'})));
    return JSON.parse(apiMock.mock.calls.find(call=>call[0]===`/buckets/${bucketId}`)![1].body);
  };
  const withCalendar=()=>apiMock.mockImplementation((path:string)=>Promise.resolve(path==='/dashboard'
    ?{...dashboard,buckets:[{...dashboard.buckets[0]!,updateReminder:{everyMonths:3,nextOn:'2027-01-10',dueOn:null}}]}:{}));

  it('proposes a quarterly reminder for a new pension bucket, and drops it if the type changes back',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    expect(screen.getByRole('button',{name:/Ogni quanto ricordartelo/})).toHaveTextContent('Nessun promemoria');
    fireEvent.click(screen.getByRole('button',{name:'Fondo pensione'}));
    expect(screen.getByRole('button',{name:/Ogni quanto ricordartelo/})).toHaveTextContent('Ogni 3 mesi');
    fireEvent.click(screen.getByRole('button',{name:'Risparmio'}));
    expect(screen.getByRole('button',{name:/Ogni quanto ricordartelo/})).toHaveTextContent('Nessun promemoria');
    fireEvent.click(screen.getByRole('button',{name:'Fondo pensione'}));
    // The default is three months ahead; the calendar moves it to the 15th of the following month.
    fireEvent.click(screen.getByRole('button',{name:/^Prossimo promemoria:/}));
    fireEvent.click(screen.getByRole('button',{name:'Mese successivo'}));
    fireEvent.click(screen.getByRole('button',{name:/^\S+ 15 /}));
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Fondo Cometa'}});
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/buckets',expect.objectContaining({method:'POST'})));
    expect(JSON.parse(apiMock.mock.calls.find(call=>call[0]==='/buckets')![1].body)).toMatchObject({type:'pension',updateReminder:{everyMonths:3,startOn:`${shiftMonth(monthsFromNow(3).slice(0,7),1)}-15`}});
  });

  it('does not send the calendar when only something else changes',async()=>{
    withCalendar();
    renderEditor(`/impostazioni/bucket/${bucketId}`);
    fireEvent.change(await screen.findByLabelText('Nome'),{target:{value:'Conto nuovo'}});
    expect(screen.getByRole('button',{name:/^Prossimo promemoria:/})).toHaveTextContent('10 gen 2027');
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    expect(await patched()).not.toHaveProperty('updateReminder');
  });

  it('removes the calendar with null',async()=>{
    withCalendar();
    renderEditor(`/impostazioni/bucket/${bucketId}`);
    fireEvent.click(await screen.findByRole('button',{name:/Ogni quanto ricordartelo/}));
    fireEvent.click(screen.getByRole('option',{name:'Nessun promemoria'}));
    fireEvent.click(screen.getByRole('button',{name:'Salva modifiche'}));
    expect((await patched()).updateReminder).toBeNull();
  });

  it('proposes the reminder for the pension fund product too, and says so there',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    fireEvent.click(screen.getByRole('tab',{name:'Posizione'}));
    fireEvent.click(screen.getByRole('button',{name:/Tipo di prodotto/}));
    fireEvent.click(screen.getByRole('option',{name:'Fondo pensione'}));
    expect(screen.getByText(/Te lo ricordiamo ogni 3 mesi/)).toBeVisible();
    fireEvent.click(screen.getByRole('tab',{name:'Generale'}));
    // The type does not undo what the product proposed.
    fireEvent.click(screen.getByRole('button',{name:'Risparmio'}));
    expect(screen.getByRole('button',{name:/Ogni quanto ricordartelo/})).toHaveTextContent('Ogni 3 mesi');
  });
});
