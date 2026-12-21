import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { NotificationSettings } from '../../types';
import { SettingsPanel } from './SettingsPanel';

/** E-mail notifications. Every switch starts off; the email never carries amounts. */
export function NotificationsPage(){
  const qc=useQueryClient();
  const query=useQuery({queryKey:['notifications'],queryFn:({signal})=>api<NotificationSettings>('/notifications',{signal})});
  const save=useMutation({
    mutationFn:(staleReminder:boolean)=>api<NotificationSettings>('/notifications',{method:'PUT',body:JSON.stringify({staleReminder})}),
    onSuccess:data=>qc.setQueryData(['notifications'],data),
  });
  const settings=query.data;
  const unavailable=settings?!settings.emailAvailable:false;
  return <SettingsPanel cap="Notifiche" title="Notifiche" lead="Email che ti ricordano di tenere aggiornati i bucket. Sono spente finché non le attivi e non contengono mai importi.">
    {query.isLoading?<div className="skeleton hero"/>:query.isError||!settings?<p className="form-error" role="alert">Impossibile caricare le notifiche.</p>:<div className="notify-list">
      {unavailable&&<p className="sub-note" role="status">L’invio delle email non è configurato su questo server: per ora le notifiche non possono essere attivate.</p>}
      <div className="notify-item">
        <button type="button" className="switch-row" role="switch" aria-checked={settings.staleReminder} disabled={save.isPending||(unavailable&&!settings.staleReminder)} onClick={()=>save.mutate(!settings.staleReminder)}><span>Promemoria se non aggiorno da 7 giorni</span><i aria-hidden="true"/></button>
        <small className="field-note">Se per 7 giorni non registri movimenti né controlli il saldo in banca, ricevi una email. Poi al massimo una a settimana, finché non aggiorni qualcosa.</small>
      </div>
      {save.isError&&<p className="form-error" role="alert">Impossibile salvare. Riprova.</p>}
    </div>}
  </SettingsPanel>;
}
