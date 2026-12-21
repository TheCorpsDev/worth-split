import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock}=vi.hoisted(()=>({queryMock:vi.fn()}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:vi.fn()}}));
vi.mock('../src/auth.js',()=>({
  requireAuth:async(request:{userId:string;userRole:string})=>{request.userId='00000000-0000-4000-8000-000000000002';request.userRole='user'},
}));

import { registerBucketRoutes } from '../src/routes/buckets.js';
import { parseBackup } from '../src/services/backupFormat.js';

const bucketId='00000000-0000-4000-8000-000000000010';
const input={name:'Fondo emergenza',description:null,type:'saving',icon:'shield',color:'#8B7CF6',monthlyTargetCents:null};

async function createApp(){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerBucketRoutes(app);await app.ready();
  return app;
}

describe('withdrawal protection on buckets',()=>{
  beforeEach(()=>queryMock.mockReset());

  it('changes the protection only when it is sent',async()=>{
    queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId}]});
    const app=await createApp();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:input});
    expect(queryMock.mock.calls[0]?.[1]?.[18]).toBeNull();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,withdrawalProtected:true}});
    expect(queryMock.mock.calls[1]?.[1]?.[18]).toBe(true);
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,withdrawalProtected:false}});
    expect(queryMock.mock.calls[2]?.[1]?.[18]).toBe(false);
    expect(String(queryMock.mock.calls[0]?.[0])).toContain('withdrawal_protected=COALESCE($19::boolean, withdrawal_protected)');
    await app.close();
  });

  it('refuses a value that is not a boolean',async()=>{
    const app=await createApp();
    const response=await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,withdrawalProtected:'yes'}});
    expect(response.statusCode).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
    await app.close();
  });

  it('creates a bucket unprotected unless asked, and lists the flag',async()=>{
    queryMock.mockResolvedValueOnce({rows:[{next:1}]}).mockResolvedValueOnce({rows:[{id:bucketId}]})
      .mockResolvedValueOnce({rows:[{next:2}]}).mockResolvedValueOnce({rows:[{id:bucketId}]});
    const app=await createApp();
    expect((await app.inject({method:'POST',url:'/api/buckets',payload:input})).statusCode).toBe(201);
    expect(queryMock.mock.calls[1]?.[1]?.at(-1)).toBe(false);
    expect((await app.inject({method:'POST',url:'/api/buckets',payload:{...input,withdrawalProtected:true}})).statusCode).toBe(201);
    expect(queryMock.mock.calls[3]?.[1]?.at(-1)).toBe(true);
    queryMock.mockResolvedValueOnce({rows:[]});
    await app.inject({method:'GET',url:'/api/buckets'});
    expect(String(queryMock.mock.calls[4]?.[0])).toContain('withdrawal_protected AS "withdrawalProtected"');
    await app.close();
  });
});

describe('withdrawal protection in backups',()=>{
  const timestamp='2026-08-22T08:00:00.000Z';
  const bucket={legacyId:bucketId,name:'Libretto',description:null,type:'saving',balanceCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',
    monthlyTargetCents:null,sortOrder:0,includeInTotal:true,archivedAt:null,createdAt:timestamp,updatedAt:timestamp};
  const backup=(extra:object)=>({format:'worth-split-backup',exportedAt:timestamp,buckets:[{...bucket,...extra}],operations:[],templates:[],
    settings:{currency:'EUR',locale:'it-IT',theme:'dark',hideAmounts:false,quickAmountsCents:['5000'],updatedAt:timestamp}});

  it('imports older backups as unprotected and keeps the flag when present',()=>{
    expect(parseBackup(backup({})).buckets[0]?.withdrawalProtected).toBe(false);
    expect(parseBackup(backup({withdrawalProtected:true})).buckets[0]?.withdrawalProtected).toBe(true);
    expect(()=>parseBackup(backup({withdrawalProtected:'sì'}))).toThrow();
  });
});
