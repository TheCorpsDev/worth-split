// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Bucket,Dashboard,Institution } from '../../types';
import { renderPage } from '../../test/renderPage';
import { InstitutionsPage } from './InstitutionsSection';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:class extends Error{code?:string},newKey:()=>'key-1'}));

const bucket=(id:string,name:string,balanceCents:string,extra:Partial<Bucket>={}):Bucket=>({id,name,type:'saving',balanceCents,monthlyChangeCents:'0',plannedExpenseCents:'0',currency:'EUR',icon:'piggy',color:'#3B82F6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true,institution:'Fineco',...extra});
const holidays=bucket('b1','Vacanze','1730000');
const small=bucket('b2','Salvadanaio','1000');
const dashboard:Dashboard={totalCents:'1731000',monthlyChangeCents:'0',buckets:[holidays,small]};
const institution=(actual:string|null,difference:string|null):Institution=>({name:'Fineco',balanceCents:'1731000',bucketCount:2,bucketIds:['b1','b2'],actualBalanceCents:actual,checkedAt:actual?'2026-12-20T10:00:00Z':null,differenceCents:difference});

function setup(institutions:Institution[]){
  apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(dashboard):path==='/institutions'?Promise.resolve({institutions}):Promise.resolve({}));
  return renderPage({path:'/impostazioni/istituti',routes:{'/impostazioni/istituti':<InstitutionsPage/>}});
}
const adjustCall=()=>apiMock.mock.calls.find(call=>String(call[0]).endsWith('/adjust'));

describe('align with the bank',()=>{
  beforeEach(()=>apiMock.mockReset());
  afterEach(cleanup);

  it('offers Align only when the check found a difference',async()=>{
    setup([institution('1731000','0')]);
    await screen.findByText('Torna');
    expect(screen.queryByRole('button',{name:/Allinea/})).toBeNull();
  });

  it('does not offer Align before any check',async()=>{
    setup([institution(null,null)]);
    await screen.findByText('Verifica con il saldo in banca');
    expect(screen.queryByRole('button',{name:/Allinea/})).toBeNull();
  });

  it('previews the new balance and records a normal subtraction with a note',async()=>{
    setup([institution('1726000','-5000')]);
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    const dialog=await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('€50,00 in meno');
    expect(within(dialog).getByRole('button',{name:'Registra rettifica'})).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('button',{name:/Vacanze/}));
    expect(within(dialog).getByRole('status')).toHaveTextContent('€17.300,00');
    expect(within(dialog).getByRole('status')).toHaveTextContent('€17.250,00');
    fireEvent.click(within(dialog).getByRole('button',{name:'Registra rettifica'}));

    await waitFor(()=>expect(adjustCall()).toBeTruthy());
    expect(adjustCall()![0]).toBe('/buckets/b1/adjust');
    expect(JSON.parse(adjustCall()![1].body)).toEqual({mode:'subtract',amountCents:'5000',note:'Allineamento con la banca',idempotencyKey:'key-1'});
  });

  it('adds when the bank holds more than the buckets',async()=>{
    setup([institution('1736000','5000')]);
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    const dialog=await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button',{name:/Salvadanaio/}));
    expect(within(dialog).getByRole('status')).toHaveTextContent('€60,00');
    fireEvent.click(within(dialog).getByRole('button',{name:'Registra rettifica'}));
    await waitFor(()=>expect(adjustCall()).toBeTruthy());
    expect(JSON.parse(adjustCall()![1].body)).toMatchObject({mode:'add',amountCents:'5000'});
  });

  it('does not offer a bucket that would go below zero',async()=>{
    setup([institution('1726000','-5000')]);
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    const dialog=await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button',{name:/Salvadanaio/})).toBeDisabled();
    expect(within(dialog).getByRole('button',{name:/Vacanze/})).toBeEnabled();
  });

  it('asks once more before taking money from a protected bucket, not when adding',async()=>{
    const guarded={...dashboard,buckets:[{...holidays,withdrawalProtected:true},small]};
    const open=async(difference:string)=>{
      apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(guarded):path==='/institutions'?Promise.resolve({institutions:[institution('1726000',difference)]}):Promise.resolve({}));
      renderPage({path:'/impostazioni/istituti',routes:{'/impostazioni/istituti':<InstitutionsPage/>}});
      fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:/Vacanze/}));
      fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
    };
    await open('-5000');
    expect(await screen.findByText(/«Vacanze» è protetto/)).toHaveTextContent('€50,00');
    expect(adjustCall()).toBeUndefined();
    fireEvent.click(screen.getByRole('button',{name:'Annulla'}));
    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('€17.250,00');
    fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
    fireEvent.click(screen.getByRole('button',{name:'Sì, procedi'}));
    await waitFor(()=>expect(adjustCall()).toBeTruthy());

    cleanup();apiMock.mockReset();
    await open('5000');
    await waitFor(()=>expect(adjustCall()).toBeTruthy());
    expect(screen.queryByText(/è protetto/)).toBeNull();
  });

  it('asks whether the money is new when it is the first one of the bucket',async()=>{
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve({...dashboard,buckets:[holidays,{...small,balanceCents:'0',hasMovements:false}]}):path==='/institutions'?Promise.resolve({institutions:[institution('1736000','5000')]}):Promise.resolve({}));
    renderPage({path:'/impostazioni/istituti',routes:{'/impostazioni/istituti':<InstitutionsPage/>}});
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button',{name:/Salvadanaio/}));
    fireEvent.click(screen.getByRole('button',{name:'Registra rettifica'}));
    const question=await screen.findByRole('dialog',{name:'Primi soldi in Salvadanaio'});
    expect(adjustCall()).toBeUndefined();
    fireEvent.click(within(question).getByRole('button',{name:/^Li avevo già/}));
    await waitFor(()=>expect(JSON.parse(adjustCall()![1].body)).toMatchObject({mode:'add',amountCents:'5000',countsAs:'none'}));
  });

  it('changes nothing when the sheet is closed without confirming',async()=>{
    setup([institution('1726000','-5000')]);
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    const dialog=await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button',{name:/Vacanze/}));
    fireEvent.click(within(dialog).getByRole('button',{name:'Annulla'}));
    expect(adjustCall()).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the sheet open and shows the error when the adjustment fails',async()=>{
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(dashboard):path==='/institutions'?Promise.resolve({institutions:[institution('1726000','-5000')]}):String(path).endsWith('/adjust')?Promise.reject(new Error('boom')):Promise.resolve({}));
    renderPage({path:'/impostazioni/istituti',routes:{'/impostazioni/istituti':<InstitutionsPage/>}});
    fireEvent.click(await screen.findByRole('button',{name:'Allinea'}));
    const dialog=await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button',{name:/Vacanze/}));
    fireEvent.click(within(dialog).getByRole('button',{name:'Registra rettifica'}));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Impossibile registrare la rettifica');
  });
});
