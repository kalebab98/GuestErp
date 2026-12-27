import { useCallback, useEffect, useRef, useState } from 'react';
import { tokenService } from '@/lib/tokenService';
import { startQrGuestSession } from '@/lib/apartmentAccess';
import { isDemoMode } from '@/lib/supabase';
import {
  discardGuestToken, forgetGuestDevice, getActiveGuestToken, getGuestAccessCandidate,
  getSelectedGuestUnit, normalizeApartmentUnit, parseRememberedGuest,
  rememberVerifiedGuest, REMEMBERED_GUEST_KEY, selectGuestUnit, suspendActiveGuestToken,
} from '@/lib/guestAccessStorage';
import { portalConfigService } from '@/features/config/portalConfigService';
import { requestService } from '@/features/requests/requestService';
import { PortalSession } from '@/types/guestcare';

interface StayState {
  session: PortalSession | null;
  loading: boolean;
  error: string | null;
  retryable: boolean;
}
const loadingState: StayState = {session:null, loading:true, error:null, retryable:false};

class StayValidationError extends Error {
  constructor(message: string, public retryable = false) { super(message); }
}
const unitOf = (session: PortalSession) => normalizeApartmentUnit(session.apartmentRef.split(' - ')[0]);

async function validate(token: string, expectedUnit: string | null): Promise<PortalSession> {
  let result;
  try { result = await tokenService.validateToken(token); }
  catch { throw new StayValidationError('Could not verify your stay. Please try again.', true); }
  if (!result.valid || !result.session) {
    throw new StayValidationError(result.error || 'Your stay access has expired.', Boolean(result.retryable));
  }
  const unit = unitOf(result.session);
  if (!unit || (expectedUnit && unit !== expectedUnit)) {
    throw new StayValidationError('This access pass belongs to a different apartment.');
  }
  return result.session;
}

async function syncGuestData() {
  if (!isDemoMode) {
    try { await Promise.all([requestService.syncFromSupabase(), portalConfigService.syncFromSupabase()]); }
    catch { throw new StayValidationError('Could not load your stay. Check your connection and try again.', true); }
  }
}

/** All guest routes restore and validate the same per-tab stay before showing data. */
export function useGuestStay(unitParam: string | null = null, tokenParam: string | null = null) {
  const [state, setState] = useState<StayState>(loadingState);
  const [retryCount, setRetryCount] = useState(0);
  const [selectedUnit, setSelectedUnit] = useState<string | null>(() => getSelectedGuestUnit());
  const generation = useRef(0);
  const sessionToken = useRef<string | null>(null);
  const pendingLogin = useRef<{token:string;unit:string} | null>(null);
  // React StrictMode can replay the mount effect. Share its in-flight issuance
  // so opening a single QR does not create two independent device sessions.
  const pendingIssue = useRef<{unit:string;promise:Promise<string>} | null>(null);
  const accessUnit = unitParam !== null ? normalizeApartmentUnit(unitParam) : selectedUnit;
  const routeKey = JSON.stringify([unitParam, tokenParam]);
  const [loadedRoute, setLoadedRoute] = useState<string | null>(null);

  const fail = useCallback((error: unknown, token: string | null) => {
    const retryable = error instanceof StayValidationError && error.retryable;
    if (!retryable) discardGuestToken(token);
    else suspendActiveGuestToken(token);
    sessionToken.current = null;
    setState({session:null, loading:false, retryable, error:error instanceof Error ? error.message : 'Unable to verify your stay.'});
  }, []);

  useEffect(() => {
    const run = ++generation.current;
    setState(loadingState);
    setLoadedRoute(routeKey);
    sessionToken.current = null;
    const unit = unitParam !== null ? normalizeApartmentUnit(unitParam) : getSelectedGuestUnit();
    setSelectedUnit(unit);
    if (unitParam !== null && !unit) {
      selectGuestUnit(null);
      setState({session:null, loading:false, error:'Invalid apartment QR. Please scan the label in your apartment.', retryable:false});
      return () => { generation.current++; };
    }
    if (pendingLogin.current?.unit !== unit) pendingLogin.current = null;
    const pending = pendingLogin.current;
    let token = tokenParam || pending?.token || getGuestAccessCandidate(unit);
    selectGuestUnit(unit);
    // Only an explicit apartment QR can start a new session automatically.
    // Requests/messages and the generic portal route only restore credentials.
    const autoUnit = unitParam !== null && !tokenParam ? unit : null;
    if (!token && !autoUnit) {
      setState({...loadingState, loading:false});
      return () => { generation.current++; };
    }
    async function restore() {
      let newLogin = Boolean(tokenParam || pending);
      try {
        let verified: PortalSession | null = null;
        if (token) {
          try {
            verified = await validate(token, unit);
          } catch (error) {
            if (run !== generation.current) return;
            // An expired or revoked saved session must never reopen its old
            // history. A fresh QR scan may instead start a new device scope.
            // A temporary network error must keep the credential for retry.
            if (!autoUnit || !(error instanceof StayValidationError) || error.retryable) throw error;
            discardGuestToken(token);
            pendingLogin.current = null;
            token = null;
          }
          if (run !== generation.current) return;
        }
        if (!verified && autoUnit) {
          let issue = pendingIssue.current;
          if (!issue || issue.unit !== autoUnit) {
            issue = {unit:autoUnit,promise:startQrGuestSession(autoUnit)};
            pendingIssue.current = issue;
          }
          try { token = await issue.promise; }
          finally { if (pendingIssue.current === issue) pendingIssue.current = null; }
          if (run !== generation.current) return;
          pendingLogin.current = {token,unit:autoUnit};
          verified = await validate(token, autoUnit);
          newLogin = true;
        }
        if (!verified || !token) throw new StayValidationError('Your stay access has expired.');
        if (run !== generation.current) return;
        const actualUnit = unitOf(verified)!;
        rememberVerifiedGuest(token, actualUnit, newLogin);
        pendingLogin.current = null;
        sessionToken.current = token;
        setSelectedUnit(actualUnit);
        if (tokenParam) window.history.replaceState(window.history.state, '', `/portal?unit=${encodeURIComponent(actualUnit)}`);
        await syncGuestData();
        if (run === generation.current) setState({session:verified, loading:false, error:null, retryable:false});
      } catch (error) {
        if (run === generation.current) {
          if (!(error instanceof StayValidationError && error.retryable)) pendingLogin.current = null;
          fail(error, token);
        }
      }
    }
    // A different tab may sign out while validation is still in flight.
    const onForget = (event: StorageEvent) => {
      if (event.key === REMEMBERED_GUEST_KEY && !event.newValue && parseRememberedGuest(event.oldValue)?.token === token) {
        discardGuestToken(token);
        generation.current++;
        sessionToken.current = null;
        pendingLogin.current = null;
        setState({...loadingState,loading:false,error:'Signed out on this device.'});
      }
    };
    window.addEventListener('storage', onForget);
    void restore();
    return () => { generation.current++; window.removeEventListener('storage', onForget); };
  }, [unitParam, tokenParam, routeKey, retryCount, fail]);

  useEffect(() => {
    const session = state.session;
    const token = sessionToken.current;
    if (!session || !token) return;
    let active = true;
    let checking = false;
    let lastCheck = Date.now();
    const revalidate = async () => {
      if (!active || checking || document.hidden) return;
      // Visibility and focus often fire together.
      if (Date.now() - lastCheck < 1500) return;
      checking = true;
      lastCheck = Date.now();
      try {
        const verified = await validate(token, unitOf(session));
        if (!active || sessionToken.current !== token || getActiveGuestToken() !== token) return;
        if (verified.reservationRef !== session.reservationRef) throw new StayValidationError('Your stay has changed. Please open your guest portal again.');
        if (verified.guestName !== session.guestName || verified.apartmentRef !== session.apartmentRef ||
            verified.checkOutDate !== session.checkOutDate || verified.checkInDate !== session.checkInDate) {
          setState(prev => ({...prev,session:verified}));
        }
      } catch (error) {
        if (active && sessionToken.current === token) fail(error, token);
      } finally { checking = false; }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === REMEMBERED_GUEST_KEY && !event.newValue && parseRememberedGuest(event.oldValue)?.unit === unitOf(session)) {
        discardGuestToken(token);
        generation.current++;
        sessionToken.current = null;
        pendingLogin.current = null;
        setState({...loadingState,loading:false,error:'Signed out on this device.'});
      }
    };
    const timer = window.setInterval(() => void revalidate(), 30000);
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
      window.removeEventListener('storage', onStorage);
    };
  }, [state.session, fail]);

  function forget() {
    generation.current++;
    sessionToken.current = null;
    pendingLogin.current = null;
    pendingIssue.current = null;
    forgetGuestDevice(accessUnit);
    setState({...loadingState,loading:false,error:'Signed out on this device.'});
  }

  return {
    ...(loadedRoute === routeKey ? state : loadingState),
    accessUnit, forget,
    retry: () => setRetryCount(count => count + 1),
  };
}
