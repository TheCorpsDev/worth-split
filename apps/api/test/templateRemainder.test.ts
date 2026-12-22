import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock,clientQuery}=vi.hoisted(()=>({queryMock:vi.fn(),clientQuery:vi.fn()}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:async()=>({query:clientQuery,release:vi.fn()})}}));
vi.mock('../src/auth.js',()=>({
  requireAuth:async(request:{userId:string;userRole:string})=>{request.userId='00000000-0000-4000-8000-000000000002';request.userRole='user'},
}));

import { registerTemplateRoutes } from '../src/routes/templates.js';
import { parseBackup } from '../src/services/backupFormat.js';

const first='00000000-0000-4000-8000-000000000010';
const second='00000000-0000-4000-8000-000000000011';
const third='00000000-0000-4000-8000-000000000012';
const templateId='00000000-0000-4000-8000-000000000020';

async function createApp(){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerTemplateRoutes(app);await app.ready();
  return app;
}
const split={name:'Stipendio 50/30/20',mode:'percentage',items:[
  {bucketId:first,percentageBasisPoints:5000},
  {bucketId:second,percentageBasisPoints:3000,receivesRemainder:true},
  {bucketId:third,percentageBasisPoints:2000},
]};

describe('remainder bucket of a percentage template',()=>{
  beforeEach(()=>{
    queryMock.mockReset();clientQuery.mockReset();
    clientQuery.mockImplementation(async(sql:string)=>sql.startsWith('INSERT INTO templates')?{rows:[{id:templateId}]}:{rows:[],rowCount:1});
  });

  it('stores which item receives the cents, and only that one',async()=>{
    const app=await createApp();
    const response=await app.inject({method:'POST',url:'/api/templates',payload:split});
    expect(response.statusCode).toBe(201);
    const inserts=clientQuery.mock.calls.filter(([sql])=>String(sql).startsWith('INSERT INTO template_items'));
    expect(inserts.map(([,params])=>(params as unknown[])[6])).toEqual([false,true,false]);
    await app.close();
  });

  it('keeps the same rule when a template is edited',async()=>{
    const app=await createApp();
    const response=await app.inject({method:'PUT',url:`/api/templates/${templateId}`,payload:split});
    expect(response.statusCode).toBe(200);
    const inserts=clientQuery.mock.calls.filter(([sql])=>String(sql).startsWith('INSERT INTO template_items'));
    expect(inserts.map(([,params])=>(params as unknown[])[6])).toEqual([false,true,false]);
    await app.close();
  });

  it('treats an absent choice as no mark, so older clients keep working',async()=>{
    const app=await createApp();
    const items=split.items.map(item=>({bucketId:item.bucketId,percentageBasisPoints:item.percentageBasisPoints}));
    expect((await app.inject({method:'POST',url:'/api/templates',payload:{...split,items}})).statusCode).toBe(201);
    const inserts=clientQuery.mock.calls.filter(([sql])=>String(sql).startsWith('INSERT INTO template_items'));
    expect(inserts.map(([,params])=>(params as unknown[])[6])).toEqual([false,false,false]);
    await app.close();
  });

  it('refuses two remainder buckets, and one on a fixed template',async()=>{
    const app=await createApp();
    const two=split.items.map(item=>({...item,receivesRemainder:true}));
    expect((await app.inject({method:'POST',url:'/api/templates',payload:{...split,items:two}})).statusCode).toBe(400);
    const fixed={name:'Fisso',mode:'fixed',items:[{bucketId:first,amountCents:'1000',receivesRemainder:true}]};
    expect((await app.inject({method:'POST',url:'/api/templates',payload:fixed})).statusCode).toBe(400);
    expect(clientQuery).not.toHaveBeenCalled();
    await app.close();
  });

  it('still requires the percentages to total 100%',async()=>{
    const app=await createApp();
    const items=[{bucketId:first,percentageBasisPoints:5000},{bucketId:second,percentageBasisPoints:3000}];
    expect((await app.inject({method:'POST',url:'/api/templates',payload:{name:'Incompleto',mode:'percentage',items}})).statusCode).toBe(400);
    await app.close();
  });

  it('lists the mark with each item',async()=>{
    queryMock.mockResolvedValue({rows:[]});
    const app=await createApp();
    await app.inject({method:'GET',url:'/api/templates'});
    expect(String(queryMock.mock.calls[0]?.[0])).toContain("'receivesRemainder',i.receives_remainder");
    await app.close();
  });
});

describe('remainder bucket in backups',()=>{
  const timestamp='2026-08-22T08:00:00.000Z';
  const bucket={legacyId:first,name:'Conto',description:null,type:'spending',balanceCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',
    monthlyTargetCents:null,sortOrder:0,includeInTotal:true,archivedAt:null,createdAt:timestamp,updatedAt:timestamp};
  const backup=(items:object[],mode='percentage')=>({format:'worth-split-backup',exportedAt:timestamp,buckets:[bucket,{...bucket,legacyId:second,name:'Risparmi'}],
    operations:[],templates:[{legacyId:templateId,name:'Stipendio',mode,createdAt:timestamp,updatedAt:timestamp,items}],
    settings:{currency:'EUR',locale:'it-IT',theme:'dark',hideAmounts:false,quickAmountsCents:['5000'],updatedAt:timestamp}});
  const half=(legacy:string,order:number,extra:object={})=>({bucketLegacyId:legacy,amountCents:null,percentageBasisPoints:5000,sortOrder:order,...extra});

  it('imports older backups with no mark, and keeps the mark when present',()=>{
    expect(parseBackup(backup([half(first,0),half(second,1)])).templates[0]?.items.map(item=>item.receivesRemainder)).toEqual([false,false]);
    expect(parseBackup(backup([half(first,0),half(second,1,{receivesRemainder:true})])).templates[0]?.items.map(item=>item.receivesRemainder)).toEqual([false,true]);
  });

  it('refuses more than one mark, a mark on a fixed template, or a non-boolean',()=>{
    expect(()=>parseBackup(backup([half(first,0,{receivesRemainder:true}),half(second,1,{receivesRemainder:true})]))).toThrow();
    expect(()=>parseBackup(backup([{bucketLegacyId:first,amountCents:'100',percentageBasisPoints:null,receivesRemainder:true,sortOrder:0}],'fixed'))).toThrow();
    expect(()=>parseBackup(backup([half(first,0,{receivesRemainder:'sì'}),half(second,1)]))).toThrow();
  });
});
