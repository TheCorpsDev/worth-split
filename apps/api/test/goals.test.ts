import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock,session}=vi.hoisted(()=>({queryMock:vi.fn(),session:{userId:'00000000-0000-4000-8000-000000000002',role:'user'}}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:vi.fn()}}));
vi.mock('../src/auth.js',()=>({
  requireAuth:async(request:{userId:string;userRole:string})=>{request.userId=session.userId;request.userRole=session.role},
}));

import { registerBucketRoutes } from '../src/routes/buckets.js';
import { parseBackup } from '../src/services/backupFormat.js';
import { goalDateSchema } from '../src/services/goals.js';

const bucketId='00000000-0000-4000-8000-000000000010';
const input={name:'Vacanze',description:null,type:'goal',icon:'🎯',color:'#EA6F9A',monthlyTargetCents:null};

async function createApp(){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerBucketRoutes(app);await app.ready();
  return app;
}
const goalParams=(call:number)=>(queryMock.mock.calls[call]?.[1] as unknown[]).slice(21,25);

describe('goal dates',()=>{
  it('accepts real calendar days only',()=>{
    expect(goalDateSchema.safeParse('2027-09-30').success).toBe(true);
    expect(goalDateSchema.safeParse('2028-02-29').success).toBe(true);
    for(const bad of ['2027-02-30','2027-13-01','27-09-30','2027-9-3','domani'])expect(goalDateSchema.safeParse(bad).success).toBe(false);
  });
});

describe('bucket goal fields',()=>{
  beforeEach(()=>{queryMock.mockReset();queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId,next:0}]})});

  it('keeps the stored goal when a client does not send it, and replaces or clears it when sent',async()=>{
    const app=await createApp();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:input});
    expect(goalParams(0)).toEqual([false,null,false,null]);
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,goalTargetCents:'300000',goalDate:'2027-09-30'}});
    expect(goalParams(1)).toEqual([true,'300000',true,'2027-09-30']);
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,goalTargetCents:null,goalDate:null}});
    expect(goalParams(2)).toEqual([true,null,true,null]);
    await app.close();
  });

  it('refuses a zero or malformed target and an impossible date before touching the database',async()=>{
    const app=await createApp();
    for(const payload of [{goalTargetCents:'0'},{goalTargetCents:'-5'},{goalTargetCents:'12,50'},{goalDate:'2027-02-30'}]){
      const response=await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,...payload}});
      expect(response.statusCode).toBe(400);
    }
    expect(queryMock).not.toHaveBeenCalled();
    await app.close();
  });

  it('stores the goal of a new bucket',async()=>{
    const app=await createApp();
    const response=await app.inject({method:'POST',url:'/api/buckets',payload:{...input,goalTargetCents:'300000',goalDate:'2027-09-30'}});
    expect(response.statusCode).toBe(201);
    const insert=queryMock.mock.calls.find(call=>String(call[0]).includes('INSERT INTO buckets'))!;
    expect((insert[1] as unknown[]).slice(-3)).toEqual(['300000','2027-09-30',null]);
    await app.close();
  });
});

describe('goal fields in a backup',()=>{
  const timestamp='2026-01-01T00:00:00.000Z';
  const bucketId='00000000-0000-4000-8000-000000000001';
  const bucket={legacyId:bucketId,name:'Vacanze',description:null,type:'goal',balanceCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',
    monthlyTargetCents:null,sortOrder:0,includeInTotal:true,archivedAt:null,createdAt:timestamp,updatedAt:timestamp};
  const backup=(extra:object)=>({format:'worth-split-backup',exportedAt:timestamp,buckets:[{...bucket,...extra}],operations:[],templates:[],
    settings:{currency:'EUR',locale:'it-IT',theme:'dark',hideAmounts:false,quickAmountsCents:['5000'],updatedAt:timestamp}});

  it('defaults to no goal and validates the fields it finds',()=>{
    expect(parseBackup(backup({})).buckets[0]).toMatchObject({goalTargetCents:null,goalDate:null});
    expect(parseBackup(backup({goalTargetCents:'300000',goalDate:'2027-09-30'})).buckets[0]).toMatchObject({goalTargetCents:'300000',goalDate:'2027-09-30'});
    expect(()=>parseBackup(backup({goalTargetCents:'0'}))).toThrow();
    expect(()=>parseBackup(backup({goalDate:'2027-02-30'}))).toThrow();
  });
});
