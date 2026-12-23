// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Bucket,Dashboard } from '../../types';
import { renderPage } from '../../test/renderPage';
import { TemplateEditorPage } from './TemplatesSection';

const bucket=(id:string,name:string,sortOrder:number):Bucket=>({id,name,type:'spending',balanceCents:'0',monthlyChangeCents:'0',currency:'EUR',icon:'wallet',color:'#3B82F6',monthlyTargetCents:null,sortOrder,includeInTotal:true});
const [account,savings,leisure]=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
const dashboard:Dashboard={totalCents:'0',monthlyChangeCents:'0',buckets:[bucket(account,'Conto',0),bucket(savings,'Risparmi',1),bucket(leisure,'Svago',2)]};

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:class extends Error{code?:string},newKey:()=> 'k'}));

const templateId='00000000-0000-4000-8000-000000000020';
const stored={id:templateId,name:'Stipendio',mode:'percentage',items:[
  {bucketId:account,amountCents:null,percentageBasisPoints:5000,receivesRemainder:false},
  {bucketId:savings,amountCents:null,percentageBasisPoints:3000,receivesRemainder:true},
  {bucketId:'00000000-0000-4000-8000-0000000000ff',bucketName:'Libretto chiuso',amountCents:null,percentageBasisPoints:2000,receivesRemainder:false},
]};

function renderEditor(path:string){
  return renderPage({path,routes:{'/impostazioni/template/nuovo':<TemplateEditorPage/>,'/impostazioni/template/:id':<TemplateEditorPage/>,'/impostazioni/template':<p>Elenco</p>}});
}

describe('template editor, percentage split',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    apiMock.mockImplementation((path:string)=>path==='/dashboard'?Promise.resolve(dashboard):path==='/templates'?Promise.resolve({templates:[stored]}):Promise.resolve({}));
  });
  afterEach(cleanup);

  it('marks the first bucket with a share as the one taking the leftover cents, and saves it',async()=>{
    renderEditor('/impostazioni/template/nuovo');
    fireEvent.change(await screen.findByLabelText('Nome template'),{target:{value:'50/30/20'}});
    fireEvent.change(screen.getByLabelText('Conto, percentuale'),{target:{value:'50'}});
    fireEvent.change(screen.getByLabelText('Risparmi, percentuale'),{target:{value:'30'}});
    expect(screen.getByText(/Totale 80%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Salva template'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('totalizzare 100%');
    expect(apiMock).not.toHaveBeenCalledWith('/templates',expect.objectContaining({method:'POST'}));

    fireEvent.change(screen.getByLabelText('Svago, percentuale'),{target:{value:'20'}});
    expect(screen.getByText(/Totale 100%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Salva template'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/templates',{method:'POST',body:JSON.stringify({name:'50/30/20',mode:'percentage',items:[
      {bucketId:account,percentageBasisPoints:5000,receivesRemainder:true},
      {bucketId:savings,percentageBasisPoints:3000},
      {bucketId:leisure,percentageBasisPoints:2000},
    ]})}));
  });

  it('keeps the saved remainder bucket and explains a bucket that is no longer active',async()=>{
    renderEditor(`/impostazioni/template/${templateId}`);
    expect(await screen.findByRole('status')).toHaveTextContent('Libretto chiuso');
    // The share of the closed bucket is gone, so the total no longer reaches 100%.
    expect(screen.getByText(/Totale 80%/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Svago, percentuale'),{target:{value:'20'}});
    fireEvent.click(screen.getByRole('button',{name:'Salva template'}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(`/templates/${templateId}`,{method:'PUT',body:JSON.stringify({name:'Stipendio',mode:'percentage',items:[
      {bucketId:account,percentageBasisPoints:5000},
      {bucketId:savings,percentageBasisPoints:3000,receivesRemainder:true},
      {bucketId:leisure,percentageBasisPoints:2000},
    ]})}));
  });
});
