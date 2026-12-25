import React, {useState} from 'react';
import {BookOpen, ArrowRight, ExternalLink, ShieldCheck} from 'lucide-react';
import {Modal} from '@/components/ui/Modal';
import {useGuestLanguage,translate,type GuestLanguage} from '../i18n/GuestLanguage';
import {readGuide, guideText, categoryGuide,getServiceFeeConfig,displayGuideText,displayedLanguage} from '../i18n/stayGuide';
import {languageDirection} from '../i18n/languages';
import type {CategoryCode} from '@/types/guestcare';

export function StayGuideCard({value}: {value: unknown}) {
  const {language,t} = useGuestLanguage();
  const [open,setOpen] = useState(false);
  const guide=readGuide(value);
  if (!guide.sections.length) return null;
  const arrival=guide.sections.find(s=>s.id==='arrival');
  return <>
    <button type="button" onClick={()=>setOpen(true)} aria-haspopup="dialog" className="w-full rounded-2xl bg-white border border-emerald-200 shadow-sm p-4 sm:p-5 flex items-start sm:items-center gap-3 sm:gap-4 hover:border-[#0F4C40]/60 text-start transition-colors">
      <span className="shrink-0 bg-[#ECF5F2] rounded-xl p-3 text-[#0F4C40]"><BookOpen className="h-6 w-6"/></span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-base sm:text-lg text-[#0F4C40]">{t('House rules & service fees')}</span>
        <span className="block mt-1 text-xs sm:text-sm text-slate-600">{t('Check-in & checkout, included services, extra charges and safety.')}</span>
        {arrival && <span lang={displayedLanguage(arrival.text,language)} dir={languageDirection(displayedLanguage(arrival.text,language))} className="block mt-1 text-xs font-medium text-slate-500">{guideText(arrival,language)?.body}</span>}
        <span className="inline-flex mt-2 text-xs font-semibold text-[#0F4C40] gap-1 items-center">{t('Read the stay guide')} <ArrowRight className="h-3.5 w-3.5"/></span>
      </span>
    </button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('Stay guide')} description={t('House rules & service fees')} size="xl">
      <div dir={languageDirection(language)} className="space-y-4 text-start">
        <div className="grid sm:grid-cols-2 gap-3">
          {guide.sections.map(section=>{
            const entry=guideText(section,language);
            if(!entry)return null;
            const highlighted=['arrival','housekeeping','guests','keys','damage','emergency'].includes(section.id);
            return <section key={section.id} lang={displayedLanguage(section.text,language)} dir={languageDirection(displayedLanguage(section.text,language))} className={`rounded-xl border p-3.5 ${highlighted?'bg-[#F1F7F4] border-emerald-200':'bg-white border-slate-200'}`}>
              <h3 className="font-semibold text-sm text-[#0F4C40] flex items-center gap-1.5">{section.id==='emergency'&&<ShieldCheck className="h-4 w-4 shrink-0"/>}{entry.title}</h3>
              <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700 mt-1.5">{entry.body}</p>
            </section>;
          })}
        </div>
        {guide.website && <a href={guide.website} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F4C40] px-4 text-sm font-semibold text-white">{t('Visit our website')} <ExternalLink className="h-4 w-4"/></a>}
      </div>
    </Modal>
  </>;
}
export function ServiceFeeNotice({value,category,previewLanguage}: {value:unknown;category:CategoryCode;previewLanguage?:GuestLanguage}) {
  const context=useGuestLanguage();
  const language=previewLanguage||context.language;
  const t=previewLanguage?(text:string)=>translate(language,text):context.t;
  const guide=readGuide(value);
  const config=getServiceFeeConfig(guide,category);
  const relevant=categoryGuide(guide,category);
  const note=displayGuideText(config.note,language);
  if(!config.enabled||(!relevant.length&&!note))return null;
  return <details dir={languageDirection(language)} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-start" open>
    <summary className="cursor-pointer font-bold text-sm text-amber-900">{t('Service information & fees')}</summary>
    <div className="mt-2 space-y-2">
      {relevant.map(section=>{const entry=guideText(section,language);const lang=displayedLanguage(section.text,language);return entry&&<div key={section.id} lang={lang} dir={languageDirection(lang)}><h4 className="font-semibold text-xs text-amber-950">{entry.title}</h4><p className="whitespace-pre-line text-xs leading-relaxed text-amber-950">{entry.body}</p></div>})}
      {note&&<div lang={displayedLanguage(config.note,language)} dir={languageDirection(displayedLanguage(config.note,language))}><h4 className="font-semibold text-xs text-amber-950">{note.title}</h4><p className="whitespace-pre-line text-xs leading-relaxed text-amber-950">{note.body}</p></div>}
      {config.showReminder&&<p className="border-t border-amber-200 pt-2 text-xs text-amber-950">{t('Please contact reception to confirm availability and any applicable charges before ordering.')}</p>}
    </div>
  </details>;
}
