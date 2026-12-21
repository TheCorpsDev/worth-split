import { useEffect,useState } from 'react';

/** How a logo reads on a light tile: `light` logos (white on transparent) need a dark one. */
export type LogoTone='normal'|'light';

/**
 * A logo is "light" when it has real transparency and what is drawn is almost
 * white: it was made for a dark background and would vanish on a white tile.
 * A fully opaque picture carries its own background, so it never is.
 */
export function toneOfPixels(pixels:ArrayLike<number>):LogoTone{
  let total=0,opaque=0,luminance=0;
  for(let index=0;index+3<pixels.length;index+=4){
    total+=1;
    if(pixels[index+3]!<128)continue;
    opaque+=1;
    luminance+=0.2126*pixels[index]!+0.7152*pixels[index+1]!+0.0722*pixels[index+2]!;
  }
  if(opaque===0||total===0)return 'normal';
  const transparentShare=1-opaque/total;
  return transparentShare>0.2&&luminance/opaque>215?'light':'normal';
}

const SAMPLE=32;
const cache=new Map<string,LogoTone>();

function measure(url:string):Promise<LogoTone>{
  return new Promise(resolve=>{
    const image=new Image();
    image.onload=()=>{
      try{
        const canvas=document.createElement('canvas');
        canvas.width=SAMPLE;canvas.height=SAMPLE;
        const context=canvas.getContext('2d',{willReadFrequently:true});
        if(!context)return resolve('normal');
        context.drawImage(image,0,0,SAMPLE,SAMPLE);
        resolve(toneOfPixels(context.getImageData(0,0,SAMPLE,SAMPLE).data));
      }catch{resolve('normal')}
    };
    image.onerror=()=>resolve('normal');
    image.src=url;
  });
}

/** Tone of the logo at `url` (versioned, so a cached answer never goes stale); `normal` until measured. */
export function useLogoTone(url:string|null|undefined):LogoTone{
  const [measured,setMeasured]=useState<{url:string;tone:LogoTone}|null>(null);
  useEffect(()=>{
    if(!url||cache.has(url))return;
    let active=true;
    void measure(url).then(tone=>{cache.set(url,tone);if(active)setMeasured({url,tone})});
    return()=>{active=false};
  },[url]);
  if(!url)return 'normal';
  return cache.get(url)??(measured?.url===url?measured.tone:'normal');
}
