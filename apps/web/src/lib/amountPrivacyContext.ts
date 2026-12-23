import { createContext,useContext } from 'react';
import type { Locale } from './language';

export type AppSettings={theme:'light'|'dark'|'system';hideAmounts:boolean;quickAmountsCents:string[];locale?:Locale};
export type SettingsResponse={settings:AppSettings};
type AmountPrivacy={hidden:boolean;toggle:()=>void;isUpdating:boolean;theme:AppSettings['theme'];setTheme:(theme:AppSettings['theme'])=>void;setLocale:(locale:Locale)=>void};

export const fallbackSettings:AppSettings={theme:'system',hideAmounts:false,quickAmountsCents:['5000','10000','15000','25000','45000']};
export const AmountPrivacyContext=createContext<AmountPrivacy>({hidden:false,toggle:()=>undefined,isUpdating:false,theme:'system',setTheme:()=>undefined,setLocale:()=>undefined});

export function useAmountPrivacy(){return useContext(AmountPrivacyContext)}
