import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  discardGuestToken, forgetGuestDevice, getActiveGuestToken, getGuestAccessCandidate,
  getRememberedGuest, getSelectedGuestUnit, rememberVerifiedGuest, selectGuestUnit,
  REMEMBERED_GUEST_KEY,
} from '@/lib/guestAccessStorage';
import { tokenService } from '@/lib/tokenService';
import { useGuestStay } from '@/features/guest/hooks/useGuestStay';
import type { PortalSession } from '@/types/guestcare';

const tokenA = 'a'.repeat(64), tokenB = 'b'.repeat(64);
const session: PortalSession = {
  id:'session-a', reservationRef:'stay-a', apartmentRef:'1A - Test room', guestName:'Test guest',
  tokenHash:'', checkInDate:'2026-12-25T00:00:00Z', checkOutDate:'2027-01-05T00:00:00Z',
  expiresAt:'2027-01-05T00:00:00Z', lastActiveAt:'2026-12-26T00:00:00Z', createdAt:'2026-12-25T00:00:00Z',
};
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

describe('Remembered guest device', () => {
  it('retains only the stay credential and unit across tab closure', () => {
    rememberVerifiedGuest(tokenA,'1A',true);
    sessionStorage.clear();
    expect(getActiveGuestToken()).toBeNull();
    expect(getRememberedGuest()).toEqual({token:tokenA,unit:'1A'});
    expect(getSelectedGuestUnit()).toBe('1A');
    expect(getGuestAccessCandidate('1A')).toBe(tokenA);
  });

  it('does not restore another apartment or replace a newer remembered stay with an older tab', () => {
    rememberVerifiedGuest(tokenA,'1A',true);
    expect(getGuestAccessCandidate('1B')).toBeNull();
    selectGuestUnit('1B');
    expect(getActiveGuestToken()).toBeNull();
    rememberVerifiedGuest(tokenB,'1B',true);
    rememberVerifiedGuest(tokenA,'1A',false);
    expect(getActiveGuestToken()).toBe(tokenA);
    expect(getRememberedGuest()).toEqual({token:tokenB,unit:'1B'});
    discardGuestToken(tokenA);
    expect(getRememberedGuest()?.token).toBe(tokenB);
  });

  it('forgets the current stay without retaining its token', () => {
    rememberVerifiedGuest(tokenA,'1A',true);
    forgetGuestDevice();
    expect(getActiveGuestToken()).toBeNull();
    expect(getRememberedGuest()).toBeNull();
    expect(getSelectedGuestUnit()).toBe('1A');
  });

  it('rejects malformed remembered credentials', () => {
    localStorage.setItem(REMEMBERED_GUEST_KEY,JSON.stringify({token:'1234',unit:'1A'}));
    expect(getRememberedGuest()).toBeNull();
  });

  it('verifies a saved token before activating it and preserves it on temporary connection failure', async () => {
    rememberVerifiedGuest(tokenA,'1A',true);
    sessionStorage.clear();
    const validate = vi.spyOn(tokenService,'validateToken')
      .mockResolvedValueOnce({valid:false,retryable:true,error:'Connection failed'})
      .mockResolvedValueOnce({valid:true,session});
    const {result, unmount} = renderHook(() => useGuestStay());
    await waitFor(() => expect(result.current.retryable).toBe(true));
    expect(result.current.session).toBeNull();
    expect(getActiveGuestToken()).toBeNull();
    expect(getRememberedGuest()?.token).toBe(tokenA);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.session?.reservationRef).toBe('stay-a'));
    expect(validate).toHaveBeenCalledTimes(2);
    expect(getActiveGuestToken()).toBe(tokenA);
    unmount();
  });

  it('removes a revoked saved token and requires a new QR opening', async () => {
    rememberVerifiedGuest(tokenA,'1A',true);
    sessionStorage.clear();
    vi.spyOn(tokenService,'validateToken').mockResolvedValue({valid:false,error:'Invalid, revoked or expired access pass.'});
    const {result,unmount} = renderHook(() => useGuestStay());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.session).toBeNull();
    expect(result.current.accessUnit).toBe('1A');
    expect(getRememberedGuest()).toBeNull();
    expect(getActiveGuestToken()).toBeNull();
    unmount();
  });
});
