import {useState,useEffect} from 'react';
import {Button} from '@/components/ui/Button';
import {Input} from '@/components/ui/Input';
import {Textarea} from '@/components/ui/Textarea';
import {portalConfigService} from '@/features/config/portalConfigService';
import {GUEST_LANGUAGES, GuestLanguage} from '@/features/guest/i18n/GuestLanguage';
import {GUIDE_SECTION_IDS, readGuide, StayGuide} from '@/features/guest/i18n/stayGuide';

export function StayGuideEditor({value}:{value:unknown}) {
  const [guide,setGuide]=useState<StayGuide>(()=>readGuide(value));
  const [base,setBase]=useState(()=>JSON.stringify(readGuide(value)));
  const [dirty,setDirty]=useState(false);
  useEffect(()=>{if(!dirty){const next=readGuide(value);setGuide(next);setBase(JSON.stringify(next));}},[value,dirty]);
  const [locale,setLocale]=useState<GuestLanguage>('en');
  const [saving,setSaving]=useState(false);
  const [status,setStatus]=useState('');
  function edit(id:typeof GUIDE_SECTION_IDS[number],field:'title'|'body',text:string) {
    setStatus('');setDirty(true);
    setGuide(prev=>{
      const found=prev.sections.find(s=>s.id===id);
      const next={id,text:{...found?.text,[locale]:{title:'',body:'',...found?.text[locale],[field]:text}}};
      return {...prev,sections:[...prev.sections.filter(s=>s.id!==id),next]};
    });
  }
  async function save(event:React.FormEvent) {
    event.preventDefault();
    setSaving(true);setStatus('');
    try {
      await portalConfigService.syncFromSupabase();
      if(JSON.stringify(readGuide(portalConfigService.getBranding().stayGuide))!==base)throw new Error('The stay guide changed elsewhere. Reopen this tab before editing again.');
      if(guide.website && !readGuide(guide).website)throw new Error('Use a valid HTTPS website URL.');
      for(const section of guide.sections){
        for(const entry of Object.values(section.text)) {
          if(entry && Boolean(entry.title.trim())!==Boolean(entry.body.trim()))throw new Error('Complete both title and description for each translation.');
        }
        if (!section.text.en?.title.trim() || !section.text.en.body.trim()) throw new Error('Each section requires an English title and description.');
      }
      const validated=readGuide(guide);
      if(!validated.sections.length)throw new Error('Add at least one complete section.');
      await portalConfigService.updateBranding({stayGuide:validated});
      setGuide(validated);setBase(JSON.stringify(validated));setDirty(false);setStatus('Stay guide saved live.');
    } catch(error) {setStatus(error instanceof Error?error.message:'Unable to save guide.');} finally {setSaving(false);}
  }
  return <form onSubmit={save} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
    <div><h2 className="text-lg font-bold">Stay guide & service fees</h2><p className="text-sm text-slate-600 mt-1">Maintain the house rules, published charges and translations. Keep prices and policies consistent in every language; missing translations fall back to English.</p></div>
    <Input label="Property website (HTTPS)" type="url" value={guide.website} onChange={e=>{setStatus('');setDirty(true);setGuide({...guide,website:e.target.value})}}/>
    <label className="block text-sm font-semibold">Editing language <select value={locale} onChange={e=>setLocale(e.target.value as GuestLanguage)} className="ml-2 rounded-lg border p-2 text-sm"><>{GUEST_LANGUAGES.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}</></select></label>
    <div className="grid xl:grid-cols-2 gap-4" dir={locale==='ar'?'rtl':'ltr'}>
      {GUIDE_SECTION_IDS.map(id=>{const section=guide.sections.find(s=>s.id===id);return <section key={id} className="border rounded-xl p-3 space-y-2"><p className="text-xs font-semibold text-slate-500">{section?.text.en?.title||id}</p><Input label={`${id} title`} value={section?.text[locale]?.title||''} onChange={e=>edit(id,'title',e.target.value)}/><Textarea label={`${id} description`} rows={4} value={section?.text[locale]?.body||''} onChange={e=>edit(id,'body',e.target.value)}/></section>})}
    </div>
    {status&&<p role="status" className="text-sm font-medium">{status}</p>}
    <Button type="submit" loading={saving}>Save stay guide</Button>
  </form>
}
