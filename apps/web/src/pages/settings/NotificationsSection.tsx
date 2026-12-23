import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { NotificationSettings } from '../../types';
import { SettingsPanel } from './SettingsPanel';
import { settings as t } from '../../i18n/settings';

type Key='staleReminder'|'plannedDue'|'balanceReminder';
const keys:Key[]=['staleReminder','plannedDue','balanceReminder'];

/** E-mail notifications. The bucket reminders start on because each bucket has its own calendar, off until set; no email carries amounts. */
export function NotificationsPage(){
  const qc=useQueryClient();
  const query=useQuery({queryKey:['notifications'],queryFn:({signal})=>api<NotificationSettings>('/notifications',{signal})});
  const save=useMutation({
    mutationFn:(change:Partial<Record<Key,boolean>>)=>api<NotificationSettings>('/notifications',{method:'PUT',body:JSON.stringify(change)}),
    onSuccess:data=>qc.setQueryData(['notifications'],data),
  });
  const settings=query.data;
  const unavailable=settings?!settings.emailAvailable:false;
  return <SettingsPanel title={t.notifications} lead={t.notificationsLead}>
    {query.isLoading?<div className="skeleton hero"/>:query.isError||!settings?<p className="form-error" role="alert">{t.notificationsFailed}</p>:<div className="notify-list">
      {unavailable&&<p className="sub-note" role="status">{t.mailUnavailable}</p>}
      {keys.map(key=><div className="notify-item" key={key}>
        <button type="button" className="switch-row" role="switch" aria-checked={settings[key]} disabled={save.isPending||(unavailable&&!settings[key])} onClick={()=>save.mutate({[key]:!settings[key]})}><span>{t.reminders[key].label}</span><i aria-hidden="true"/></button>
        <small className="field-note">{t.reminders[key].note}</small>
      </div>)}
      {save.isError&&<p className="form-error" role="alert">{t.saveFailed}</p>}
    </div>}
  </SettingsPanel>;
}
