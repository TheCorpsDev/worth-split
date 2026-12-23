import { afterEach,describe,expect,it,vi } from 'vitest';
import { readImage } from './readImage';

describe('readImage',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it('explains in Italian that the picture cannot be read',async()=>{
    vi.stubGlobal('createImageBitmap',vi.fn().mockRejectedValue(new DOMException('The source image could not be decoded.')));
    await expect(readImage(new File(['x'],'foto.png',{type:'image/png'}))).rejects.toThrow('Non riesco ad aprire questa immagine');
  });
  it('refuses files that are not pictures',async()=>{
    await expect(readImage(new File(['x'],'nota.txt',{type:'text/plain'}))).rejects.toThrow('Scegli un file immagine.');
  });
});
