import React from 'react';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {MemoryRouter,Routes,Route,useLocation} from 'react-router-dom';
import {GuestLanguageProvider,GUEST_LANGUAGE_KEY,LanguagePicker} from '@/features/guest/i18n/GuestLanguage';
import {HomePage} from '@/pages/HomePage';
import {StayGuideCard,ServiceFeeNotice} from '@/features/guest/components/StayGuideCard';
import {REMEMBERED_GUEST_KEY} from '@/lib/guestAccessStorage';
import {readFileSync} from 'node:fs';
import {StayGuideEditor} from '@/features/staff/components/StayGuideEditor';
import {portalConfigService} from '@/features/config/portalConfigService';
import {readGuide} from '@/features/guest/i18n/stayGuide';

const h=React.createElement;
const guide=JSON.parse(readFileSync('supabase/migrations/20261226000012_stadium_stay_guide.sql','utf8').split('$guide$')[1]);
const translations=JSON.parse(readFileSync('supabase/migrations/20261226000013_expand_stay_guide_languages.sql','utf8').split('$languages$')[1]);
const expandedGuide=readGuide({...guide,sections:guide.sections.map((section:any)=>({...section,text:{...section.text,...translations[section.id]}}))});
function Destination(){const loc=useLocation();return h('div',{},loc.pathname+loc.search);}
function withLocale(child:React.ReactNode){return h(MemoryRouter,{},h(GuestLanguageProvider,{children:child}));}
describe('guest language components',()=>{
  beforeEach(()=>{localStorage.removeItem(GUEST_LANGUAGE_KEY);localStorage.removeItem(REMEMBERED_GUEST_KEY);});
  afterEach(()=>cleanup());
  it('puts returning guest before staff login, changes locale and continues to the revalidated unit URL',async()=>{
    localStorage.setItem(REMEMBERED_GUEST_KEY,JSON.stringify({token:'a'.repeat(64),unit:'1A'}));
    render(withLocale(h(Routes,{},h(Route,{path:'/',element:h(HomePage)}),h(Route,{path:'/portal',element:h(Destination)}))));
    const button=screen.getByRole('button',{name:'Continue to Guest Portal'});
    const staff=screen.getByLabelText('Staff Email');
    expect(button.compareDocumentPosition(staff)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Language'),{target:{value:'ar'}});
    await waitFor(()=>expect(document.documentElement.dir).toBe('rtl'));
    expect(localStorage.getItem(GUEST_LANGUAGE_KEY)).toBe('ar');
    fireEvent.click(screen.getByRole('button',{name:'متابعة إلى بوابة الضيوف'}));
    expect(screen.getByText('/portal?unit=1A')).toBeTruthy();
  });
  it('shows the same database guide and localized fee content in French',()=>{
    localStorage.setItem(GUEST_LANGUAGE_KEY,'fr');
    render(withLocale(h(React.Fragment,{},h(StayGuideCard,{value:guide}),h(ServiceFeeNotice,{value:guide,category:'laundry'}))));
    expect(screen.getByText(/Lessive supplémentaire : 10 \$/)).toBeTruthy();
    expect(screen.getByText('Informations et tarifs')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Règlement et tarifs/}));
    expect(screen.getByText(/Remplacement d’une carte-clé perdue : 30 \$/)).toBeTruthy();
    expect(screen.getByRole('link',{name:/Visiter notre site/}).getAttribute('href')).toBe('https://stadiumapartments.net/');
    expect(screen.getByText(/23 h et 7 h/)).toBeTruthy();
    expect(screen.getByText(/20 % de frais administratifs/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Fermer'}));
    expect(screen.queryByText(/Remplacement d’une carte-clé perdue/)).toBeNull();
  });
  it('offers all twelve guest languages and switches the visible service notice to Chinese',async()=>{
    render(withLocale(h(React.Fragment,{},h(LanguagePicker),h(ServiceFeeNotice,{value:expandedGuide,category:'laundry'}))));
    expect(screen.getAllByRole('option')).toHaveLength(12);
    fireEvent.change(screen.getByLabelText('Language'),{target:{value:'zh-CN'}});
    await waitFor(()=>expect(document.documentElement.lang).toBe('zh-CN'));
    expect(screen.getByText('服务信息与费用')).toBeTruthy();
    expect(screen.getByText(/额外洗衣：每次10美元/)).toBeTruthy();
    expect(localStorage.getItem(GUEST_LANGUAGE_KEY)).toBe('zh-CN');
  });
  it('edits a linked fee and category-specific note via staff controls, saves and displays the new fee',async()=>{
    portalConfigService.resetDefaults();
    await portalConfigService.updateBranding({stayGuide:expandedGuide});
    render(h(StayGuideEditor,{value:expandedGuide,mode:'fees'}));
    fireEvent.change(screen.getByLabelText('Service category'),{target:{value:'laundry'}});
    fireEvent.change(screen.getByLabelText('housekeeping description'),{target:{value:'Extra laundry: $12 per load'}});
    fireEvent.change(screen.getByLabelText('Service note title'),{target:{value:'Pickup times'}});
    fireEvent.change(screen.getByLabelText('Service note description'),{target:{value:'Contact reception before pickup.'}});
    fireEvent.change(screen.getByLabelText('Editing language'),{target:{value:'zh-CN'}});
    expect(screen.getByText('服务信息与费用')).toBeTruthy();
    expect(screen.getAllByText(/Extra laundry: \$12 per load/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button',{name:'Confirm translation is up to date'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Save service information & fees'}));
    await waitFor(()=>expect(screen.getByRole('status').textContent).toContain('saved in demo mode'));
    const saved=portalConfigService.getBranding().stayGuide;
    expect(saved?.serviceFees?.laundry?.note.en?.title).toBe('Pickup times');
    cleanup();
    render(h(ServiceFeeNotice,{value:saved,category:'laundry',previewLanguage:'zh-CN'}));
    expect(screen.getByText('Extra laundry: $12 per load')).toBeTruthy();
    expect(screen.getByText('Contact reception before pickup.')).toBeTruthy();
    portalConfigService.resetDefaults();
  });
  it('does not show invented policy content when no setting exists',()=>{
    render(withLocale(h(StayGuideCard,{value:null})));
    expect(screen.queryByRole('button',{name:/House rules/})).toBeNull();
  });
});
