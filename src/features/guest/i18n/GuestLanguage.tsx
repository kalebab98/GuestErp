import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { Globe2 } from 'lucide-react';
import copy from './guest-copy.json';
import {portalConfigService} from '@/features/config/portalConfigService';

export const GUEST_LANGUAGES = [
  { code: 'en', label: 'English' }, { code: 'am', label: 'አማርኛ' },
  { code: 'ar', label: 'العربية' }, { code: 'fr', label: 'Français' },
] as const;
export type GuestLanguage = typeof GUEST_LANGUAGES[number]['code'];
export const GUEST_LANGUAGE_KEY = 'guestcare_guest_language_v1';
export function isGuestLanguage(value: unknown): value is GuestLanguage {
  return GUEST_LANGUAGES.some(l => l.code === value);
}
type Variables = Record<string, string | number>;
export function translate(language: GuestLanguage, text: string, vars: Variables = {}, custom?: Record<string,string>) {
  const entry = (copy as Record<string, Partial<Record<GuestLanguage, string>>>)[text];
  const override = custom && Object.prototype.hasOwnProperty.call(custom,text) ? custom[text] : undefined;
  const value = language === 'en' ? text : typeof override === 'string' && override.trim() ? override : entry?.[language] || text;
  return value.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match);
}
const context = createContext<{language: GuestLanguage; setLanguage: (l: GuestLanguage) => void; t: (s: string, vars?: Variables) => string}>({
  language: 'en', setLanguage: () => {}, t: (s, vars) => translate('en', s, vars),
});
function initialLanguage(): GuestLanguage {
  try { const saved = localStorage.getItem(GUEST_LANGUAGE_KEY); if (isGuestLanguage(saved)) return saved; } catch {}
  return 'en';
}
export function GuestLanguageProvider({children}: {children: React.ReactNode}) {
  const [language, setLanguage] = useState<GuestLanguage>(initialLanguage);
  const [translations,setTranslations] = useState(()=>portalConfigService.getBranding().guestTranslations);
  useEffect(()=>{const sync=()=>setTranslations(portalConfigService.getBranding().guestTranslations);sync();return portalConfigService.subscribe(sync);},[]);
  const {pathname} = useLocation();
  const isStaff = pathname === '/staff' || pathname.startsWith('/staff/');
  const active = isStaff ? 'en' : language;
  useEffect(() => {
    try { localStorage.setItem(GUEST_LANGUAGE_KEY, language); } catch {}
  }, [language]);
  useEffect(() => {
    document.documentElement.lang = active;
    document.documentElement.dir = active === 'ar' ? 'rtl' : 'ltr';
    return () => { document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; };
  }, [active]);
  const t=useCallback((s:string,vars?:Variables)=>translate(active,s,vars,active==='en'?undefined:translations?.[active]),[active,translations]);
  return <context.Provider value={{language: active, setLanguage, t}}>{children}</context.Provider>;
}
export const useGuestLanguage = () => useContext(context);
export function LanguagePicker({dark = false}: {dark?: boolean}) {
  const {language, setLanguage, t} = useGuestLanguage();
  return <label className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 min-h-9 text-xs font-semibold ${dark ? 'border-white/30 bg-white/10 text-white' : 'border-slate-200 bg-white text-[#0F4C40]'}`}>
    <Globe2 aria-hidden="true" className="h-4 w-4 shrink-0"/>
    <select aria-label={t('Language')} value={language} onChange={e => {if(isGuestLanguage(e.target.value)) setLanguage(e.target.value);}} className={`bg-transparent max-w-[108px] py-1 outline-none focus-visible:ring-2 ring-teal-500 rounded ${dark ? 'text-white' : ''}`}>
      {GUEST_LANGUAGES.map(l => <option lang={l.code} key={l.code} value={l.code} className="bg-white text-slate-900">{l.label}</option>)}
    </select>
  </label>;
}
