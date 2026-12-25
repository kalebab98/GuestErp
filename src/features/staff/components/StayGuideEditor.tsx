import {useState,useEffect} from 'react';
import {Button} from '@/components/ui/Button';
import {Input} from '@/components/ui/Input';
import {Textarea} from '@/components/ui/Textarea';
import {portalConfigService} from '@/features/config/portalConfigService';
import {GUEST_LANGUAGES,GuestLanguage,languageDirection} from '@/features/guest/i18n/languages';
import {GUIDE_SECTION_IDS,GuideSectionId,readGuide,StayGuide,SERVICE_CATEGORIES,ServiceFeeConfig,getServiceFeeConfig,LocalizedGuideText,editGuideText,reviewGuideTranslation,isStaleTranslation} from '@/features/guest/i18n/stayGuide';
import {ServiceFeeNotice} from '@/features/guest/components/StayGuideCard';
import type {CategoryCode} from '@/types/guestcare';
import {isDemoMode} from '@/lib/supabase';

function LocalizedFields({name,text,locale,onChange}:{name:string;text:LocalizedGuideText;locale:GuestLanguage;onChange:(text:LocalizedGuideText)=>void}) {
  const current=text[locale];
  const stale=isStaleTranslation(text,locale);
  return <div className="space-y-2">
    {locale!=='en'&&text.en&&<div className="rounded-lg bg-slate-100 p-2 text-xs text-slate-600 whitespace-pre-line"><strong>English source:</strong> {text.en.title}<br/>{text.en.body}</div>}
    <Input label={name+' title'} dir={languageDirection(locale)} value={current?.title||''} onChange={e=>onChange(editGuideText(text,locale,'title',e.target.value))}/>
    <Textarea label={name+' description'} dir={languageDirection(locale)} rows={4} value={current?.body||''} onChange={e=>onChange(editGuideText(text,locale,'body',e.target.value))}/>
    {locale!=='en'&&!current?.title&&<p className="text-xs text-slate-500">No translation yet — guests see the English source.</p>}
    {stale&&<div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900 space-y-2">
      <p>English policy changed. This translation is retained for review, but guests see English until you confirm it is up to date.</p>
      <Button type="button" size="sm" variant="outline" disabled={!current?.title.trim()||!current?.body.trim()} onClick={()=>onChange(reviewGuideTranslation(text,locale))}>Confirm translation is up to date</Button>
    </div>}
  </div>;
}
export function StayGuideEditor({value,mode='guide'}:{value:unknown;mode?:'guide'|'fees'}) {
  const [guide,setGuide]=useState<StayGuide>(()=>readGuide(value));
  const [base,setBase]=useState(()=>JSON.stringify(readGuide(value)));
  const [dirty,setDirty]=useState(false);
  useEffect(()=>{if(!dirty){const next=readGuide(value);setGuide(next);setBase(JSON.stringify(next));}},[value,dirty]);
  const [locale,setLocale]=useState<GuestLanguage>('en');
  const [category,setCategory]=useState<CategoryCode>('housekeeping');
  const [saving,setSaving]=useState(false);
  const [status,setStatus]=useState('');
  const config=getServiceFeeConfig(guide,category);
  function change(update:(prev:StayGuide)=>StayGuide) {
    setStatus('');setDirty(true);setGuide(update);
  }
  function editSection(id:GuideSectionId,text:LocalizedGuideText) {
    change(prev=>({...prev,sections:GUIDE_SECTION_IDS.flatMap(sectionId=>sectionId===id?[{id,text}]:prev.sections.filter(s=>s.id===sectionId))}));
  }
  function editConfig(patch:Partial<ServiceFeeConfig>) {
    change(prev=>({...prev,serviceFees:{...prev.serviceFees,[category]:{...getServiceFeeConfig(prev,category),...patch}}}));
  }
  function validateText(text:LocalizedGuideText,required:boolean) {
    for(const entry of Object.values(text)){
      if(entry&&Boolean(entry.title.trim())!==Boolean(entry.body.trim()))throw new Error('Complete both title and description for each translation.');
    }
    const anyContent=Object.values(text).some(entry=>entry?.title.trim()||entry?.body.trim());
    if((required||anyContent)&&(!text.en?.title.trim()||!text.en.body.trim()))throw new Error('Each published section or note requires an English title and description.');
  }
  async function save(event:React.FormEvent) {
    event.preventDefault();
    setSaving(true);setStatus('');
    try {
      await portalConfigService.syncFromSupabase();
      if(JSON.stringify(readGuide(portalConfigService.getBranding().stayGuide))!==base)throw new Error('The stay guide changed elsewhere. Reopen this tab before editing again.');
      if(guide.website&&!readGuide(guide).website)throw new Error('Use a valid HTTPS website URL.');
      for(const section of guide.sections) validateText(section.text,true);
      for(const notice of Object.values(guide.serviceFees||{})) if(notice)validateText(notice.note,false);
      const validated=readGuide(guide);
      await portalConfigService.updateBranding({stayGuide:validated});
      setGuide(validated);setBase(JSON.stringify(validated));setDirty(false);setStatus((mode==='fees'?'Service information & fees':'Stay guide')+(isDemoMode?' saved in demo mode.':' saved live.'));
    } catch(error) {setStatus(error instanceof Error?error.message:'Unable to save guide.');} finally {setSaving(false);}
  }
  const sectionEditor=(id:GuideSectionId)=>{
    const section=guide.sections.find(s=>s.id===id);
    return <section key={id} className="border rounded-xl p-3 space-y-2"><p className="text-xs font-semibold text-slate-500">{section?.text.en?.title||id}</p><LocalizedFields name={id} text={section?.text||{}} locale={locale} onChange={text=>editSection(id,text)}/></section>;
  };
  return <form onSubmit={save} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
    <div><h2 className="text-lg font-bold">{mode==='fees'?'Service information & fees':'Stay guide & house rules'}</h2>
      <p className="text-sm text-slate-600 mt-1">{mode==='fees'?'Choose what appears in each service request, edit the linked rules and fees, and add information specific to that category. Changes save to the same live guest configuration.':'Maintain the house rules and published charges. Changes here are also reflected in linked service fee panels.'} Editing English marks older translations for review to prevent outdated prices appearing to guests.</p></div>
    {mode==='guide'&&<Input label="Property website (HTTPS)" type="url" value={guide.website} onChange={e=>change(prev=>({...prev,website:e.target.value}))}/>}
    <label className="block text-sm font-semibold">Editing language <select value={locale} onChange={e=>setLocale(e.target.value as GuestLanguage)} className="ml-2 rounded-lg border p-2 text-sm">{GUEST_LANGUAGES.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
    {mode==='guide'?<div className="grid xl:grid-cols-2 gap-4">{GUIDE_SECTION_IDS.map(sectionEditor)}</div>:<>
      <label className="block text-sm font-semibold">Service category <select className="ml-2 rounded-lg border p-2 text-sm" value={category} onChange={e=>setCategory(e.target.value as CategoryCode)}>{SERVICE_CATEGORIES.map(c=><option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
      <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div className="space-y-4 min-w-0">
          <div className="rounded-xl border p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={config.enabled} onChange={e=>editConfig({enabled:e.target.checked})}/> Show service information & fees</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.showReminder} onChange={e=>editConfig({showReminder:e.target.checked})}/> Show the standard reception confirmation reminder</label>
            <h3 className="font-semibold text-sm mt-3">Linked stay guide sections</h3>
            <p className="text-xs text-slate-500">Select which sections guests see. Linked text uses the same content everywhere.</p>
            {guide.sections.map(section=><label key={section.id} className="flex gap-2 items-start text-sm"><input className="mt-1" type="checkbox" checked={config.sectionIds.includes(section.id)} onChange={e=>editConfig({sectionIds:e.target.checked?[...config.sectionIds,section.id]:config.sectionIds.filter(id=>id!==section.id)})}/>{section.text.en?.title||section.id}</label>)}
          </div>
          <div className="rounded-xl border p-3 space-y-2"><h3 className="text-sm font-bold">Category-specific information (optional)</h3><p className="text-xs text-slate-500">Add extra conditions or prices for this category only. Leave empty if no extra information is needed. Remove the note to clear it in all languages.</p><LocalizedFields name="Service note" text={config.note} locale={locale} onChange={note=>editConfig({note})}/>{Object.keys(config.note).length>0&&<Button type="button" size="sm" variant="outline" onClick={()=>{if(window.confirm("Remove this category note in all languages?"))editConfig({note:{}});}}>Remove category note</Button>}</div>
        </div>
        <div className="space-y-3 min-w-0"><h3 className="text-sm font-semibold">Guest preview</h3>
          {config.enabled&&(config.sectionIds.some(id=>guide.sections.some(s=>s.id===id))||config.note.en?.body)?<ServiceFeeNotice value={guide} category={category} previewLanguage={locale}/>:<div className="rounded-xl border border-dashed p-4 text-sm text-slate-500">No information panel will appear for this category.</div>}
          <p className="text-xs text-slate-500">Preview reflects your draft. Save to publish.</p>
        </div>
      </div>
      {config.sectionIds.length>0&&<div className="space-y-3"><h3 className="font-semibold text-sm">Edit linked information and fees</h3><p className="text-xs text-slate-500">These edits also update the main stay guide and other categories that use these sections.</p><div className="grid xl:grid-cols-2 gap-4">{config.sectionIds.map(sectionEditor)}</div></div>}
    </>}
    {status&&<p role="status" className="text-sm font-medium">{status}</p>}
    <Button type="submit" loading={saving} disabled={!dirty}>{mode==='fees'?'Save service information & fees':'Save stay guide'}</Button>
  </form>
}
