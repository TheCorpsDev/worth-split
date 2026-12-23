import type { ReactNode } from 'react';
import { ChevronLeft,X } from 'lucide-react';
import { BackLink } from './BackLink';
import { common } from '../i18n/common';

/** Header of a full-screen task: leading back/close button (to the previous screen, `to` if there is none), centred title, trailing slot. */
export function FlowHeader({to,kind='back',title,trailing,onBack}:{to:string;kind?:'back'|'close';title:ReactNode;trailing?:ReactNode;onBack?:()=>void}){
  return <header className="flow-header">
    <BackLink to={to} label={kind==='back'?common.back:common.close} onBack={onBack}>{kind==='back'?<ChevronLeft aria-hidden="true"/>:<X aria-hidden="true"/>}</BackLink>
    {title}
    {trailing??<span aria-hidden="true"/>}
  </header>;
}
