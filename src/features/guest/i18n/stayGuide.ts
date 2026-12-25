import {GUEST_LANGUAGES,type GuestLanguage} from './languages';
import type { CategoryCode } from '@/types/guestcare';

export const GUIDE_SECTION_IDS = ['arrival','quiet','smoking','pets','guests','shared','care','electricity','safety','housekeeping','keys','damage','departure','emergency'] as const;
export type GuideSectionId = typeof GUIDE_SECTION_IDS[number];
export const SERVICE_CATEGORIES = [
  {code:'maintenance',label:'Maintenance'}, {code:'housekeeping',label:'Housekeeping'}, {code:'laundry',label:'Laundry'},
  {code:'shop_delivery',label:'Shop & Delivery'}, {code:'comfort',label:'Comfort'}, {code:'internet_tech',label:'Wi-Fi & Tech'},
  {code:'guest_services',label:'Front Desk'}, {code:'other',label:'Other Requests'},
] as const satisfies readonly {code:CategoryCode;label:string}[];
export interface GuideText { title: string; body: string; source?: string; }
export type LocalizedGuideText = Partial<Record<GuestLanguage, GuideText>>;
export interface GuideSection { id: GuideSectionId; text: LocalizedGuideText; }
export interface ServiceFeeConfig {
  enabled: boolean;
  sectionIds: GuideSectionId[];
  note: LocalizedGuideText;
  showReminder: boolean;
}
export interface StayGuide {
  website: string;
  sections: GuideSection[];
  serviceFees?: Partial<Record<CategoryCode, ServiceFeeConfig>>;
}
export const EMPTY_GUIDE: StayGuide = {website: '', sections: []};
export function sourceVersion(entry:GuideText|undefined):string {
  return JSON.stringify([entry?.title||'',entry?.body||'']);
}
export function isStaleTranslation(text:LocalizedGuideText,language:GuestLanguage):boolean {
  return language!=='en' && typeof text[language]?.source==='string' && text[language]?.source!==sourceVersion(text.en);
}
export function displayGuideText(text:LocalizedGuideText,language:GuestLanguage):GuideText|undefined {
  return (isStaleTranslation(text,language)?undefined:text[language]) || text.en;
}
export function displayedLanguage(text:LocalizedGuideText,language:GuestLanguage):GuestLanguage {
  return text[language] && !isStaleTranslation(text,language) ? language : 'en';
}
export function editGuideText(text:LocalizedGuideText,language:GuestLanguage,field:'title'|'body',value:string):LocalizedGuideText {
  const next={...text};
  if(language==='en'){
    // Preserve translations for review without displaying a stale fee after an English edit.
    for(const {code} of GUEST_LANGUAGES) {
      if(code!=='en' && next[code] && next[code]?.source===undefined) next[code]={...next[code]!,source:sourceVersion(text.en)};
    }
    next.en={title:'',body:'',...next.en,[field]:value};
  } else {
    next[language]={title:'',body:'',source:sourceVersion(text.en),...next[language],[field]:value};
  }
  return next;
}
export function reviewGuideTranslation(text:LocalizedGuideText,language:GuestLanguage):LocalizedGuideText {
  if(language==='en'||!text[language])return text;
  return {...text,[language]:{...text[language]!,source:sourceVersion(text.en)}};
}
function readText(value:unknown):LocalizedGuideText {
  if(!value||typeof value!=='object')return {};
  const raw=value as LocalizedGuideText;
  const result:LocalizedGuideText={};
  for(const {code} of GUEST_LANGUAGES){
    const entry=raw[code];
    if(entry && typeof entry.title==='string' && typeof entry.body==='string' && entry.title.trim() && entry.body.trim()) {
      result[code]={title:entry.title,body:entry.body,...(typeof entry.source==='string'?{source:entry.source}:{})};
    }
  }
  return result.en?result:{};
}
const defaults:Partial<Record<CategoryCode,GuideSectionId[]>>={
  housekeeping:['housekeeping'],laundry:['housekeeping'],comfort:['housekeeping'],
  guest_services:['arrival','guests','keys'],maintenance:['electricity','damage'],
};
export function defaultServiceFeeConfig(category:CategoryCode):ServiceFeeConfig {
  return {enabled:true,sectionIds:[...(defaults[category]||[])],note:{},showReminder:true};
}
export function getServiceFeeConfig(guide:StayGuide,category:CategoryCode):ServiceFeeConfig {
  return guide.serviceFees?.[category]||defaultServiceFeeConfig(category);
}
export function readGuide(value: unknown): StayGuide {
  if (!value || typeof value !== 'object') return EMPTY_GUIDE;
  const raw = value as Partial<StayGuide>;
  if (!Array.isArray(raw.sections)) return EMPTY_GUIDE;
  const sections = GUIDE_SECTION_IDS.flatMap(id => {
    const section = raw.sections!.find(s => s?.id === id);
    const text=readText(section?.text);
    return text.en ? [{id, text}] : [];
  });
  let website = '';
  try { const url = new URL(raw.website || ''); if (url.protocol === 'https:' && !url.username && !url.password) website = url.href; } catch {}
  const serviceFees:StayGuide['serviceFees']={};
  if(raw.serviceFees&&typeof raw.serviceFees==='object'){
    for(const {code} of SERVICE_CATEGORIES){
      const config=raw.serviceFees[code];
      if(!config||typeof config!=='object')continue;
      serviceFees[code]={
        enabled:config.enabled!==false,
        sectionIds:Array.isArray(config.sectionIds)?GUIDE_SECTION_IDS.filter(id=>config.sectionIds.includes(id)):defaultServiceFeeConfig(code).sectionIds,
        note:readText(config.note),
        showReminder:config.showReminder!==false,
      };
    }
  }
  return {website, sections,...(Object.keys(serviceFees).length?{serviceFees}:{})};
}
export function guideText(section: GuideSection, language: GuestLanguage): GuideText | undefined {
  return displayGuideText(section.text,language);
}
export function categoryGuide(guide: StayGuide, category: CategoryCode) {
  const config=getServiceFeeConfig(guide,category);
  return config.enabled?guide.sections.filter(s=>config.sectionIds.includes(s.id)):[];
}
