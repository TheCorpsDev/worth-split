import { describe,expect,it } from 'vitest';
import { toneOfPixels } from './logoTone';

const pixels=(...colors:Array<[number,number,number,number]>)=>Uint8ClampedArray.from(colors.flat());

describe('toneOfPixels',()=>{
  it('calls a white logo on a transparent background light',()=>{
    expect(toneOfPixels(pixels([255,255,255,255],[255,255,255,255],[0,0,0,0],[0,0,0,0]))).toBe('light');
  });
  it('keeps coloured and dark logos on the normal tile',()=>{
    expect(toneOfPixels(pixels([0,64,160,255],[255,204,0,255],[0,0,0,0],[0,0,0,0]))).toBe('normal');
    expect(toneOfPixels(pixels([20,20,20,255],[0,0,0,0]))).toBe('normal');
  });
  it('never calls an opaque picture light: its white is its own background',()=>{
    expect(toneOfPixels(pixels([255,255,255,255],[255,255,255,255],[250,250,250,255],[240,240,240,255]))).toBe('normal');
  });
  it('handles an empty or fully transparent image',()=>{
    expect(toneOfPixels(new Uint8ClampedArray())).toBe('normal');
    expect(toneOfPixels(pixels([0,0,0,0],[0,0,0,0]))).toBe('normal');
  });
});
