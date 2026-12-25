import type { GuestLanguage } from './GuestLanguage';
import type { CategoryCode } from '@/types/guestcare';

export const GUIDE_SECTION_IDS = ['arrival','quiet','smoking','pets','guests','shared','care','electricity','safety','housekeeping','keys','damage','departure','emergency'] as const;
export type GuideSectionId = typeof GUIDE_SECTION_IDS[number];
export interface GuideText { title: string; body: string; }
export interface GuideSection { id: GuideSectionId; text: Partial<Record<GuestLanguage, GuideText>>; }
export interface StayGuide { website: string; sections: GuideSection[]; }
export const EMPTY_GUIDE: StayGuide = {website: '', sections: []};
export function readGuide(value: unknown): StayGuide {
  if (!value || typeof value !== 'object') return EMPTY_GUIDE;
  const raw = value as Partial<StayGuide>;
  if (!Array.isArray(raw.sections)) return EMPTY_GUIDE;
  const sections = GUIDE_SECTION_IDS.flatMap(id => {
    const section = raw.sections!.find(s => s?.id === id);
    if (!section?.text || typeof section.text !== 'object') return [];
    const text: GuideSection['text'] = {};
    for (const language of ['en', 'am', 'ar', 'fr'] as const) {
      const entry = section.text[language];
      if (entry && typeof entry.title === 'string' && typeof entry.body === 'string' && entry.title.trim() && entry.body.trim()) text[language] = entry;
    }
    return text.en ? [{id, text}] : [];
  });
  let website = '';
  try { const url = new URL(raw.website || ''); if (url.protocol === 'https:' && !url.username && !url.password) website = url.href; } catch {}
  return {website, sections};
}
export function guideText(section: GuideSection, language: GuestLanguage): GuideText | undefined {
  return section.text[language] || section.text.en;
}
const relevant: Partial<Record<CategoryCode, GuideSectionId[]>> = {
  housekeeping: ['housekeeping'],
  laundry: ['housekeeping'],
  comfort: ['housekeeping'],
  guest_services: ['arrival','guests','keys'],
  maintenance: ['electricity','damage'],
};
export function categoryGuide(guide: StayGuide, category: CategoryCode) {
  return guide.sections.filter(s => relevant[category]?.includes(s.id));
}
