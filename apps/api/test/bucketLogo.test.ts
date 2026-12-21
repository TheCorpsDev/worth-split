import Fastify from 'fastify';
import { beforeEach,describe,expect,it,vi } from 'vitest';
import { ZodError } from 'zod';

const {queryMock,session}=vi.hoisted(()=>({queryMock:vi.fn(),session:{userId:'00000000-0000-4000-8000-000000000002',role:'user'}}));
vi.mock('../src/db/pool.js',()=>({pool:{query:queryMock,connect:vi.fn()}}));
vi.mock('../src/auth.js',()=>({
  requireAuth:async(request:{userId:string;userRole:string})=>{request.userId=session.userId;request.userRole=session.role},
}));

import { registerBucketRoutes } from '../src/routes/buckets.js';
import { BUCKET_LOGO_MAX_BYTES,BucketLogoError,parseBucketLogo } from '../src/services/bucketLogo.js';
import { parseBackup } from '../src/services/backupFormat.js';

const bucketId='00000000-0000-4000-8000-000000000010';
const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00,0x00]);
const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,0x00,0x10]);
const dataUrl=(mime:string,bytes:Buffer)=>`data:${mime};base64,${bytes.toString('base64')}`;
const input={name:'Libretto',description:null,type:'saving',icon:'💰',color:'#8B7CF6',monthlyTargetCents:null};

async function createApp(){
  const app=Fastify();
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof ZodError?400:500).send({error:'ERROR'}));
  registerBucketRoutes(app);await app.ready();
  return app;
}

describe('bucket logo parsing',()=>{
  it('accepts raster images that match their declared type',()=>{
    expect(parseBucketLogo(dataUrl('image/png',png))).toEqual({mime:'image/png',bytes:png});
  });
  it('refuses SVG, mismatched bytes and files over the cap',()=>{
    expect(()=>parseBucketLogo(dataUrl('image/svg+xml',Buffer.from('<svg/>')))).toThrow('BUCKET_LOGO_INVALID');
    expect(()=>parseBucketLogo(dataUrl('image/png',jpeg))).toThrow(BucketLogoError);
    expect(()=>parseBucketLogo(dataUrl('image/png',Buffer.concat([png,Buffer.alloc(BUCKET_LOGO_MAX_BYTES)])))).toThrow('BUCKET_LOGO_TOO_LARGE');
  });
});

describe('bucket logo routes',()=>{
  beforeEach(()=>{queryMock.mockReset();session.userId='00000000-0000-4000-8000-000000000002';session.role='user'});

  it('serves the logo only to the owner of the bucket, administrators included',async()=>{
    session.role='admin';
    queryMock.mockResolvedValueOnce({rows:[]});
    const app=await createApp();
    const response=await app.inject({method:'GET',url:`/api/buckets/${bucketId}/logo`});
    expect(response.statusCode).toBe(404);
    expect(String(queryMock.mock.calls[0]?.[0])).toContain('user_id=$2');
    expect(queryMock.mock.calls[0]?.[1]).toEqual([bucketId,session.userId]);
    await app.close();
  });

  it('serves the stored image with safe headers',async()=>{
    queryMock.mockResolvedValueOnce({rows:[{logo:png,mime:'image/png'}]});
    const app=await createApp();
    const response=await app.inject({method:'GET',url:`/api/buckets/${bucketId}/logo`});
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toContain('private');
    await app.close();
  });

  it('keeps the stored logo when an older client edits the bucket without sending one',async()=>{
    queryMock.mockResolvedValueOnce({rowCount:1,rows:[{id:bucketId}]});
    const app=await createApp();
    const response=await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:input});
    expect(response.statusCode).toBe(204);
    expect(queryMock.mock.calls[0]?.[1]?.slice(8,11)).toEqual([false,null,null]);
    await app.close();
  });

  it('replaces or removes the logo only when the field is sent',async()=>{
    queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId}]});
    const app=await createApp();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,logo:dataUrl('image/png',png)}});
    expect(queryMock.mock.calls[0]?.[1]?.slice(8,11)).toEqual([true,png,'image/png']);
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,logo:null}});
    expect(queryMock.mock.calls[1]?.[1]?.slice(8,11)).toEqual([true,null,null]);
    await app.close();
  });

  it('changes the logo background only when it is sent, and only to a known choice',async()=>{
    queryMock.mockResolvedValue({rowCount:1,rows:[{id:bucketId}]});
    const app=await createApp();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:input});
    expect(queryMock.mock.calls[0]?.[1]?.[17]).toBeNull();
    await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,logoBackground:'black'}});
    expect(queryMock.mock.calls[1]?.[1]?.[17]).toBe('black');
    const invalid=await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,logoBackground:'pink'}});
    expect(invalid.statusCode).toBe(400);
    expect(queryMock).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it('rejects a bad logo before touching the database',async()=>{
    const app=await createApp();
    const invalid=await app.inject({method:'PATCH',url:`/api/buckets/${bucketId}`,payload:{...input,logo:dataUrl('image/png',jpeg)}});
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({error:'BUCKET_LOGO_INVALID'});
    const large=await app.inject({method:'POST',url:'/api/buckets',payload:{...input,logo:dataUrl('image/png',Buffer.concat([png,Buffer.alloc(BUCKET_LOGO_MAX_BYTES)]))}});
    expect(large.statusCode).toBe(413);
    expect(queryMock).not.toHaveBeenCalled();
    await app.close();
  });

  it('stores the logo of a new bucket in the same insert',async()=>{
    queryMock.mockResolvedValueOnce({rows:[{next:1}]}).mockResolvedValueOnce({rows:[{id:bucketId}]});
    const app=await createApp();
    const response=await app.inject({method:'POST',url:'/api/buckets',payload:{...input,logo:dataUrl('image/jpeg',jpeg)}});
    expect(response.statusCode).toBe(201);
    expect(queryMock.mock.calls[1]?.[1]?.slice(8,10)).toEqual([jpeg,'image/jpeg']);
    await app.close();
  });
});

describe('logo in backups',()=>{
  const timestamp='2026-08-22T08:00:00.000Z';
  const bucket={legacyId:bucketId,name:'Libretto',description:null,type:'saving',balanceCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',
    monthlyTargetCents:null,sortOrder:0,includeInTotal:true,archivedAt:null,createdAt:timestamp,updatedAt:timestamp};
  const backup=(extra:object)=>({format:'worth-split-backup',exportedAt:timestamp,buckets:[{...bucket,...extra}],operations:[],templates:[],
    settings:{currency:'EUR',locale:'it-IT',theme:'dark',hideAmounts:false,quickAmountsCents:['5000'],updatedAt:timestamp}});

  it('imports backups made before logos existed',()=>{
    expect(parseBackup(backup({})).buckets[0]?.logo).toBeNull();
  });
  it('defaults the logo background and refuses unknown ones',()=>{
    expect(parseBackup(backup({})).buckets[0]?.logoBackground).toBe('auto');
    expect(parseBackup(backup({logoBackground:'color'})).buckets[0]?.logoBackground).toBe('color');
    expect(()=>parseBackup(backup({logoBackground:'pink'}))).toThrow();
  });
  it('validates an embedded logo like an upload',()=>{
    expect(parseBackup(backup({logo:{mime:'image/png',data:png.toString('base64')}})).buckets[0]?.logo?.mime).toBe('image/png');
    expect(()=>parseBackup(backup({logo:{mime:'image/png',data:jpeg.toString('base64')}}))).toThrow();
    expect(()=>parseBackup(backup({logo:{mime:'image/svg+xml',data:Buffer.from('<svg/>').toString('base64')}}))).toThrow();
  });
});
