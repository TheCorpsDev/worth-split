// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Dashboard } from '../types';
import { renderPage } from '../test/renderPage';
import { BucketDetail } from './BucketDetail';

const bucketId='00000000-0000-4000-8000-000000000001';
const dashboard:Dashboard={totalCents:'40000',monthlyChangeCents:'0',buckets:[
  {id:bucketId,name:'Spese correnti',type:'spending',balanceCents:'214000',monthlyChangeCents:'0',plannedExpenseCents:'83789',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true},
]};

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,newKey:()=> '00000000-0000-4000-8000-000000000004'}));

function renderBucket(){
  return renderPage({path:`/bucket/${bucketId}`,routes:{'/bucket/:id':<BucketDetail/>,'/':<p>Home</p>,'/impostazioni/bucket/:id':<p>Editor del bucket</p>}});
}

describe('BucketDetail',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(dashboard):Promise.resolve({operationId:'op'}));
  });

  afterEach(cleanup);

  it('shows the balance after the open planned expenses and adds money',async()=>{
    renderBucket();

    expect(await screen.findByText('Previste −837,89')).toBeInTheDocument();
    expect(screen.getByText('Dopo €1.302,11')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'2'}));
    fireEvent.click(screen.getByRole('button',{name:'5'}));
    fireEvent.click(screen.getByRole('button',{name:'0'}));
    expect(screen.getByText('€2.390,00')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nota'),{target:{value:'Rimborso'}});
    fireEvent.click(screen.getByRole('button',{name:'Aggiungi €250,00'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,{method:'POST',body:JSON.stringify({mode:'add',amountCents:'25000',note:'Rimborso',idempotencyKey:'00000000-0000-4000-8000-000000000004'})}));
    expect(await screen.findByText('Home')).toBeInTheDocument();
  });

  describe('first money',()=>{
    beforeEach(()=>apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve({...dashboard,buckets:[{...dashboard.buckets[0]!,balanceCents:'0',plannedExpenseCents:'0',hasMovements:false}]}):Promise.resolve({operationId:'op'})));
    const sent=()=>apiMock.mock.calls.filter(([path])=>String(path).endsWith('/adjust')).map(([,request])=>JSON.parse(request.body));

    it('asks whether it is new before recording it, and sends the answer with the movement',async()=>{
      renderBucket();
      fireEvent.click(await screen.findByRole('button',{name:'5'}));
      fireEvent.click(screen.getByRole('button',{name:'Aggiungi €5,00'}));
      const dialog=await screen.findByRole('dialog',{name:'Primi soldi in Spese correnti'});
      expect(dialog).toHaveTextContent('+€5,00');
      expect(sent()).toEqual([]);
      fireEvent.click(within(dialog).getByRole('button',{name:/^Li avevo già/}));
      expect(await screen.findByText('Home')).toBeInTheDocument();
      expect(sent()).toEqual([expect.objectContaining({mode:'add',amountCents:'500',countsAs:'none'})]);
    });

    it('asks for a first balance too, and closing the question records nothing',async()=>{
      renderBucket();
      fireEvent.click(await screen.findByRole('button',{name:'Imposta'}));
      fireEvent.click(screen.getByRole('button',{name:'5'}));
      fireEvent.click(screen.getByRole('button',{name:/^Imposta €/}));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:'Chiudi'}));
      await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(sent()).toEqual([]);
      fireEvent.click(screen.getByRole('button',{name:/^Imposta €/}));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:/^Sono soldi nuovi/}));
      await waitFor(()=>expect(sent()).toEqual([expect.objectContaining({mode:'set',countsAs:'income'})]));
    });
  });

  describe('protected bucket',()=>{
    beforeEach(()=>apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve({...dashboard,buckets:[{...dashboard.buckets[0]!,withdrawalProtected:true}]}):Promise.resolve({operationId:'op'})));
    const type=(digits:string)=>digits.split('').forEach(digit=>fireEvent.click(screen.getByRole('button',{name:digit})));

    it('shows a padlock next to the name',async()=>{
      renderBucket();
      expect(await screen.findByRole('img',{name:'Protetto da prelievi'})).toBeInTheDocument();
    });

    it('asks before subtracting and sends only after the yes',async()=>{
      renderBucket();
      await screen.findByText('Previste −837,89');
      fireEvent.click(screen.getByRole('button',{name:'Sottrai'}));
      type('200');
      fireEvent.click(screen.getByRole('button',{name:'Sottrai €200,00'}));
      const dialog=await screen.findByRole('dialog',{name:'Bucket protetto'});
      expect(dialog).toHaveTextContent('Il bucket «Spese correnti» è protetto. Vuoi davvero togliere €200,00?');
      expect(apiMock).not.toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.anything());
      fireEvent.click(within(dialog).getByRole('button',{name:'Sì, togli'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.objectContaining({body:expect.stringContaining('"mode":"subtract"')})));
    });

    it('asks when the new balance is lower, not when it is higher or when adding',async()=>{
      renderBucket();
      await screen.findByText('Previste −837,89');
      fireEvent.click(screen.getByRole('button',{name:'Imposta'}));
      type('100');
      fireEvent.click(screen.getByRole('button',{name:/^Imposta €/}));
      expect(await screen.findByRole('dialog',{name:'Bucket protetto'})).toHaveTextContent('Vuoi davvero togliere €2.040,00');
      fireEvent.click(screen.getByRole('button',{name:'Annulla'}));
      expect(apiMock).not.toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.anything());

      fireEvent.click(screen.getByRole('button',{name:'Aggiungi'}));
      fireEvent.click(screen.getByRole('button',{name:/^Aggiungi €/}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.objectContaining({body:expect.stringContaining('"mode":"add"')})));
      expect(screen.queryByRole('dialog',{name:'Bucket protetto'})).not.toBeInTheDocument();
    });
  });

  it('shows the bucket logo next to the name when there is one',async()=>{
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve({...dashboard,buckets:[{...dashboard.buckets[0]!,logoVersion:'7',logoBackground:'black'}]}):Promise.resolve({operationId:'op'}));
    const {container}=renderBucket();

    expect(await screen.findByText('Previste −837,89')).toBeInTheDocument();
    expect(container.querySelector('.bucket-hero .bucket-square.has-logo.bg-black img')).toHaveAttribute('src',`/api/buckets/${bucketId}/logo?v=7`);
  });

  it('edits the bucket in the full editor, which has the logo and the institution',async()=>{
    renderBucket();

    fireEvent.click(await screen.findByRole('button',{name:/Altre azioni/}));
    const edit=screen.getByRole('link',{name:/Modifica bucket/});
    expect(edit).toHaveAttribute('href',`/impostazioni/bucket/${bucketId}`);
    fireEvent.click(edit);
    expect(await screen.findByText('Editor del bucket')).toBeInTheDocument();
  });

  it('sets an exact balance through the server-side "set" mode',async()=>{
    renderBucket();

    fireEvent.click(await screen.findByRole('button',{name:'Imposta'}));
    fireEvent.change(screen.getByLabelText('Nuovo saldo'),{target:{value:'2000'}});
    fireEvent.click(screen.getByRole('button',{name:'Imposta €2.000,00'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.objectContaining({body:expect.stringContaining('"mode":"set","amountCents":"200000"')})));
  });

  it('does not let a subtraction take the balance below zero',async()=>{
    renderBucket();

    fireEvent.click(await screen.findByRole('button',{name:'Sottrai'}));
    fireEvent.change(screen.getByLabelText('Importo'),{target:{value:'3000'}});
    fireEvent.click(screen.getByRole('button',{name:'Sottrai €3.000,00'}));

    expect(await screen.findByText('Il saldo non può diventare negativo.')).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.anything());
  });

  it('excludes the bucket from the total from the actions sheet',async()=>{
    renderBucket();

    fireEvent.click(await screen.findByRole('button',{name:/Altre azioni/}));
    fireEvent.click(screen.getByRole('button',{name:/Escludi dal patrimonio/}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/total-visibility`,{method:'PATCH',body:JSON.stringify({includeInTotal:false})}));
  });

  it('asks to check the balance when the reminder is waiting, and confirms it without a movement',async()=>{
    const due:Dashboard={...dashboard,buckets:[{...dashboard.buckets[0]!,updateReminder:{everyMonths:3,nextOn:'2027-01-10',dueOn:'2026-10-10'}}]};
    let answered=false;
    apiMock.mockImplementation((path:string)=>{
      if(path.endsWith('/confirm-balance')){answered=true;return Promise.resolve(undefined)}
      return Promise.resolve(answered?dashboard:due);
    });
    renderBucket();

    expect(await screen.findByText('Il saldo è ancora giusto?')).toBeInTheDocument();
    // The balance is about to be replaced, not increased.
    expect(screen.getByRole('button',{name:'Imposta'})).toHaveAttribute('aria-pressed','true');
    // Nothing typed yet: the new balance is the current one, not zero.
    expect(screen.getAllByText('€2.140,00').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button',{name:'Sì, confermo'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/buckets/${bucketId}/confirm-balance`,{method:'POST'}));
    await waitFor(()=>expect(screen.queryByText('Il saldo è ancora giusto?')).not.toBeInTheDocument());
    expect(apiMock).not.toHaveBeenCalledWith(`/buckets/${bucketId}/adjust`,expect.anything());
  });

  it('stays silent between two reminders',async()=>{
    apiMock.mockResolvedValue({...dashboard,buckets:[{...dashboard.buckets[0]!,updateReminder:{everyMonths:3,nextOn:'2027-01-10',dueOn:null}}]});
    renderBucket();
    expect(await screen.findByRole('button',{name:'Aggiungi'})).toHaveAttribute('aria-pressed','true');
    expect(screen.queryByText('Il saldo è ancora giusto?')).not.toBeInTheDocument();
  });
});
