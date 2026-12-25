// Single source of truth for the supported guest locales.
export const GUEST_LANGUAGES = [
  {code:'en',label:'English'}, {code:'am',label:'አማርኛ'}, {code:'ar',label:'العربية'},
  {code:'zh-CN',label:'简体中文'}, {code:'fr',label:'Français'}, {code:'es',label:'Español'},
  {code:'de',label:'Deutsch'}, {code:'ru',label:'Русский'}, {code:'pt',label:'Português'},
  {code:'tr',label:'Türkçe'}, {code:'hi',label:'हिन्दी'}, {code:'ja',label:'日本語'},
] as const;
export type GuestLanguage = typeof GUEST_LANGUAGES[number]['code'];
export type TranslationLanguage = Exclude<GuestLanguage,'en'>;
export function isGuestLanguage(value: unknown): value is GuestLanguage {
  return GUEST_LANGUAGES.some(l=>l.code===value);
}
export function languageDirection(language:GuestLanguage):'rtl'|'ltr' {
  return language==='ar'?'rtl':'ltr';
}
