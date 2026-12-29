import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Bell,Bot,CalendarClock,Download,Landmark,Eye,EyeOff,KeyRound,LayoutTemplate,LogOut,Moon,PiggyBank,Plus,RotateCcw,ShieldCheck,Sun,Users,type LucideIcon } from 'lucide-react';
import { Link,Navigate,Route,Routes,useLocation,useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { closeSession } from '../lib/queryInvalidation';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { accountStatus } from '../lib/accountStatus';
import { useMobileLayout } from '../lib/useMobileLayout';
import { displayName } from '../lib/user';
import { Avatar } from '../components/Avatar';
import type { DistributionTemplate } from '../lib/templates';
import type { AgentKey,CurrentUser,Dashboard,ManagedPlannedExpense,ManagedUser,NotificationSettings } from '../types';
import { PasswordPage,ProfilePage } from './settings/ProfileSection';
import { BucketEditorPage,BucketsPage } from './settings/BucketsSection';
import { InstitutionsPage } from './settings/InstitutionsSection';
import { NotificationsPage } from './settings/NotificationsSection';
import { PlannedPage } from './settings/PlannedSection';
import { TemplateEditorPage,TemplatesPage } from './settings/TemplatesSection';
import { AccountCreatePage,AccountDetailPage,AccountsPage,UserAvatar } from './settings/AccountsSection';
import { BackupPage,ResetPage } from './settings/BackupSection';
import { SecurityPage } from './settings/SecuritySection';
import { AgentKeyCreatePage,AgentsPage } from './settings/AgentsSection';
import { pinActive } from '../lib/pin';
import { currentLocale,dateFormat,localeNames,locales } from '../lib/language';
import { settings as t,type SettingsNotice } from '../i18n/settings';
import { agents } from '../i18n/agents';
import { common } from '../i18n/common';

const themeOptions=[{value:'light',icon:Sun},{value:'dark',icon:Moon},{value:'system',icon:null}] as const;
const createdFormatter=dateFormat({day:'2-digit',month:'2-digit',year:'numeric'});

/**
 * Settings home plus its sub-pages (/impostazioni/<sezione>). Phones show a
 * sub-page full screen; desktop keeps the bento visible under a side drawer.
 */
export function Settings({user}:{user:CurrentUser}){
  const section=useParams()['*']??'';
  const mobile=useMobileLayout();
  const admin=user.role==='admin';
  const panel=<Routes>
    <Route index element={null}/>
    <Route path="profilo" element={<ProfilePage user={user}/>}/>
    <Route path="sicurezza" element={<SecurityPage user={user}/>}/>
    <Route path="password" element={<PasswordPage/>}/>
    <Route path="bucket" element={<BucketsPage/>}/>
    <Route path="bucket/nuovo" element={<BucketEditorPage/>}/>
    <Route path="bucket/:id" element={<BucketEditorPage/>}/>
    <Route path="istituti" element={<InstitutionsPage/>}/>
    <Route path="notifiche" element={<NotificationsPage/>}/>
    <Route path="agenti" element={<AgentsPage/>}/>
    <Route path="agenti/nuova" element={<AgentKeyCreatePage/>}/>
    <Route path="spese" element={<PlannedPage/>}/>
    <Route path="template" element={<TemplatesPage/>}/>
    <Route path="template/nuovo" element={<TemplateEditorPage/>}/>
    <Route path="template/:id" element={<TemplateEditorPage/>}/>
    {admin&&<Route path="account" element={<AccountsPage currentUser={user}/>}/>}
    {admin&&<Route path="account/nuovo" element={<AccountCreatePage/>}/>}
    {admin&&<Route path="account/:id" element={<AccountDetailPage currentUser={user}/>}/>}
    <Route path="backup" element={<BackupPage/>}/>
    <Route path="azzera" element={<ResetPage/>}/>
    <Route path="*" element={<Navigate to="/impostazioni" replace/>}/>
  </Routes>;
  if(mobile&&section)return panel;
  return <>
    <SettingsHome user={user}/>
    {section&&panel}
  </>;
}

function SettingsHome({user}:{user:CurrentUser}){
  const qc=useQueryClient();
  const mobile=useMobileLayout();
  const location=useLocation();
  const {theme,setTheme,setLocale,hidden,toggle,isUpdating}=useAmountPrivacy();
  const admin=user.role==='admin';
  const dashboard=useQuery({queryKey:['dashboard'],queryFn:({signal})=>api<Dashboard>('/dashboard',{signal})});
  const templates=useQuery({queryKey:['templates'],queryFn:({signal})=>api<{templates:DistributionTemplate[]}>('/templates',{signal})});
  const plans=useQuery({queryKey:['planned-expenses','manage'],queryFn:({signal})=>api<{expenses:ManagedPlannedExpense[]}>('/planned-expenses/manage',{signal})});
  const users=useQuery({queryKey:['admin-users'],queryFn:({signal})=>api<{users:ManagedUser[]}>('/admin/users',{signal}),enabled:admin});
  const notifications=useQuery({queryKey:['notifications'],queryFn:({signal})=>api<NotificationSettings>('/notifications',{signal})});
  const agentKeys=useQuery({queryKey:['agent-keys'],queryFn:({signal})=>api<{keys:AgentKey[]}>('/agent-keys',{signal})});
  const logout=useMutation({mutationFn:()=>api('/auth/logout',{method:'POST'}),onSuccess:()=>closeSession(qc)});
  const notice=(location.state as {notice?:SettingsNotice}|null)?.notice;

  const bucketCount=dashboard.data?.buckets.length;
  const institutionCount=dashboard.data&&new Set(dashboard.data.buckets.map(bucket=>bucket.institution).filter(Boolean)).size;
  const activePlans=plans.data?.expenses.filter(expense=>!expense.archivedAt).length;
  const templateCount=templates.data?.templates.length;
  const count=(value:number|undefined,text:(count:number)=>string)=>value===undefined?'…':text(value);
  const notificationsMeta=notifications.data?(notifications.data.staleReminder||notifications.data.plannedDue||(notifications.data.balanceReminder&&dashboard.data?.buckets.some(bucket=>bucket.updateReminder))?t.on:t.off):'…';
  const pinMeta=pinActive(user)?t.pinOn:t.pinOff;
  const themeChoice=<div className="pills theme-pills" role="radiogroup" aria-label={t.theme}>{themeOptions.map(option=>{const Icon=option.icon;return <button key={option.value} type="button" role="radio" aria-checked={theme===option.value} onClick={()=>setTheme(option.value)}>{Icon&&<Icon className="i16" aria-hidden="true"/>}{t[option.value]}</button>})}</div>;
  // Ogni lingua con il suo nome, così la riconosce anche chi non legge l'altra.
  const languageChoice=<div className="pills theme-pills" role="radiogroup" aria-label={common.appLanguage}>{locales.map(locale=><button key={locale} type="button" role="radio" lang={locale} aria-checked={currentLocale()===locale} onClick={()=>setLocale(locale)}>{localeNames[locale]}</button>)}</div>;
  const privacySwitch=<button type="button" className="switch-row" role="switch" aria-checked={hidden} onClick={toggle} disabled={isUpdating}><span>{common.hideAmounts}</span><i aria-hidden="true"/></button>;
  const statusMessage=notice&&<p className="status-message" role="status">{t.notice[notice]}</p>;

  if(mobile)return <div className="screen settings">
    <h1 className="screen-title">{common.settings}</h1>
    <Link className="hero-tile settings-profile" to="/impostazioni/profilo" aria-label={t.yourDetails(displayName(user))}><Avatar user={user} className="settings-avatar"/><span className="settings-profile-text"><strong>{displayName(user)}</strong><small>{user.email}</small></span>{admin&&<span className="cap">{common.admin}</span>}</Link>
    <div className="theme-box">{themeChoice}{languageChoice}</div>
    {statusMessage}
    <div className="tile-grid two settings-tiles">
      <SettingsTile icon={PiggyBank} title={t.buckets} meta={count(bucketCount,t.active)} to="/impostazioni/bucket"/>
      <SettingsTile icon={Landmark} title={t.institutions} meta={count(institutionCount,t.institutionCount)} to="/impostazioni/istituti"/>
      <SettingsTile icon={CalendarClock} title={common.plannedExpenses} meta={count(activePlans,t.activePlans)} to="/impostazioni/spese"/>
      <SettingsTile icon={LayoutTemplate} title={t.templates} meta={count(templateCount,t.saved)} to="/impostazioni/template"/>
      <SettingsTile icon={hidden?EyeOff:Eye} title={t.amountPrivacy} meta={hidden?t.hidden:t.visible} onClick={toggle} pressed={hidden}/>
      <SettingsTile icon={KeyRound} title={common.password} meta={t.change} to="/impostazioni/password"/>
      <SettingsTile icon={ShieldCheck} title={t.security} meta={pinMeta} to="/impostazioni/sicurezza"/>
      {admin&&<SettingsTile icon={Users} title={t.accounts} meta={count(users.data?.users.length,t.users)} to="/impostazioni/account"/>}
      <SettingsTile icon={Bell} title={t.notifications} meta={notificationsMeta} to="/impostazioni/notifiche"/>
      <SettingsTile icon={Bot} title={agents.title} meta={count(agentKeys.data?.keys.length,agents.count)} to="/impostazioni/agenti"/>
      <SettingsTile icon={Download} title={t.backup} meta={t.exportImport} to="/impostazioni/backup"/>
      <SettingsTile icon={RotateCcw} title={t.reset} meta={t.irreversible} danger to="/impostazioni/azzera"/>
      <SettingsTile icon={LogOut} title={t.signOut} meta={t.endSession} danger onClick={()=>logout.mutate()}/>
    </div>
  </div>;

  return <div className="screen settings settings-desktop">
    <h1 className="screen-title">{common.settings}</h1>
    {statusMessage}
    <div className="bento">
      <section className="hero-tile s6 settings-profile-desk">
        <Avatar user={user} className="settings-avatar big"/>
        <div className="settings-profile-text"><strong>{displayName(user)}</strong><small>{user.email}</small><small>{admin?t.administrator:t.user}</small></div>
        <div className="settings-profile-actions"><Link className="btn sm inverse" to="/impostazioni/profilo">{t.editProfile}</Link><button type="button" className="btn sm inverse ghost" onClick={()=>logout.mutate()}><LogOut aria-hidden="true"/>{t.signOut}</button></div>
      </section>
      <section className="tile s6 preferences">
        <div className="preference"><span>{t.theme}</span>{themeChoice}</div>
        <div className="preference"><span>{common.appLanguage}</span>{languageChoice}</div>
        {privacySwitch}
      </section>
      <div className="s12 settings-tile-row">
        <SettingsTile icon={PiggyBank} title={t.buckets} meta={count(bucketCount,t.active)} to="/impostazioni/bucket"/>
        <SettingsTile icon={Landmark} title={t.institutions} meta={count(institutionCount,t.institutionCount)} to="/impostazioni/istituti"/>
        <SettingsTile icon={CalendarClock} title={common.plannedExpenses} meta={count(activePlans,t.activePlans)} to="/impostazioni/spese"/>
        <SettingsTile icon={LayoutTemplate} title={t.templates} meta={count(templateCount,t.saved)} to="/impostazioni/template"/>
        <SettingsTile icon={Bell} title={t.notifications} meta={notificationsMeta} to="/impostazioni/notifiche"/>
        <SettingsTile icon={Bot} title={agents.title} meta={count(agentKeys.data?.keys.length,agents.count)} to="/impostazioni/agenti"/>
        <SettingsTile icon={ShieldCheck} title={t.security} meta={pinMeta} to="/impostazioni/sicurezza"/>
        <SettingsTile icon={Download} title={t.backupAndData} meta={t.exportImport} to="/impostazioni/backup"/>
        <SettingsTile icon={RotateCcw} title={t.reset} meta={t.irreversible} danger to="/impostazioni/azzera"/>
      </div>
      {admin&&<section className="tile s12 users-tile">
        <div className="row-between tile-head"><div><div className="cap">{t.administration}</div><h2>{t.manageAccounts}</h2></div><Link className="btn sm" to="/impostazioni/account/nuovo"><Plus aria-hidden="true"/>{t.createAccount}</Link></div>
        <div className="table-scroll"><table className="users-table">
          <thead><tr><th className="cap">{t.user}</th><th className="cap">{t.role}</th><th className="cap">{t.status}</th><th className="cap">{t.created}</th><th className="cap right">{t.actions}</th></tr></thead>
          <tbody>{(users.data?.users??[]).map(item=><tr key={item.id}>
            <td><span className="user-cell"><UserAvatar user={item} size={36}/><span><strong>{displayName(item)}</strong>{(item.firstName||item.lastName)&&<small className="mu">{item.email}</small>}</span></span></td>
            <td>{item.role==='admin'?t.administrator:t.user}</td>
            <td><AccountStatusCell user={item}/></td>
            <td className="mono mu">{createdFormatter.format(new Date(item.createdAt))}</td>
            <td className="right">{item.id===user.id?<span className="mu">{t.you}</span>:<Link className="btn outline sm" to={`/impostazioni/account/${item.id}`} aria-label={t.manageAccount(displayName(item))}>{t.manage}</Link>}</td>
          </tr>)}</tbody>
        </table></div>
        <p className="note">{t.adminNote}</p>
      </section>}
    </div>
  </div>;
}

function AccountStatusCell({user}:{user:ManagedUser}){
  const {state,label,detail}=accountStatus(user);
  return <><span className={`status-chip mono ${state==='active'?'on':state}`}>{label}</span>{detail&&<small className="mu">{detail}</small>}</>;
}

function SettingsTile({icon:Icon,title,meta,to,onClick,danger,pressed}:{icon:LucideIcon;title:string;meta:string;to?:string;onClick?:()=>void;danger?:boolean;pressed?:boolean}){
  const content=<><Icon aria-hidden="true"/><span><strong>{title}</strong><span className="cap">{meta}</span></span></>;
  return <div className={`settings-tile${danger?' danger':''}`}>
    {to?<Link className="settings-tile-main" to={to}>{content}</Link>:<button type="button" className="settings-tile-main" onClick={onClick} aria-pressed={pressed}>{content}</button>}
  </div>;
}
