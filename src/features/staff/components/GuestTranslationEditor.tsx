import {useState,useEffect} from 'react';
import {Button} from '@/components/ui/Button';
import {Textarea} from '@/components/ui/Textarea';
import {portalConfigService, PortalBrandingConfig} from '@/features/config/portalConfigService';
import {translate,GUEST_LANGUAGES} from '@/features/guest/i18n/GuestLanguage';
import {TranslationLanguage as Locale,languageDirection} from '@/features/guest/i18n/languages';
type Translations = NonNullable<PortalBrandingConfig['guestTranslations']>;
export function GuestTranslationEditor({sources, value}:{sources:string[];value:PortalBrandingConfig['guestTranslations']}) {
  const [locale,setLocale]=useState<Locale>('am');
  const [draft,setDraft]=useState<Translations>(value||{});
  const [base,setBase]=useState(()=>JSON.stringify(value||{}));
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  const [status,setStatus]=useState('');
  const [query,setQuery]=useState('');
  useEffect(()=>{if(!dirty){setDraft(value||{});setBase(JSON.stringify(value||{}));}},[value,dirty]);
  const keys=[...new Set(sources.filter(s=>typeof s==='string'&&s.trim()))].sort();
  const filtered=keys.filter(k=>k.toLowerCase().includes(query.toLowerCase()));
  async function save(e:React.FormEvent) {
    e.preventDefault();setSaving(true);setStatus('');
    try {
      await portalConfigService.syncFromSupabase();
      if(JSON.stringify(portalConfigService.getBranding().guestTranslations||{})!==base)throw new Error('Translations have changed elsewhere. Reopen the editor and try again.');
      await portalConfigService.updateBranding({guestTranslations:draft});
      setBase(JSON.stringify(draft));setDirty(false);setStatus('Translations saved live.');
    } catch(err) { setStatus(err instanceof Error?err.message:'Could not save translations.'); }
    finally {setSaving(false);}
  }
  return <form onSubmit={save} className="bg-white rounded-2xl border p-5 space-y-4">
    <h2 className="text-lg font-bold">Guest content translations</h2>
    <p className="text-sm text-slate-600">Translate staff-managed branding, categories, presets, cards and FAQs. An empty override uses the built-in translation when available, otherwise the original text. Guest messages are never sent to a translation service.</p>
    <div className="flex flex-wrap items-center gap-3">
      <label className="font-semibold text-sm">Language <select className="border p-2 rounded-lg ml-2" value={locale} onChange={e=>setLocale(e.target.value as Locale)}>{GUEST_LANGUAGES.filter(l=>l.code!=='en').map(l=><option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
      <input aria-label="Filter content" placeholder="Filter content…" value={query} onChange={e=>setQuery(e.target.value)} className="flex-1 min-w-40 rounded-lg border p-2 text-sm"/>
    </div>
    <p className="text-xs text-slate-500">{filtered.length} of {keys.length} entries</p>
    <div className="grid xl:grid-cols-2 gap-3">
      {filtered.map(source=>{
        const suggested=translate(locale,source);
        const custom=draft[locale]?.[source]||'';
        return <div key={source} className="border rounded-xl p-3 space-y-2">
          <p className="text-sm text-slate-800 break-words">{source}</p>
          <Textarea label="Translation" rows={2} dir={languageDirection(locale)} value={custom} placeholder={suggested===source?'Enter translation':suggested} onChange={e=>{const text=e.target.value;setDirty(true);setStatus('');setDraft(prev=>{const next={...prev[locale]};if(text.trim())next[source]=text;else delete next[source];return {...prev,[locale]:next};})}}/>
        </div>;
      })}
    </div>
    {status&&<p role="status" className="text-sm font-semibold">{status}</p>}
    <Button type="submit" loading={saving} disabled={!dirty}>Save translations</Button>
  </form>;
}
