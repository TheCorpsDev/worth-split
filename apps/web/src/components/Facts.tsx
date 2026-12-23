import { Fragment,type ReactNode } from 'react';

/**
 * Short pieces of information on one line. The first is the one that matters
 * most and stands out in bold, one space away from the rest; a comma keeps the
 * others apart, never a dot. Empty ones are skipped.
 */
export function Facts({items}:{items:ReactNode[]}){
  const shown=items.filter(item=>item!==null&&item!==undefined&&item!==false&&item!=='');
  return <>{shown.map((item,index)=><Fragment key={index}>{index===1?' ':index>1?', ':null}<span className={index?'fact':'fact lead'}>{item}</span></Fragment>)}</>;
}
