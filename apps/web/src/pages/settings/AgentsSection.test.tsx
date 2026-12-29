// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { AgentKey } from '../../types';
import { renderPage } from '../../test/renderPage';
import { AgentKeyCreatePage,AgentsPage } from './AgentsSection';

const {apiMock,ApiErrorMock}=vi.hoisted(()=>({
  apiMock:vi.fn(),
  ApiErrorMock:class extends Error{constructor(message:string,readonly status:number,readonly code?:string){super(message)}},
}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:ApiErrorMock,newKey:()=>'k'}));

const TOKEN='wsp_'+'a'.repeat(43);
const writeText=vi.fn<(text:string)=>Promise<void>>();
let stored:AgentKey[];
let answer:{create:()=>Promise<unknown>;revoke:()=>Promise<unknown>};

const agentKey=(changes:Partial<AgentKey>={}):AgentKey=>({id:'k1',name:'Claude sul portatile',lastFour:'x7Qa',createdAt:'2026-01-10T09:00:00.000Z',expiresAt:'2099-01-10T09:00:00.000Z',lastUsedAt:null,...changes});
const calls=(method:string)=>apiMock.mock.calls.filter(([,options])=>options?.method===method);

function setup(path:'/impostazioni/agenti'|'/impostazioni/agenti/nuova',keys:AgentKey[]=[]){
  stored=keys;
  return renderPage({path,routes:{'/impostazioni/agenti':<AgentsPage/>,'/impostazioni/agenti/nuova':<AgentKeyCreatePage/>}});
}
async function fillAndCreate(){
  fireEvent.change(await screen.findByLabelText('Nome'),{target:{value:'  Claude  '}});
  fireEvent.change(screen.getByLabelText('Password'),{target:{value:'password-di-prova'}});
  fireEvent.click(screen.getByRole('button',{name:'Crea chiave'}));
}

beforeEach(()=>{
  document.documentElement.dataset.mobileUi='true';
  writeText.mockReset().mockResolvedValue();
  vi.stubGlobal('navigator',Object.assign(Object.create(window.navigator),{clipboard:{writeText}}));
  answer={create:()=>Promise.resolve({key:agentKey(),token:TOKEN}),revoke:()=>Promise.resolve(undefined)};
  apiMock.mockReset().mockImplementation((_path:string,options?:{method?:string})=>
    options?.method==='POST'?answer.create():options?.method==='DELETE'?answer.revoke():Promise.resolve({keys:stored}));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

describe('AI assistants page',()=>{
  it('is off until a key exists, and says what leaves the server before creating one',async()=>{
    setup('/impostazioni/agenti');
    expect(await screen.findByText('Nessun assistente collegato')).toBeInTheDocument();
    expect(screen.getByText(/non può spostare denaro/)).toBeInTheDocument();
    expect(screen.getByText(/arriva a chi lo fornisce/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link',{name:'Crea chiave'}));
    expect(await screen.findByRole('heading',{name:'Nuova chiave'})).toBeInTheDocument();
    expect(screen.getByText(/arriva a chi lo fornisce/)).toBeInTheDocument();
  });

  it('lists the keys with their last use and expiry',async()=>{
    setup('/impostazioni/agenti',[
      agentKey({lastUsedAt:'2026-01-12T14:30:00.000Z'}),
      agentKey({id:'k2',name:'Vecchio computer',lastFour:'zz_9',expiresAt:'2020-01-10T09:00:00.000Z'}),
      agentKey({id:'k3',name:'Server di casa',expiresAt:null}),
    ]);
    const [used,expired,endless]=await screen.findAllByRole('listitem');
    expect(used).toHaveTextContent('Usata il 12/01/2026');
    expect(used).toHaveTextContent('Scade il 10/01/2099 Finisce con x7Qa');
    expect(expired).toHaveTextContent('Mai usata');
    expect(expired).toHaveTextContent('Scaduta il 10/01/2020');
    expect(expired).toHaveClass('muted');
    expect(endless).toHaveTextContent('Senza scadenza');
    expect(endless).not.toHaveClass('muted');
  });

  it('stops offering new keys at the limit',async()=>{
    setup('/impostazioni/agenti',Array.from({length:10},(_,index)=>agentKey({id:`k${index}`,name:`Chiave ${index}`})));
    expect(await screen.findByRole('status')).toHaveTextContent('10');
    expect(screen.queryByRole('link',{name:'Nuova chiave'})).not.toBeInTheDocument();
  });

  it('says so when the list cannot be loaded, instead of claiming there are no keys',async()=>{
    apiMock.mockRejectedValue(new ApiErrorMock('no',500));
    setup('/impostazioni/agenti');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Nessun assistente collegato')).not.toBeInTheDocument();
  });

  it('revokes a key only after a confirmation',async()=>{
    setup('/impostazioni/agenti',[agentKey(),agentKey({id:'k2',name:'Telefono'})]);
    fireEvent.click(await screen.findByRole('button',{name:'Revoca Telefono'}));
    const sheet=screen.getByRole('dialog');
    expect(sheet).toHaveTextContent('Telefono');
    expect(calls('DELETE')).toHaveLength(0);
    stored=[agentKey()];
    fireEvent.click(within(sheet).getByRole('button',{name:'Revoca'}));
    await waitFor(()=>expect(screen.queryByText('Telefono')).not.toBeInTheDocument());
    expect(calls('DELETE').map(([path])=>path)).toEqual(['/agent-keys/k2']);
    expect(screen.getByText('Claude sul portatile')).toBeInTheDocument();
  });

  it('treats a key revoked elsewhere as revoked, and reports any other failure',async()=>{
    setup('/impostazioni/agenti',[agentKey()]);
    answer.revoke=()=>Promise.reject(new ApiErrorMock('no',500));
    fireEvent.click(await screen.findByRole('button',{name:'Revoca Claude sul portatile'}));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Revoca'}));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Revoca Claude sul portatile',hidden:true})).toBeInTheDocument();
    answer.revoke=()=>Promise.reject(new ApiErrorMock('gone',404));
    stored=[];
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Revoca'}));
    expect(await screen.findByText('Nessun assistente collegato')).toBeInTheDocument();
  });
});

describe('new key',()=>{
  it('lasts a year unless told otherwise, and sends the password with the request',async()=>{
    setup('/impostazioni/agenti/nuova');
    expect(await screen.findByRole('radio',{name:'1 anno'})).toHaveAttribute('aria-checked','true');
    await fillAndCreate();
    await screen.findByRole('heading',{name:'Chiave creata'});
    expect(JSON.parse(calls('POST')[0]![1].body)).toEqual({name:'Claude',expiresIn:'1_year',password:'password-di-prova'});
  });

  it('sends the chosen expiry',async()=>{
    setup('/impostazioni/agenti/nuova');
    fireEvent.click(await screen.findByRole('radio',{name:'Mai'}));
    await fillAndCreate();
    await waitFor(()=>expect(calls('POST')).toHaveLength(1));
    expect(JSON.parse(calls('POST')[0]![1].body)).toMatchObject({expiresIn:'never'});
  });

  it('shows the key once and copies it, the command and the address',async()=>{
    setup('/impostazioni/agenti/nuova');
    await fillAndCreate();
    expect(await screen.findByText(TOKEN)).toBeInTheDocument();
    expect(screen.getByText(/non potrai più vederla/)).toBeInTheDocument();
    const address=`${window.location.origin}/api/mcp`;
    fireEvent.click(screen.getByRole('button',{name:'Copia la chiave'}));
    expect(await screen.findByText('Chiave copiata.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Copia il comando'}));
    expect(await screen.findByText(/Comando copiato/)).toBeInTheDocument();
    expect(screen.queryByText('Chiave copiata.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Copia l’indirizzo'}));
    expect(await screen.findByText('Indirizzo copiato.')).toBeInTheDocument();
    expect(writeText.mock.calls.map(([text])=>text)).toEqual([TOKEN,`claude mcp add --transport http --scope user worth-split ${address} --header "Authorization: Bearer ${TOKEN}"`,address]);

    stored=[agentKey()];
    fireEvent.click(screen.getByRole('button',{name:'Fatto'}));
    expect(await screen.findByText('Claude sul portatile')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(TOKEN);
  });

  it('forgets the key when leaving the page',async()=>{
    const {client}=setup('/impostazioni/agenti/nuova');
    await fillAndCreate();
    await screen.findByText(TOKEN);
    fireEvent.click(screen.getByRole('button',{name:'Fatto'}));
    await screen.findByRole('heading',{name:'Assistenti AI'});
    await waitFor(()=>expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it('asks to copy by hand when the browser refuses',async()=>{
    writeText.mockRejectedValue(new Error('denied'));
    setup('/impostazioni/agenti/nuova');
    await fillAndCreate();
    fireEvent.click(await screen.findByRole('button',{name:'Copia la chiave'}));
    expect(await screen.findByText(/Copia non riuscita/)).toBeInTheDocument();
    expect(screen.getByText(TOKEN)).toBeInTheDocument();
  });

  it.each([
    ['a wrong password',400,'CURRENT_PASSWORD_INVALID','La password non è corretta.'],
    ['too many keys',409,'AGENT_KEY_LIMIT',/10/],
    ['too many attempts',429,undefined,/Troppi tentativi/],
    ['anything else',500,undefined,'Impossibile creare la chiave. Riprova.'],
  ])('explains %s and keeps what was typed',async(_case,status,code,message)=>{
    answer.create=()=>Promise.reject(new ApiErrorMock('raw server text',status,code));
    setup('/impostazioni/agenti/nuova');
    await fillAndCreate();
    const alert=await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent('raw server text');
    expect(screen.getByLabelText('Nome')).toHaveValue('  Claude  ');
  });
});
