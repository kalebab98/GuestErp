import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { Globe2, ChevronDown } from 'lucide-react';
import copy from './guest-copy.json';
import { useGuestViewport } from '../hooks/useGuestViewport';
import {portalConfigService} from '@/features/config/portalConfigService';

import {GUEST_LANGUAGES,GuestLanguage,isGuestLanguage,languageDirection} from './languages';
export {GUEST_LANGUAGES,isGuestLanguage} from './languages';
export type {GuestLanguage} from './languages';
export const GUEST_LANGUAGE_KEY = 'guestcare_guest_language_v1';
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
  const isPortal = pathname === '/portal' || pathname.startsWith('/portal/');
  const isGuestChat = pathname === '/portal/messages';
  useGuestViewport(isPortal);
  useEffect(() => {
    if (isStaff) return;
    document.documentElement.dataset.guestUi = isPortal ? 'portal' : 'entry';
    document.documentElement.toggleAttribute('data-guest-chat', isGuestChat);
    return () => {
      delete document.documentElement.dataset.guestUi;
      document.documentElement.removeAttribute('data-guest-chat');
    };
  }, [isStaff, isPortal, isGuestChat]);
  const active = isStaff ? 'en' : language;
  useEffect(() => {
    try { localStorage.setItem(GUEST_LANGUAGE_KEY, language); } catch {}
  }, [language]);
  useEffect(() => {
    document.documentElement.lang = active;
    document.documentElement.dir = languageDirection(active);
    return () => { document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; };
  }, [active]);
  const t=useCallback((s:string,vars?:Variables)=>translate(active,s,vars,active==='en'?undefined:translations?.[active]),[active,translations]);
  return <context.Provider value={{language: active, setLanguage, t}}>{children}</context.Provider>;
}
export const useGuestLanguage = () => useContext(context);
export function LanguagePicker({dark = false}: {dark?: boolean}) {
  const {language, setLanguage, t} = useGuestLanguage();
  const selected = GUEST_LANGUAGES.find(item => item.code === language);
  return <label className={`guest-language-picker relative inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 min-h-9 text-xs font-semibold ${dark ? 'border-white/30 bg-white/10 text-white' : 'border-slate-200 bg-white text-[#0F4C40]'}`}>
    <Globe2 aria-hidden="true" className="h-4 w-4 shrink-0"/>
    <span aria-hidden="true" lang={language} className="min-w-0 truncate">{selected?.label || 'English'}</span>
    <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/>
    {/* Full pill is tappable. Keep the real native select keyboard and
        screen-reader accessible instead of building a custom dropdown. */}
    <select aria-label={t('Language')} value={language} onChange={e => {if(isGuestLanguage(e.target.value)) setLanguage(e.target.value);}} className="absolute inset-0 h-full w-full max-w-none cursor-pointer opacity-0">
      {GUEST_LANGUAGES.map(l => <option lang={l.code} key={l.code} value={l.code}>{l.label}</option>)}
    </select>
  </label>;
}
