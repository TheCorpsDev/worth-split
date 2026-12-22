import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock}=vi.hoisted(()=>({queryMock:vi.fn()}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:vi.fn()}}));
vi.mock('../src/auth.js',()=>({requireAuth:async(request:{userId:string})=>{request.userId='00000000-0000-4000-8000-000000000002'}}));

import { registerNotificationRoutes } from '../src/routes/notifications.js';
import { disabledMailer,type Mailer } from '../src/services/mailer.js';

const enabledMailer:Mailer={enabled:true,send:async()=>{}};
async function createApp(mailer:Mailer){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerNotificationRoutes(app,mailer);await app.ready();
  return app;
}

describe('notification preferences',()=>{
  beforeEach(()=>{queryMock.mockReset();queryMock.mockResolvedValue({rows:[{staleReminder:false,plannedDue:false,balanceReminder:true}]})});

  it('reports whether e-mail can be delivered at all',async()=>{
    expect((await (await createApp(enabledMailer)).inject({method:'GET',url:'/api/notifications'})).json()).toEqual({emailAvailable:true,staleReminder:false,plannedDue:false,balanceReminder:true});
    expect((await (await createApp(disabledMailer)).inject({method:'GET',url:'/api/notifications'})).json()).toEqual({emailAvailable:false,staleReminder:false,plannedDue:false,balanceReminder:true});
  });

  it('saves the switch for the signed-in user only',async()=>{
    const app=await createApp(enabledMailer);
    const response=await app.inject({method:'PUT',url:'/api/notifications',payload:{staleReminder:true}});
    expect(response.statusCode).toBe(200);
    expect(queryMock.mock.calls[0]![1]).toEqual(['00000000-0000-4000-8000-000000000002',true,null,null]);
  });

  it('saves one switch without touching the other',async()=>{
    const app=await createApp(enabledMailer);
    await app.inject({method:'PUT',url:'/api/notifications',payload:{plannedDue:true}});
    expect(queryMock.mock.calls[0]![1]).toEqual(['00000000-0000-4000-8000-000000000002',null,true,null]);
    expect(String(queryMock.mock.calls[0]![0])).toContain('COALESCE($3::boolean, user_settings.notify_planned_due)');
  });

  it('keeps the bucket reminders on for an account with no saved settings, and can mute them',async()=>{
    queryMock.mockResolvedValue({rows:[]});
    const app=await createApp(enabledMailer);
    expect((await app.inject({method:'GET',url:'/api/notifications'})).json().balanceReminder).toBe(true);
    await app.inject({method:'PUT',url:'/api/notifications',payload:{balanceReminder:false}});
    expect(queryMock.mock.calls[1]![1]).toEqual(['00000000-0000-4000-8000-000000000002',null,null,false]);
  });

  it('refuses to switch it on when the server cannot send e-mail, but lets it be switched off',async()=>{
    const app=await createApp(disabledMailer);
    const on=await app.inject({method:'PUT',url:'/api/notifications',payload:{staleReminder:true}});
    expect(on.statusCode).toBe(409);
    expect(on.json()).toEqual({error:'MAIL_NOT_CONFIGURED'});
    expect(queryMock).not.toHaveBeenCalled();
    expect((await app.inject({method:'PUT',url:'/api/notifications',payload:{plannedDue:true}})).statusCode).toBe(409);
    expect((await app.inject({method:'PUT',url:'/api/notifications',payload:{staleReminder:false,plannedDue:false}})).statusCode).toBe(200);
  });

  it('rejects a malformed body',async()=>{
    const app=await createApp(enabledMailer);
    expect((await app.inject({method:'PUT',url:'/api/notifications',payload:{staleReminder:'yes'}})).statusCode).toBe(400);
    expect((await app.inject({method:'PUT',url:'/api/notifications',payload:{}})).statusCode).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });
});
