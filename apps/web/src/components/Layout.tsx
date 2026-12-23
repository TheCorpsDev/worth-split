import { useEffect,useLayoutEffect,useRef,useState } from 'react';
import { CalendarClock,ChartNoAxesCombined,History as HistoryIcon,House,SlidersHorizontal,type LucideIcon } from 'lucide-react';
import { Link,NavLink,Outlet,useLocation,useNavigationType } from 'react-router-dom';
import { useScrollMemory } from '../lib/useScrollMemory';
import { slidePills,slideScreen } from '../lib/motion';
import { isEditableElement } from '../lib/viewport';
import { displayName } from '../lib/user';
import { Avatar } from './Avatar';
import type { CurrentUser } from '../types';
import { BrandMark } from './BrandMark';
import { common } from '../i18n/common';
import { components as t } from '../i18n/components';

type NavItem={to:string;label:string;icon:LucideIcon;end?:boolean};
const navItems=():NavItem[]=>[
  {to:'/',label:t.home,icon:House,end:true},
  {to:'/storico',label:common.operations,icon:HistoryIcon},
  {to:'/previsioni',label:common.planned,icon:CalendarClock},
  {to:'/andamento',label:common.trends,icon:ChartNoAxesCombined},
  {to:'/impostazioni',label:common.settings,icon:SlidersHorizontal},
];

// Task screens (bucket detail, move money, payments, the expense wizard,
// settings sub-pages) take the whole phone screen, so the floating
// navigation steps aside.
function isFlowPath(pathname:string){
  return pathname.startsWith('/bucket/')||pathname.startsWith('/sposta/')||/^\/impostazioni\/./.test(pathname)||/^\/previsioni\/(nuova|[^/]+\/(pagamento|modifica))/.test(pathname);
}

export function Layout({user}:{user:CurrentUser}){
  const [online,setOnline]=useState(navigator.onLine);
  const location=useLocation();
  // The document owns scrolling so Chrome/Safari keep pull-to-refresh.
  useScrollMemory();
  const main=useRef<HTMLElement>(null);
  const shown=useRef(location.pathname);
  const type=useNavigationType();

  useEffect(()=>slidePills(),[]);
  useLayoutEffect(()=>{
    const from=shown.current;
    const to=location.pathname;
    shown.current=to;
    if(from===to||!main.current)return;
    const desktop=document.documentElement.dataset.mobileUi==='false';
    // On desktop the settings pages are drawers over a screen that does not
    // change; the ways to move money are tabs of one screen everywhere.
    if((desktop&&from.startsWith('/impostazioni')&&to.startsWith('/impostazioni'))||(from.startsWith('/sposta/')&&to.startsWith('/sposta/')))return;
    slideScreen(main.current,type==='POP'?'back':isFlowPath(to)?'forward':'none');
  },[location.pathname,type]);

  useEffect(()=>{
    const on=()=>setOnline(true);
    const off=()=>setOnline(false);
    window.addEventListener('online',on);
    window.addEventListener('offline',off);
    return()=>{
      window.removeEventListener('online',on);
      window.removeEventListener('offline',off);
    };
  },[]);

  useLayoutEffect(()=>{
    if(isEditableElement(document.activeElement))document.activeElement.blur();
  },[location.pathname]);

  useEffect(()=>{
    if(!('scrollRestoration' in window.history))return;
    const previous=window.history.scrollRestoration;
    window.history.scrollRestoration='manual';
    return()=>{window.history.scrollRestoration=previous};
  },[]);

  return <div className={`app-shell${isFlowPath(location.pathname)?' is-flow':''}`}>
    <nav className="app-nav" aria-label={t.navigation}>
      <Link to="/" className="nav-brand" aria-label={t.brandHome}><BrandMark/></Link>
      <div className="nav-links">{navItems().map(item=>{
        const Icon=item.icon;
        return <NavLink key={item.to} to={item.to} end={item.end} className="nav-link" aria-label={item.label} title={item.label}><Icon aria-hidden="true"/><span>{item.label}</span></NavLink>;
      })}</div>
      <Link to="/impostazioni" className="nav-user" aria-label={t.profileOf(displayName(user))} title={displayName(user)}><Avatar user={user} className="avatar-fill"/></Link>
    </nav>
    <main ref={main}><Outlet/></main>
    {!online&&<div className="offline" aria-live="polite">{t.offline}</div>}
  </div>;
}
