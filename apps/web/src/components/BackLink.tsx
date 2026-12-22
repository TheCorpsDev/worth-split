import type { MouseEvent,ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useGoBack } from '../lib/useGoBack';

/** Round button that returns to the previous screen; `onBack` for steps inside the same page. */
export function BackLink({to,label,title,onBack,children}:{/** Where to go when there is no previous screen. */to:string;label:string;title?:string;onBack?:()=>void;children:ReactNode}){
  const goBack=useGoBack(to);
  function follow(event:MouseEvent){
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    (onBack??goBack)();
  }
  return <Link className="ib" to={to} replace onClick={follow} aria-label={label} title={title}>{children}</Link>;
}
