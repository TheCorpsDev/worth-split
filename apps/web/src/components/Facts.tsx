import { Fragment,type ReactNode } from 'react';

/** Short pieces of information on one line, set apart by space alone. Empty ones are skipped. */
export function Facts({items}:{items:ReactNode[]}){
  const shown=items.filter(item=>item!==null&&item!==undefined&&item!==false&&item!=='');
  return <>{shown.map((item,index)=><Fragment key={index}>{index>0&&' '}<span className="fact">{item}</span></Fragment>)}</>;
}
