import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { NotificationSettings } from '../../types';
import { SettingsPanel } from './SettingsPanel';

type Key='staleReminder'|'plannedDue';
const items:{key:Key;label:string;note:string}[]=[
  {key:'staleReminder',label:'Promemoria se non aggiorno da 7 giorni',note:'Se per 7 giorni non registri movimenti né controlli il saldo in banca, ricevi una email. Poi al massimo una a settimana, finché non aggiorni qualcosa.'},
  {key:'plannedDue',label:'Scadenze delle spese previste',note:'Una email quando una spesa prevista ancora da pagare scade nei prossimi 3 giorni. Indica i nomi e i giorni, mai gli importi, e una scadenza viene segnalata una volta sola.'},
];

/** E-mail notifications. Every switch starts off; the email never carries amounts. */
export function NotificationsPage(){
  const qc=useQueryClient();
  const query=useQuery({queryKey:['notifications'],queryFn:({signal})=>api<NotificationSettings>('/notifications',{signal})});
  const save=useMutation({
    mutationFn:(change:Partial<Record<Key,boolean>>)=>api<NotificationSettings>('/notifications',{method:'PUT',body:JSON.stringify(change)}),
    onSuccess:data=>qc.setQueryData(['notifications'],data),
  });
  const settings=query.data;
  const unavailable=settings?!settings.emailAvailable:false;
  return <SettingsPanel cap="Notifiche" title="Notifiche" lead="Email che ti aiutano a non dimenticare. Sono spente finché non le attivi e non contengono mai importi.">
    {query.isLoading?<div className="skeleton hero"/>:query.isError||!settings?<p className="form-error" role="alert">Impossibile caricare le notifiche.</p>:<div className="notify-list">
      {unavailable&&<p className="sub-note" role="status">L’invio delle email non è configurato su questo server: per ora le notifiche non possono essere attivate.</p>}
      {items.map(item=><div className="notify-item" key={item.key}>
        <button type="button" className="switch-row" role="switch" aria-checked={settings[item.key]} disabled={save.isPending||(unavailable&&!settings[item.key])} onClick={()=>save.mutate({[item.key]:!settings[item.key]})}><span>{item.label}</span><i aria-hidden="true"/></button>
        <small className="field-note">{item.note}</small>
      </div>)}
      {save.isError&&<p className="form-error" role="alert">Impossibile salvare. Riprova.</p>}
    </div>}
  </SettingsPanel>;
}
