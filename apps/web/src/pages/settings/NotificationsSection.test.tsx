// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { NotificationSettings } from '../../types';
import { renderPage } from '../../test/renderPage';
import { NotificationsPage } from './NotificationsSection';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../../lib/api',()=>({api:apiMock,ApiError:class extends Error{code?:string},newKey:()=>'k'}));

let stored:NotificationSettings;
function setup(initial:NotificationSettings){
  stored=initial;
  apiMock.mockImplementation((path:string,options?:{method?:string;body?:string})=>{
    if(path==='/notifications'&&options?.method==='PUT'){stored={...stored,...JSON.parse(options.body!)};return Promise.resolve(stored)}
    return Promise.resolve(stored);
  });
  return renderPage({path:'/impostazioni/notifiche',routes:{'/impostazioni/notifiche':<NotificationsPage/>}});
}
const toggle=()=>screen.findByRole('switch',{name:/Promemoria se non aggiorno da 7 giorni/});

describe('notifications page',()=>{
  beforeEach(()=>{apiMock.mockReset();document.documentElement.dataset.mobileUi='true'});
  afterEach(cleanup);

  it('starts switched off and explains what the email is for, without amounts',async()=>{
    setup({emailAvailable:true,staleReminder:false,plannedDue:false,balanceReminder:true});
    expect(await toggle()).toHaveAttribute('aria-checked','false');
    expect(screen.getByText(/non contengono mai importi/)).toBeInTheDocument();
    expect(screen.getByText(/al massimo una a settimana/)).toBeInTheDocument();
  });

  it('switches the reminder on and off',async()=>{
    setup({emailAvailable:true,staleReminder:false,plannedDue:false,balanceReminder:true});
    fireEvent.click(await toggle());
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/notifications',expect.objectContaining({method:'PUT',body:JSON.stringify({staleReminder:true})})));
    await waitFor(()=>expect(toggle()).resolves.toHaveAttribute('aria-checked','true'));
    fireEvent.click(await toggle());
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/notifications',expect.objectContaining({body:JSON.stringify({staleReminder:false})})));
    await waitFor(()=>expect(toggle()).resolves.toHaveAttribute('aria-checked','false'));
  });

  it('switches the due-date notice on its own, leaving the reminder alone',async()=>{
    setup({emailAvailable:true,staleReminder:true,plannedDue:false,balanceReminder:true});
    const due=await screen.findByRole('switch',{name:/Scadenze delle spese previste/});
    expect(due).toHaveAttribute('aria-checked','false');
    expect(screen.getByText(/mai gli importi/)).toBeInTheDocument();
    fireEvent.click(due);
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/notifications',expect.objectContaining({method:'PUT',body:JSON.stringify({plannedDue:true})})));
    await waitFor(()=>expect(screen.getByRole('switch',{name:/Scadenze/})).toHaveAttribute('aria-checked','true'));
    expect(screen.getByRole('switch',{name:/Promemoria/})).toHaveAttribute('aria-checked','true');
  });

  it('cannot be switched on when the server has no e-mail configured, and says why',async()=>{
    setup({emailAvailable:false,staleReminder:false,plannedDue:false,balanceReminder:true});
    expect(await toggle()).toBeDisabled();
    expect(screen.getByRole('switch',{name:/Scadenze/})).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('non è configurato');
  });

  it('lets an already active reminder be switched off even without e-mail',async()=>{
    setup({emailAvailable:false,staleReminder:true,plannedDue:false,balanceReminder:true});
    expect(await toggle()).toBeEnabled();
  });

  it('shows an error when saving fails',async()=>{
    setup({emailAvailable:true,staleReminder:false,plannedDue:false,balanceReminder:true});
    apiMock.mockImplementation((_path:string,options?:{method?:string})=>options?.method==='PUT'?Promise.reject(new Error('x')):Promise.resolve(stored));
    fireEvent.click(await toggle());
    expect(await screen.findByRole('alert')).toHaveTextContent('Impossibile salvare');
  });
});
