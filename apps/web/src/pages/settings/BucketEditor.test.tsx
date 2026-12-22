// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Dashboard } from '../../types';
import { renderPage } from '../../test/renderPage';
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
    expect(preview).toHaveTextContent('Fineco · Conto corrente');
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

  it('asks for a name on the first tab instead of failing on a hidden field',async()=>{
    renderEditor('/impostazioni/bucket/nuovo');
    await screen.findByRole('region',{name:'Anteprima del bucket'});
    fireEvent.click(screen.getByRole('tab',{name:'Posizione'}));
    fireEvent.click(screen.getByRole('button',{name:'Crea bucket'}));

    expect(await screen.findByText('Dai un nome al bucket.')).toBeVisible();
    expect(screen.getByRole('tab',{name:'Generale'})).toHaveAttribute('aria-selected','true');
    expect(apiMock).not.toHaveBeenCalledWith('/buckets',expect.anything());
  });
});
