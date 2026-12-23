import { useCallback,useEffect,useLayoutEffect } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { applyLanguage,currentLocale,type Locale } from './language';
import type { Session } from './session';
import { applyTheme } from './theme';
import { AmountPrivacyContext,fallbackSettings,type AppSettings,type SettingsResponse } from './amountPrivacyContext';
import { BrandMark } from '../components/BrandMark';

export function AmountPrivacyProvider({children}:{children:React.ReactNode}){
  const queryClient=useQueryClient();
  const settingsQuery=useQuery({queryKey:['settings'],queryFn:({signal})=>api<SettingsResponse>('/settings',{signal})});
  const settings=settingsQuery.data?.settings??fallbackSettings;
  const update=useMutation({
    mutationFn:(change:Partial<AppSettings>)=>{
      // La lingua si manda solo quando cambia: un altro dispositivo può averla appena scelta.
      const {theme,hideAmounts,quickAmountsCents}={...settings,...change};
      return api<SettingsResponse>('/settings',{method:'PUT',body:JSON.stringify({theme,hideAmounts,quickAmountsCents,...(change.locale&&{locale:change.locale})})});
    },
    onMutate:change=>{
      const previous=queryClient.getQueryData<SettingsResponse>(['settings']);
      queryClient.setQueryData<SettingsResponse>(['settings'],{settings:{...settings,...change}});
      const language=currentLocale();
      if(change.locale)applyLanguage(change.locale);
      return {previous,language};
    },
    onError:(_error,change,context)=>{
      queryClient.setQueryData(['settings'],context?.previous);
      if(change.locale&&context)applyLanguage(context.language);
    },
    onSuccess:async result=>{
      queryClient.setQueryData(['settings'],result);
      // Le schermate fuori da qui (PIN, primo accesso) leggono la lingua dalla sessione.
      const locale=result.settings.locale;
      if(!locale)return;
      await queryClient.cancelQueries({queryKey:['me']});
      queryClient.setQueryData<Session>(['me'],session=>session&&{user:{...session.user,locale}});
    },
  });
  const loaded=Boolean(settingsQuery.data);
  useEffect(()=>{if(loaded)applyTheme(settings.theme)},[loaded,settings.theme]);
  // Prima che la schermata si veda, così non compare mai un attimo nell'altra lingua.
  useLayoutEffect(()=>{if(settings.locale)applyLanguage(settings.locale)},[settings.locale]);
  const toggle=useCallback(()=>{
    if(update.isPending)return;
    update.mutate({hideAmounts:!settings.hideAmounts});
  },[settings.hideAmounts,update]);
  const setTheme=useCallback((theme:AppSettings['theme'])=>{
    if(theme===settings.theme)return;
    update.mutate({theme});
  },[settings.theme,update]);
  const setLocale=useCallback((locale:Locale)=>{
    // Conta la lingua che si vede: può averla appena portata la sessione da un altro dispositivo.
    if(locale===currentLocale())return;
    update.mutate({locale});
  },[update]);

  if(settingsQuery.isLoading)return <div className="splash"><BrandMark className="brand-mark" label="WorthSplit"/></div>;
  return <AmountPrivacyContext.Provider value={{hidden:settings.hideAmounts,toggle,isUpdating:update.isPending,theme:settings.theme,setTheme,setLocale}}>{children}</AmountPrivacyContext.Provider>;
}
