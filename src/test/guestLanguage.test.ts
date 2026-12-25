import {describe,it,expect} from 'vitest';
import {translate,isGuestLanguage} from '@/features/guest/i18n/GuestLanguage';
import {readGuide,guideText,categoryGuide} from '@/features/guest/i18n/stayGuide';

describe('guest language and database-owned stay guide',()=>{
  it('translates known UI and staff-managed labels, persists only supported choices, falls back to the source',()=>{
    expect(isGuestLanguage('ar')).toBe(true);
    expect(isGuestLanguage('de')).toBe(false);
    expect(translate('fr','Send Request')).toBe('Envoyer la demande');
    expect(translate('ar','Welcome to Apartment {unit}',{unit:'1A'})).toContain('1A');
    expect(translate('am','Unknown staff-managed offer')).toBe('Unknown staff-managed offer');
    expect(translate('fr','Fresh towels',{}, {'Fresh towels':'Serviettes personnalisées'})).toBe('Serviettes personnalisées');
    expect(translate('en','Fresh towels',{}, {'Fresh towels':'other'})).toBe('Fresh towels');
  });
  it('validates untrusted guide content, retains the English fallback, and only accepts HTTPS',()=>{
    expect(readGuide(null).sections).toEqual([]);
    const guide=readGuide({website:'javascript:alert(1)',sections:[{id:'housekeeping',text:{en:{title:'Housekeeping',body:'Extra: $6 (1,000 ETB)'},fr:{title:'',body:'missing'}}},{id:'unknown',text:{en:{title:'invalid',body:'invalid'}}}]});
    expect(guide.website).toBe('');
    expect(guide.sections.length).toBe(1);
    expect(categoryGuide(guide,'laundry')).toEqual(guide.sections);
    expect(categoryGuide(guide,'internet_tech')).toEqual([]);
    expect(guideText(guide.sections[0],'fr')?.body).toBe('Extra: $6 (1,000 ETB)');
    expect(readGuide({...guide,website:'https://stadiumapartments.net/'}).website).toBe('https://stadiumapartments.net/');
  });
});
