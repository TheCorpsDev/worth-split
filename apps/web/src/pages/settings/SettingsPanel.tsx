import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BackLink } from '../../components/BackLink';
import { FlowHeader } from '../../components/FlowHeader';
import { Modal } from '../../components/Modal';
import { useGoBack } from '../../lib/useGoBack';
import { useMobileLayout } from '../../lib/useMobileLayout';
import { common } from '../../i18n/common';

export const SETTINGS_PATH='/impostazioni';

/**
 * Shell of every settings sub-page: a full-screen page on phones and a side
 * drawer over the settings bento on desktop. `section` is the line above the
 * title: name it only for nested steps ("Bucket"). The leading button returns
 * to the previous screen, and to `back` when there is none. On desktop a
 * drawer closes to the settings home, but an editor (`closeIcon`) closes to
 * the screen it was opened from.
 */
export function SettingsPanel({section=common.settings,title,lead,back=SETTINGS_PATH,onBack,closeIcon=false,action,footer,children}:{
  section?:string;
  title:string;
  lead?:ReactNode;
  back?:string;
  /** For a step inside the same page: takes the place of going to the previous screen. */
  onBack?:()=>void;
  closeIcon?:boolean;
  action?:ReactNode;
  footer?:ReactNode;
  children:ReactNode;
}){
  const mobile=useMobileLayout();
  const navigate=useNavigate();
  const goBack=useGoBack(back);
  if(mobile)return <div className="flow settings-sub">
    <FlowHeader to={back} kind={closeIcon?'close':'back'} title={<span className="cap">{section}</span>} trailing={action} onBack={onBack}/>
    <h1 className="sub-title">{title}</h1>
    {lead&&<p className="sub-lead">{lead}</p>}
    {children}
    {footer&&<><div className="flow-spacer"/><div className="flow-foot">{footer}</div></>}
  </div>;
  const close=closeIcon?onBack??goBack:()=>void navigate(SETTINGS_PATH,{replace:true});
  const nested=!closeIcon&&back!==SETTINGS_PATH;
  return <Modal variant="drawer" title={title} eyebrow={section} onClose={close} footer={footer} actions={<>{action}{nested&&<BackLink to={back} label={common.back} title={common.back}><ChevronLeft aria-hidden="true"/></BackLink>}</>}>
    {lead&&<p className="sub-lead">{lead}</p>}
    {children}
  </Modal>;
}
