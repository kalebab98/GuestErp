import React, {useState} from 'react';
import {BookOpen, ArrowRight, ExternalLink, ShieldCheck} from 'lucide-react';
import {Modal} from '@/components/ui/Modal';
import {useGuestLanguage} from '../i18n/GuestLanguage';
import {readGuide, guideText, categoryGuide} from '../i18n/stayGuide';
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
        {arrival && <span className="block mt-1 text-xs font-medium text-slate-500">{guideText(arrival,language)?.body}</span>}
        <span className="inline-flex mt-2 text-xs font-semibold text-[#0F4C40] gap-1 items-center">{t('Read the stay guide')} <ArrowRight className="h-3.5 w-3.5"/></span>
      </span>
    </button>
    <Modal isOpen={open} onClose={()=>setOpen(false)} title={t('Stay guide')} description={t('House rules & service fees')} size="xl">
      <div dir={language==='ar'?'rtl':'ltr'} className="space-y-4 text-start">
        <div className="grid sm:grid-cols-2 gap-3">
          {guide.sections.map(section=>{
            const entry=guideText(section,language);
            if(!entry)return null;
            const highlighted=['arrival','housekeeping','guests','keys','damage','emergency'].includes(section.id);
            return <section key={section.id} lang={section.text[language]?language:'en'} className={`rounded-xl border p-3.5 ${highlighted?'bg-[#F1F7F4] border-emerald-200':'bg-white border-slate-200'}`}>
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
export function ServiceFeeNotice({value,category}: {value:unknown;category:CategoryCode}) {
  const {language,t}=useGuestLanguage();
  const relevant=categoryGuide(readGuide(value),category);
  if(!relevant.length)return null;
  return <details className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-start" open>
    <summary className="cursor-pointer font-bold text-sm text-amber-900">{t('Service information & fees')}</summary>
    <div className="mt-2 space-y-2">
      {relevant.map(section=>{const entry=guideText(section,language);return entry&&<div key={section.id} lang={section.text[language]?language:'en'}><h4 className="font-semibold text-xs text-amber-950">{entry.title}</h4><p className="whitespace-pre-line text-xs leading-relaxed text-amber-950">{entry.body}</p></div>})}
      <p className="border-t border-amber-200 pt-2 text-xs text-amber-950">{t('Please contact reception to confirm availability and any applicable charges before ordering.')}</p>
    </div>
  </details>;
}
