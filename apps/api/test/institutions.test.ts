import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock,session}=vi.hoisted(()=>({queryMock:vi.fn(),session:{userId:'00000000-0000-4000-8000-000000000002'}}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:vi.fn()}}));
vi.mock('../src/auth.js',()=>({
  requireAuth:async(request:{userId:string;userRole:string})=>{request.userId=session.userId;request.userRole='user'},
}));

import { registerBucketRoutes } from '../src/routes/buckets.js';
import { registerInstitutionRoutes } from '../src/routes/institutions.js';
import { parseBackup } from '../src/services/backupFormat.js';
import { canonicalInstitution,cleanInstitution } from '../src/services/institutions.js';

const bucketId='00000000-0000-4000-8000-000000000010';
const input={name:'Libretto',description:null,type:'saving',icon:'💰',color:'#8B7CF6',monthlyTargetCents:null};

async function createApp(){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerBucketRoutes(app);registerInstitutionRoutes(app);await app.ready();
  return app;
}

describe('institution names',()=>{
  beforeEach(()=>queryMock.mockReset());

  it('collapses whitespace',()=>{
    expect(cleanInstitution('  Poste   Italiane ')).toBe('Poste Italiane');
  });

  it('joins an existing group whatever the capitalisation, keeping its spelling',async()=>{
    queryMock.mockResolvedValue({rows:[{institution:'Poste Italiane'},{institution:'Fineco'}]});
    expect(await canonicalInstitution({query:queryMock},session.userId,'  poste   italiane')).toBe('Poste Italiane');
    expect(await canonicalInstitution({query:queryMock},session.userId,'Revolut')).toBe('Revolut');
    expect(await canonicalInstitution({query:queryMock},session.userId,'   ')).toBeNull();
    expect(await canonicalInstitution({query:queryMock},session.userId,null)).toBeNull();
  });

  it('lets the bucket being edited correct its own spelling',async()=>{
    queryMock.mockResolvedValue({rows:[]});
    await canonicalInstitution({query:queryMock},session.userId,'Poste',bucketId);
    expect(queryMock.mock.calls[0]?.[1]).toEqual([session.userId,bucketId]);
  });
});

describe('bucket institution fields',()=>{
  beforeEach(()=>{queryMock.mockReset();queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId}]})});
  const flags=(call:number)=>{const params=queryMock.mock.calls[call]?.[1] as unknown[];return params.slice(11,25)};

  it('keeps the stored values when an older client does not send them',async()=>{
    const app=await createApp();
    expect((await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:input})).statusCode).toBe(204);
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(flags(0)).toEqual([false,null,false,null,false,null,null,false,null,null,false,null,false,null]);
    await app.close();
  });

  it('replaces sent fields and clears the ones sent empty or null',async()=>{
    queryMock.mockResolvedValueOnce({rows:[]}).mockResolvedValue({rowCount:1,rows:[{id:bucketId}]});
    const app=await createApp();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,institution:'Poste',productType:'postal_savings',accountReference:''}});
    expect(flags(1)).toEqual([true,'Poste',true,'postal_savings',true,null,null,false,null,null,false,null,false,null]);
    queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId}]});
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,institution:null,productType:null}});
    expect(flags(queryMock.mock.calls.length-1)).toEqual([true,null,true,null,false,null,null,false,null,null,false,null,false,null]);
    await app.close();
  });

  it('refuses unknown product types and over-long values',async()=>{
    const app=await createApp();
    for(const extra of [{productType:'crypto'},{institution:'x'.repeat(61)},{accountReference:'x'.repeat(41)}]){
      expect((await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,...extra}})).statusCode).toBe(400);
    }
    expect(queryMock).not.toHaveBeenCalled();
    await app.close();
  });
});

describe('institution reconciliation',()=>{
  beforeEach(()=>{queryMock.mockReset();session.userId='00000000-0000-4000-8000-000000000002'});

  it('lists the groups of the current user only, summing every active bucket',async()=>{
    queryMock.mockResolvedValueOnce({rows:[{name:'Poste',balanceCents:'10000',differenceCents:'-500'}]});
    const app=await createApp();
    const response=await app.inject({method:'GET',url:'/api/institutions'});
    expect(response.json().institutions[0].differenceCents).toBe('-500');
    const sql=String(queryMock.mock.calls[0]?.[0]);
    expect(sql).toContain('b.user_id=$1');
    expect(sql).toContain('b.archived_at IS NULL');
    expect(sql).not.toContain('include_in_total');
    expect(queryMock.mock.calls[0]?.[1]).toEqual([session.userId]);
    await app.close();
  });

  it('stores the balance read at the institution, as it is, without moving any money',async()=>{
    queryMock.mockResolvedValueOnce({rowCount:1}).mockResolvedValueOnce({rowCount:1});
    const app=await createApp();
    const response=await app.inject({method:'PUT',url:'/api/institutions/check',payload:{institution:'Poste',actualBalanceCents:'12345'}});
    expect(response.statusCode).toBe(204);
    expect(queryMock.mock.calls[0]?.[1]).toEqual([session.userId,'Poste']);
    expect(String(queryMock.mock.calls[1]?.[0])).toContain('INSERT INTO institution_checks');
    expect(queryMock.mock.calls[1]?.[1]).toEqual([session.userId,'Poste','12345']);
    // The only write to the buckets says when they were last confirmed.
    expect(queryMock.mock.calls.every(([sql])=>!/SET balance_cents|operations/.test(String(sql)))).toBe(true);
    expect(String(queryMock.mock.calls[2]?.[0])).toContain('SET balance_confirmed_at=now()');
    await app.close();
  });

  it('removes the check, and refuses an institution the user does not have',async()=>{
    queryMock.mockResolvedValueOnce({rowCount:1}).mockResolvedValueOnce({rowCount:1});
    const app=await createApp();
    expect((await app.inject({method:'PUT',url:'/api/institutions/check',payload:{institution:'Poste',actualBalanceCents:null}})).statusCode).toBe(204);
    expect(String(queryMock.mock.calls[1]?.[0])).toContain('DELETE FROM institution_checks');
    queryMock.mockResolvedValueOnce({rowCount:0});
    const missing=await app.inject({method:'PUT',url:'/api/institutions/check',payload:{institution:'Altrui',actualBalanceCents:'1'}});
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({error:'INSTITUTION_NOT_FOUND'});
    expect((await app.inject({method:'PUT',url:'/api/institutions/check',payload:{institution:'Poste',actualBalanceCents:'-5'}})).statusCode).toBe(400);
    await app.close();
  });
});

describe('institutions in backups',()=>{
  const timestamp='2026-08-22T08:00:00.000Z';
  const bucket=(extra:object)=>({legacyId:bucketId,name:'Libretto',description:null,type:'saving',balanceCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',
    monthlyTargetCents:null,sortOrder:0,includeInTotal:true,archivedAt:null,createdAt:timestamp,updatedAt:timestamp,...extra});
  const backup=(buckets:object[],institutionChecks?:object[])=>({format:'worth-split-backup',exportedAt:timestamp,buckets,operations:[],templates:[],
    ...(institutionChecks&&{institutionChecks}),
    settings:{currency:'EUR',locale:'it-IT',theme:'dark',hideAmounts:false,quickAmountsCents:['5000'],updatedAt:timestamp}});
  const check={institution:'Poste',actualBalanceCents:'100',checkedAt:timestamp};

  it('accepts backups made before institutions existed',()=>{
    const parsed=parseBackup(backup([bucket({})]));
    expect(parsed.buckets[0]).toMatchObject({institution:null,productType:null,accountReference:null});
    expect(parsed.institutionChecks).toEqual([]);
  });

  it('keeps institution details and checks that match an active bucket',()=>{
    const parsed=parseBackup(backup([bucket({institution:'Poste',productType:'postal_savings',accountReference:'…1234'})],[check]));
    expect(parsed.buckets[0]?.productType).toBe('postal_savings');
    expect(parsed.institutionChecks).toHaveLength(1);
  });

  it('refuses checks for an unused institution, duplicates and unknown products',()=>{
    expect(()=>parseBackup(backup([bucket({})],[check]))).toThrow();
    expect(()=>parseBackup(backup([bucket({institution:'Poste',archivedAt:timestamp})],[check]))).toThrow();
    expect(()=>parseBackup(backup([bucket({institution:'Poste'})],[check,check]))).toThrow();
    expect(()=>parseBackup(backup([bucket({productType:'crypto'})]))).toThrow();
  });
});
