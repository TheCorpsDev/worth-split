import { Box,PiggyBank,TrendingUp,Wallet } from 'lucide-react';
import type { Bucket } from '../types';

const icons={spending:Wallet,saving:PiggyBank,investment:TrendingUp,other:Box} as const;

/**
 * Solid square in the bucket colour with its type icon. With a logo the square
 * becomes a light tile with the logo inside and the bucket colour as its edge,
 * so a transparent logo stays readable in both themes.
 */
export function BucketSquare({type,color,size=28,logo}:{type:Bucket['type'];color:string;size?:number;logo?:string|null}){
  const Icon=icons[type];
  const radius=Math.round(size/3);
  if(logo)return <span className="bucket-square has-logo" style={{'--bucket-color':color,width:size,height:size,borderRadius:radius} as React.CSSProperties} aria-hidden="true"><img src={logo} alt="" decoding="async" draggable={false}/></span>;
  return <span className="bucket-square" style={{background:color,width:size,height:size,borderRadius:radius}} aria-hidden="true"><Icon/></span>;
}
