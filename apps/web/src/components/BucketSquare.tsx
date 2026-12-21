import { Banknote,Box,Hourglass,PiggyBank,Target,TrendingUp,Wallet } from 'lucide-react';
import type { BucketLogo } from '../lib/bucketLogo';
import { useLogoTone } from '../lib/logoTone';
import type { Bucket } from '../types';

const icons={spending:Wallet,saving:PiggyBank,goal:Target,investment:TrendingUp,pension:Hourglass,cash:Banknote,other:Box} as const;

/**
 * Solid square in the bucket colour with its type icon. With a logo the square
 * becomes a tile with the logo inside, on the background the user chose. The
 * tile background is the user's choice (white, black, the bucket colour) or, by
 * default, white, turning dark for a white logo that would vanish on it.
 */
export function BucketSquare({type,color,size=28,logo}:{type:Bucket['type'];color:string;size?:number;logo?:BucketLogo|null}){
  const Icon=icons[type];
  const radius=Math.round(size/3);
  const tone=useLogoTone(logo?.url);
  if(logo){
    const background=logo.background==='auto'?(tone==='light'?'dark':'white'):logo.background;
    return <span className={`bucket-square has-logo bg-${background}`} style={{'--bucket-color':color,width:size,height:size,borderRadius:radius} as React.CSSProperties} aria-hidden="true"><img src={logo.url} alt="" decoding="async" draggable={false}/></span>;
  }
  return <span className="bucket-square" style={{background:color,width:size,height:size,borderRadius:radius}} aria-hidden="true"><Icon/></span>;
}
