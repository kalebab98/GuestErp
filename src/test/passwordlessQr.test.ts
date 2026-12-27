import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,cleanup,waitFor,act} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {GuestLanguageProvider,GUEST_LANGUAGE_KEY} from '@/features/guest/i18n/GuestLanguage';
import {GuestPortalPage} from '@/features/guest/pages/GuestPortalPage';
import {getActiveGuestToken,getRememberedGuest,REMEMBERED_GUEST_KEY,rememberVerifiedGuest} from '@/lib/guestAccessStorage';
import {startQrGuestSession,setStaffQrPaused} from '@/lib/apartmentAccess';
import {tokenService} from '@/lib/tokenService';
import {stayMessagingService} from '@/features/messaging/stayMessagingService';

const h=React.createElement;
function openPortal(path='/portal?unit=1A',strict=false) {
  const portal=h(MemoryRouter,{initialEntries:[path]},h(GuestLanguageProvider,{children:h(GuestPortalPage)}));
  return render(strict?h(React.StrictMode,null,portal):portal);
}

describe('Direct passwordless permanent QR entry',()=>{
  beforeEach(()=>{localStorage.clear();sessionStorage.clear();});
  afterEach(()=>{cleanup();vi.restoreAllMocks();});
  it('opens the guest portal immediately, preserves the language picker and reuses its credential across reloads',async()=>{
    openPortal('/portal?unit=1A',true);
    await screen.findByRole('heading',{name:'How can we help?'});
    expect(screen.queryByRole('heading',{name:'Welcome to Apartment 1A'})).toBeNull();
    expect(screen.queryByRole('button',{name:/^Continue$/})).toBeNull();
    expect(screen.queryByLabelText('Stay access code')).toBeNull();
    expect(getRememberedGuest()?.unit).toBe('1A');
    expect(getActiveGuestToken()?.length).toBe(64);
    // StrictMode replays the effect but one QR scan consumes only one session.
    expect(await tokenService.listDemoQrSessions()).toHaveLength(1);
    fireEvent.change(screen.getByRole('combobox',{name:'Language'}),{target:{value:'fr'}});
    await screen.findByRole('heading',{name:'Comment pouvons-nous vous aider ?'});
    expect(localStorage.getItem(GUEST_LANGUAGE_KEY)).toBe('fr');
    const token=getActiveGuestToken()!;
    cleanup();
    sessionStorage.clear();
    openPortal();
    await screen.findByRole('heading',{name:'Comment pouvons-nous vous aider ?'});
    expect(getActiveGuestToken()).toBe(token);
    expect(await tokenService.listDemoQrSessions()).toHaveLength(1);
  });
  it('does not automatically create a session without an explicit apartment QR, or after sign-out in another tab',async()=>{
    openPortal('/portal');
    await screen.findByText('Scan the permanent QR label inside your apartment.');
    expect(getActiveGuestToken()).toBeNull();
    cleanup();
    openPortal();
    await screen.findByRole('heading',{name:'How can we help?'});
    const saved=localStorage.getItem(REMEMBERED_GUEST_KEY)!;
    act(()=>{
      localStorage.removeItem(REMEMBERED_GUEST_KEY);
      window.dispatchEvent(new StorageEvent('storage',{key:REMEMBERED_GUEST_KEY,oldValue:saved,newValue:null}));
    });
    await screen.findByText('Signed out on this device.');
    expect(screen.queryByRole('heading',{name:'How can we help?'})).toBeNull();
    expect(getActiveGuestToken()).toBeNull();
    expect(getRememberedGuest()).toBeNull();
    expect(await tokenService.listDemoQrSessions()).toHaveLength(1);
  });
  it('automatically replaces a revoked device session on a fresh QR opening, never exposing the old scope',async()=>{
    const old=await startQrGuestSession('1A');
    const oldSession=(await tokenService.validateToken(old)).session!;
    rememberVerifiedGuest(old,'1A',true);
    await stayMessagingService.sendGuest(oldSession,'Old private message');
    await tokenService.revokeSession(oldSession.id,'Expired stay');
    openPortal();
    await screen.findByRole('heading',{name:'How can we help?'});
    const current=getActiveGuestToken()!;
    expect(current).not.toBe(old);
    const currentSession=(await tokenService.validateToken(current)).session!;
    expect(currentSession.reservationRef).not.toBe(oldSession.reservationRef);
    expect(await stayMessagingService.guestMessages(currentSession)).toEqual([]);
  });
  it('shows a recovery notice for a paused apartment; retry works after reception enables access',async()=>{
    await setStaffQrPaused('1A',true);
    openPortal();
    await screen.findByText('Guest access is not available yet. Please contact reception.');
    expect(screen.queryByRole('heading',{name:'How can we help?'})).toBeNull();
    expect(getActiveGuestToken()).toBeNull();
    await setStaffQrPaused('1A',false);
    fireEvent.click(screen.getByRole('button',{name:'Retry connection'}));
    await screen.findByRole('heading',{name:'How can we help?'});
    expect(getActiveGuestToken()?.length).toBe(64);
  });
  it('never replaces a remembered credential on a temporary validation error',async()=>{
    const token=await startQrGuestSession('1A');
    rememberVerifiedGuest(token,'1A',true);
    vi.spyOn(tokenService,'validateToken').mockResolvedValueOnce({valid:false,retryable:true,error:'Could not verify your stay. Please try again.'});
    openPortal();
    await screen.findByRole('button',{name:'Retry connection'});
    expect(getActiveGuestToken()).toBeNull();
    expect(getRememberedGuest()?.token).toBe(token);
    fireEvent.click(screen.getByRole('button',{name:'Retry connection'}));
    await screen.findByRole('heading',{name:'How can we help?'});
    expect(getActiveGuestToken()).toBe(token);
    expect(await tokenService.listDemoQrSessions()).toHaveLength(1);
  });
  it('creates distinct browser scopes, hides booking names and isolates direct messages',async()=>{
    const a=await startQrGuestSession('1A'),b=await startQrGuestSession('1A');
    expect(a).not.toBe(b);
    const s1=(await tokenService.validateToken(a)).session!;
    const s2=(await tokenService.validateToken(b)).session!;
    expect(s1.reservationRef).toMatch(/^qr-device:/);
    expect(s1.reservationRef).not.toBe(s2.reservationRef);
    expect(s1.guestName).toMatch(/^Guest device /);
    expect(s1.guestEmail).toBeUndefined();
    await stayMessagingService.sendGuest(s1,'Device A private chat');
    expect(await stayMessagingService.guestMessages(s2)).toEqual([]);
    const thread=(await stayMessagingService.staffThreads()).find(t=>t.reservation_ref===s1.reservationRef);
    expect(thread?.active).toBe(true);
    await stayMessagingService.sendStaff(thread!,'Private staff reply');
    expect((await stayMessagingService.guestMessages(s1)).map(m=>m.content)).toEqual(['Device A private chat','Private staff reply']);
    expect(await stayMessagingService.guestMessages(s2)).toEqual([]);
  });
  it('blocks unavailable units, pauses access and never revives disconnected devices',async()=>{
    await expect(startQrGuestSession('MISSING')).rejects.toThrow(/not available/);
    const old=await startQrGuestSession('1A');
    await setStaffQrPaused('1A',true);
    await expect(startQrGuestSession('1A')).rejects.toThrow(/not available/);
    expect((await tokenService.validateToken(old)).valid).toBe(false);
    await setStaffQrPaused('1A',false);
    expect((await tokenService.validateToken(old)).valid).toBe(false);
    const next=await startQrGuestSession('1A');
    expect(next).not.toBe(old);
    expect((await tokenService.validateToken(next)).valid).toBe(true);
  });
});
