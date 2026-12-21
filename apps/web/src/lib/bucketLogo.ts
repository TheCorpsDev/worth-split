import type { Bucket,LogoBackground } from '../types';

const SIZE=128;
// The API accepts up to 64 KB; base64 adds a third on top of the bytes.
const MAX_DATA_URL_LENGTH=Math.floor(64*1024*4/3);

/** Versioned logo URL, so a new logo is never served from cache. */
export function bucketLogoUrl(bucket:Pick<Bucket,'id'|'logoVersion'>){
  return bucket.logoVersion?`/api/buckets/${bucket.id}/logo?v=${bucket.logoVersion}`:null;
}

/** What a tile needs to draw a bucket's logo: the image and the background chosen for it. */
export type BucketLogo={url:string;background:LogoBackground};
export function bucketLogo(bucket:Pick<Bucket,'id'|'logoVersion'|'logoBackground'>):BucketLogo|null{
  const url=bucketLogoUrl(bucket);
  return url?{url,background:bucket.logoBackground??'auto'}:null;
}

export const logoBackgroundLabels:Record<LogoBackground,string>={auto:'Automatico',white:'Bianco',black:'Nero',color:'Colore del bucket'};
export const logoBackgrounds=Object.keys(logoBackgroundLabels) as LogoBackground[];

const hex=(value:number)=>Math.round(value).toString(16).padStart(2,'0');

/**
 * Picks the most common saturated colour of an RGBA pixel buffer, as #RRGGBB.
 * Transparent, white, black and grey pixels are ignored: they are the
 * background of most logos, not their identity. Returns null when nothing is left.
 */
export function dominantColor(pixels:ArrayLike<number>):string|null{
  const buckets=new Map<number,{count:number;r:number;g:number;b:number}>();
  for(let index=0;index+3<pixels.length;index+=4){
    const r=pixels[index]!,g=pixels[index+1]!,b=pixels[index+2]!,alpha=pixels[index+3]!;
    if(alpha<128)continue;
    const max=Math.max(r,g,b),min=Math.min(r,g,b);
    if(max<40||max-min<40)continue;
    const key=((r>>5)<<6)|((g>>5)<<3)|(b>>5);
    const entry=buckets.get(key)??{count:0,r:0,g:0,b:0};
    entry.count+=1;entry.r+=r;entry.g+=g;entry.b+=b;
    buckets.set(key,entry);
  }
  let best:{count:number;r:number;g:number;b:number}|null=null;
  for(const entry of buckets.values())if(!best||entry.count>best.count)best=entry;
  return best?`#${hex(best.r/best.count)}${hex(best.g/best.count)}${hex(best.b/best.count)}`.toUpperCase():null;
}

/**
 * Fits the chosen picture inside a 128 px square without cropping it (logos are
 * rarely square) and returns it as a data URL small enough for the API, with
 * the colour that best represents it. PNG keeps transparency; WebP and then
 * JPEG on white are only fallbacks for unusually heavy files.
 */
export async function prepareLogo(file:File):Promise<{dataUrl:string;color:string|null}>{
  if(!file.type.startsWith('image/'))throw new Error('Scegli un file immagine.');
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    canvas.width=SIZE;canvas.height=SIZE;
    const context=canvas.getContext('2d',{willReadFrequently:true});
    if(!context)throw new Error('Il browser non può elaborare l’immagine.');
    const scale=Math.min(SIZE/bitmap.width,SIZE/bitmap.height);
    const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
    context.imageSmoothingQuality='high';
    context.drawImage(bitmap,(SIZE-width)/2,(SIZE-height)/2,width,height);
    const color=dominantColor(context.getImageData(0,0,SIZE,SIZE).data);
    for(const [type,quality] of [['image/png'],['image/webp',0.9]] as const){
      const dataUrl=canvas.toDataURL(type,quality);
      if(dataUrl.startsWith(`data:${type}`)&&dataUrl.length<=MAX_DATA_URL_LENGTH)return {dataUrl,color};
    }
    // Last resort: JPEG has no transparency, so it goes on a white background.
    context.globalCompositeOperation='destination-over';
    context.fillStyle='#fff';
    context.fillRect(0,0,SIZE,SIZE);
    for(const quality of [0.85,0.7,0.5]){
      const dataUrl=canvas.toDataURL('image/jpeg',quality);
      if(dataUrl.length<=MAX_DATA_URL_LENGTH)return {dataUrl,color};
    }
    throw new Error('L’immagine è troppo pesante.');
  }finally{bitmap.close()}
}
