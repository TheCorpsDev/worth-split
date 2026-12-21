import { describe,expect,it } from 'vitest';
import { bucketLogo,bucketLogoUrl,dominantColor } from './bucketLogo';

const pixels=(...colors:Array<[number,number,number,number]>)=>Uint8ClampedArray.from(colors.flat());

describe('dominantColor',()=>{
  it('returns the most common saturated colour',()=>{
    const data=pixels([200,30,40,255],[204,28,36,255],[10,120,230,255]);
    expect(dominantColor(data)).toBe('#CA1D26');
  });

  it('ignores transparent, white, black and grey pixels',()=>{
    const data=pixels([255,255,255,255],[0,0,0,255],[128,128,128,255],[220,20,20,0],[20,160,60,255]);
    expect(dominantColor(data)).toBe('#14A03C');
  });

  it('suggests nothing for a logo without a clear colour',()=>{
    expect(dominantColor(pixels([255,255,255,255],[30,30,30,255]))).toBeNull();
    expect(dominantColor(new Uint8ClampedArray())).toBeNull();
  });
});

describe('bucketLogoUrl',()=>{
  it('carries the version and is empty without a logo',()=>{
    expect(bucketLogoUrl({id:'b1',logoVersion:'42'})).toBe('/api/buckets/b1/logo?v=42');
    expect(bucketLogoUrl({id:'b1',logoVersion:null})).toBeNull();
    expect(bucketLogoUrl({id:'b1'})).toBeNull();
  });
});

describe('bucketLogo',()=>{
  it('pairs the image with the chosen background, automatic by default',()=>{
    expect(bucketLogo({id:'b1',logoVersion:'42'})).toEqual({url:'/api/buckets/b1/logo?v=42',background:'auto'});
    expect(bucketLogo({id:'b1',logoVersion:'42',logoBackground:'black'})?.background).toBe('black');
    expect(bucketLogo({id:'b1',logoVersion:null,logoBackground:'black'})).toBeNull();
  });
});
