import { describe,expect,it } from 'vitest';
import { ApiError } from './api';
import { describeError,routeShape } from './errorReports';

describe('error reports',()=>{
  it('keeps the shape of the address, without identifiers',()=>{
    expect(routeShape('/bucket/3f383d2b-f9a2-4458-b77d-456f1e1e3b8f/valore')).toBe('/bucket/:id/valore');
    expect(routeShape('/')).toBe('/');
    expect(routeShape('/storico/2026-12')).toBe('/storico/:id');
  });

  it('tells where it happened and never what the message said',()=>{
    const error=new TypeError('Cannot convert 1.234,56 to a BigInt');
    error.stack=`TypeError: Cannot convert 1.234,56\n    at x (https://app.example.it/assets/Home-Bx_1.js:2:3456)`;
    const report=describeError('render',error,'/bucket/42');
    expect(report).toEqual({kind:'render',name:'TypeError',route:'/bucket/:id',location:'Home-Bx_1.js:2:3456',version:'dev'});
    expect(JSON.stringify(report)).not.toContain('1.234');
  });

  it('ignores what is not a fault of the app',()=>{
    expect(describeError('promise',new ApiError(409,'INSUFFICIENT_FUNDS'),'/')).toBeNull();
    expect(describeError('promise',new TypeError('Failed to fetch'),'/')).toBeNull();
    expect(describeError('promise',new DOMException('Aborted','AbortError'),'/')).toBeNull();
    expect(describeError('script',null,'/')).toBeNull();
  });

  it('recognises a screen whose code is no longer on the server',()=>{
    expect(describeError('render',new TypeError('Failed to fetch dynamically imported module: https://app.example.it/assets/Trends.js'),'/andamento')).toMatchObject({name:'ChunkLoadError',route:'/andamento'});
  });
});
