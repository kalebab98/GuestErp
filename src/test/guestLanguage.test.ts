import {describe,it,expect} from 'vitest';
import {translate,isGuestLanguage,GUEST_LANGUAGES} from '@/features/guest/i18n/GuestLanguage';
import copy from '@/features/guest/i18n/guest-copy.json';
import {readGuide,guideText,categoryGuide,getServiceFeeConfig,editGuideText,isStaleTranslation,reviewGuideTranslation,displayGuideText,displayedLanguage} from '@/features/guest/i18n/stayGuide';

describe('guest language and database-owned stay guide',()=>{
  it('translates known UI and staff-managed labels, persists only supported choices, falls back to the source',()=>{
    expect(isGuestLanguage('ar')).toBe(true);
    expect(isGuestLanguage('de')).toBe(true);
    expect(isGuestLanguage('zh-CN')).toBe(true);
    expect(isGuestLanguage('xx')).toBe(false);
    expect(translate('fr','Send Request')).toBe('Envoyer la demande');
    expect(translate('ar','Welcome to Apartment {unit}',{unit:'1A'})).toContain('1A');
    expect(translate('zh-CN','Welcome to Apartment {unit}',{unit:'1A'})).toContain('1A');
    expect(translate('am','Unknown staff-managed offer')).toBe('Unknown staff-managed offer');
    expect(translate('fr','Fresh towels',{}, {'Fresh towels':'Serviettes personnalisées'})).toBe('Serviettes personnalisées');
    expect(translate('en','Fresh towels',{}, {'Fresh towels':'other'})).toBe('Fresh towels');
  });
  it('covers every existing interface phrase in all 12 languages without dropping variables',()=>{
    expect(GUEST_LANGUAGES.length).toBe(12);
    for(const [key,raw] of Object.entries(copy)){
      const translations=raw as Record<string,string>;
      for(const {code} of GUEST_LANGUAGES){
        if(code==='en')continue;
        expect(translations[code]?.trim(),key+' / '+code).toBeTruthy();
        expect((translations[code].match(/\{[a-zA-Z][a-zA-Z0-9]*\}/g)||[]).sort(),key+' / '+code).toEqual((key.match(/\{[a-zA-Z][a-zA-Z0-9]*\}/g)||[]).sort());
      }
    }
  });
  it('validates untrusted guide content, retains English fallback, and only accepts HTTPS',()=>{
    expect(readGuide(null).sections).toEqual([]);
    const guide=readGuide({website:'javascript:alert(1)',sections:[{id:'housekeeping',text:{en:{title:'Housekeeping',body:'Extra: $6 (1,000 ETB)'},fr:{title:'',body:'missing'},'zh-CN':{title:'清洁',body:'额外服务：6美元（1,000 ETB）'}}},{id:'unknown',text:{en:{title:'invalid',body:'invalid'}}}]});
    expect(guide.website).toBe('');
    expect(guide.sections.length).toBe(1);
    expect(categoryGuide(guide,'laundry')).toEqual(guide.sections);
    expect(categoryGuide(guide,'internet_tech')).toEqual([]);
    expect(guideText(guide.sections[0],'fr')?.body).toBe('Extra: $6 (1,000 ETB)');
    expect(guideText(guide.sections[0],'zh-CN')?.body).toContain('6美元');
    expect(readGuide({...guide,website:'https://stadiumapartments.net/'}).website).toBe('https://stadiumapartments.net/');
  });
  it('does not display a stale translated fee following an English price update',()=>{
    const original={en:{title:'Extra cleaning',body:'$6'},'zh-CN':{title:'额外清洁',body:'6美元'}};
    expect(displayGuideText(original,'zh-CN')?.body).toBe('6美元');
    const changed=editGuideText(original,'en','body','$8');
    expect(isStaleTranslation(changed,'zh-CN')).toBe(true);
    expect(displayGuideText(changed,'zh-CN')?.body).toBe('$8');
    expect(displayedLanguage(changed,'zh-CN')).toBe('en');
    const edited=editGuideText(changed,'zh-CN','body','8美元');
    expect(isStaleTranslation(edited,'zh-CN')).toBe(true);
    const approved=reviewGuideTranslation(edited,'zh-CN');
    expect(isStaleTranslation(approved,'zh-CN')).toBe(false);
    expect(displayGuideText(approved,'zh-CN')?.body).toBe('8美元');
  });
  it('preserves category settings and allows independent information, links and disabling',()=>{
    const guide=readGuide({
      website:'https://stadiumapartments.net/',
      sections:[{id:'housekeeping',text:{en:{title:'Cleaning',body:'Fee $6'}}},{id:'arrival',text:{en:{title:'Arrival',body:'3 PM'}}}],
      serviceFees:{
        housekeeping:{enabled:false,sectionIds:['housekeeping'],note:{},showReminder:true},
        laundry:{enabled:true,sectionIds:['arrival','unrecognized'],showReminder:false,note:{en:{title:'Extra laundry',body:'$10 per load'},'zh-CN':{title:'额外洗衣',body:'每次10美元'}}},
      },
    });
    expect(categoryGuide(guide,'housekeeping')).toEqual([]);
    expect(categoryGuide(guide,'laundry').map(s=>s.id)).toEqual(['arrival']);
    expect(getServiceFeeConfig(guide,'laundry').showReminder).toBe(false);
    expect(displayGuideText(getServiceFeeConfig(guide,'laundry').note,'zh-CN')?.body).toBe('每次10美元');
    expect(categoryGuide(guide,'comfort').map(s=>s.id)).toEqual(['housekeeping']);
    expect(readGuide(guide)).toEqual(guide);
  });
});
