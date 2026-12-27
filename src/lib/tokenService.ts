// Token Service & Session Management
// Cryptographic token validation, SHA-256 hashing, cross-device Supabase sync, expiration, and revocation

import { isDemoMode } from './supabase';
import { generateSecureToken, hashToken } from './crypto';
import { pmsService } from '@/features/pms/pmsService';
import { rateLimiter } from './rateLimit';
import { PortalSession } from '@/types/guestcare';
import {
  validateGuestTokenInSupabase,
  insertPortalSessionToSupabase,
  findPortalSessionByHashInSupabase,
  revokePortalSessionInSupabase,
  revokeReservationSessionsInSupabase,
} from './supabaseSync';

export interface TokenValidationResult {
  valid: boolean;
  error?: string;
  retryable?: boolean;
  session?: PortalSession;
}

export interface GeneratedTokenResult {
  rawToken: string;
  tokenHash: string;
  portalUrl: string;
  session: PortalSession;
}

const STORAGE_KEY = 'guestcare_portal_sessions';
const UNIT_TOKENS_KEY = 'guestcare_unit_qr_tokens_v1';

function loadStoredSessions(): PortalSession[] {
  if (!isDemoMode) return [];
  try {
    if (typeof localStorage !== 'undefined') {
      const data = localStorage.getItem(STORAGE_KEY);
      if (data) return JSON.parse(data);
    }
  } catch {
    // Ignore in test runner
  }
  return [];
}

function saveStoredSessions(sessions: PortalSession[]): void {
  if (!isDemoMode) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    }
  } catch {
    // Ignore in test runner
  }
}

function loadUnitTokenMap(): Record<string, GeneratedTokenResult> {
  try {
    if (typeof localStorage !== 'undefined') {
      const data = localStorage.getItem(UNIT_TOKENS_KEY);
      if (data) return JSON.parse(data);
    }
  } catch {
    // Ignore
  }
  return {};
}

function saveUnitTokenMap(map: Record<string, GeneratedTokenResult>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UNIT_TOKENS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore
  }
}

class TokenService {
  private inMemorySessions: PortalSession[] = loadStoredSessions();

  /**
   * Generates a new cryptographic portal token for an eligible PMS reservation
   * and persists the SHA-256 hash to Supabase `guestcare.portal_sessions` for cross-device scanning.
   */
  async createPortalSession(reservationId: string, gracePeriodHours = 2, demoToken?: string, demoDevice = false): Promise<GeneratedTokenResult> {
    const pms = pmsService.getAdapter();
    const eligibility = await pms.verifyStayEligibility(reservationId);

    if (!eligibility.isEligible || !eligibility.reservation) {
      throw new Error(eligibility.reason || 'Reservation is not eligible for portal access');
    }

    const res = eligibility.reservation;
    const rawToken = isDemoMode && demoToken ? demoToken : generateSecureToken();
    const tokenHash = await hashToken(rawToken);

    const checkIn = new Date(res.checkInDate);
    const checkOut = new Date(res.checkOutDate);
    const expiresAt = new Date(checkOut.getTime() + gracePeriodHours * 60 * 60 * 1000);

    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `sess-${Date.now()}`;
    const privateDevice = isDemoMode && demoDevice;
    const newSession: PortalSession = {
      id,
      reservationRef: privateDevice ? `qr-device:${id}` : res.id,
      ...(privateDevice ? {demoParentReservationRef:res.id} : {}),
      apartmentRef: `${res.apartment.unitNumber} - ${res.apartment.name}`,
      guestName: privateDevice ? `Guest device ${id.slice(-6).toUpperCase()}` : res.primaryGuest.fullName,
      guestEmail: privateDevice ? undefined : res.primaryGuest.email,
      guestPhone: privateDevice ? undefined : res.primaryGuest.phone,
      tokenHash,
      checkInDate: checkIn.toISOString(),
      checkOutDate: checkOut.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastActiveAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    // Persist locally AND to live Supabase database so ANY mobile device can scan the QR
    await insertPortalSessionToSupabase(newSession);
    if (isDemoMode) this.inMemorySessions = loadStoredSessions();
    this.inMemorySessions.push(newSession);
    saveStoredSessions(this.inMemorySessions);

    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const portalUrl = `${baseUrl}/portal?token=${rawToken}&unit=${encodeURIComponent(res.apartment.unitNumber)}`;

    return {
      rawToken,
      tokenHash,
      portalUrl,
      session: newSession,
    };
  }

  /**
   * Returns a stable reusable QR session for a unit so printed QR codes remain valid across reloads,
   * unless forceRotate is true (when staff clicks Reset).
   */
  async getOrCreateUnitSession(
    unitNumber: string,
    reservationId: string,
    forceRotate = false
  ): Promise<GeneratedTokenResult> {
    const map = loadUnitTokenMap();
    const existing = map[unitNumber];
    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

    if (
      !forceRotate &&
      existing &&
      existing.session.reservationRef === reservationId &&
      !existing.session.revokedAt &&
      new Date(existing.session.expiresAt) > new Date()
    ) {
      // Ensure portalUrl reflects current origin (e.g. https://guest-erp.vercel.app) and unit code
      const syncedUrl = `${baseUrl}/portal?token=${existing.rawToken}&unit=${encodeURIComponent(unitNumber)}`;
      // Ensure session exists in Supabase as well
      const inDb = await findPortalSessionByHashInSupabase(existing.tokenHash);
      if (isDemoMode || (inDb && !inDb.revokedAt && new Date(inDb.expiresAt) > new Date())) {
        return { ...existing, portalUrl: syncedUrl };
      }
    }

    const created = await this.createPortalSession(reservationId);
    map[unitNumber] = created;
    saveUnitTokenMap(map);
    return created;
  }

  /**
   * Validates a raw token from the QR code across both local cache and live Supabase:
   */
  async validateToken(rawToken: string, clientIp = 'client'): Promise<TokenValidationResult> {
    if (!rawToken || rawToken.trim().length < 32) {
      return { valid: false, error: 'Invalid or missing QR access token.' };
    }

    const allowed = rateLimiter.isAllowed(`auth:${clientIp}`, 10, 60 * 1000);
    if (!allowed) {
      const waitSec = rateLimiter.getResetSeconds(`auth:${clientIp}`, 60 * 1000);
      return {
        valid: false,
        retryable: true,
        error: `Too many validation attempts. Please wait ${waitSec} seconds.`,
      };
    }

    if (!isDemoMode) {
      try {
        const session = await validateGuestTokenInSupabase(rawToken.trim());
        if (session) rateLimiter.reset(`auth:${clientIp}`);
        return session ? { valid: true, session } : { valid: false, error: 'Invalid, revoked or expired access pass.' };
      } catch { return { valid: false, retryable: true, error: 'Could not verify your stay. Check your connection and try again.' }; }
    }

    const calculatedHash = await hashToken(rawToken.trim());

    // In demo mode, re-read the shared fixture before checking revocation.
    // In production every validation has already been performed by Supabase.
    this.inMemorySessions = loadStoredSessions();
    const session = this.inMemorySessions.find(s => s.tokenHash === calculatedHash);

    if (!session) {
      return { valid: false, error: 'Access token not recognized or already expired.' };
    }

    if (session.revokedAt) {
      return {
        valid: false,
        error: `This access pass was revoked on ${new Date(session.revokedAt).toLocaleDateString()}. Reason: ${session.revocationReason || 'Manual revocation'}.`,
      };
    }

    const now = new Date();
    const expiresAt = new Date(session.expiresAt);
    if (now >= expiresAt) {
      return {
        valid: false,
        error: 'Your stay access pass has expired following checkout. Please contact reception.',
      };
    }

    // PMS verification
    const pms = pmsService.getAdapter();
    const eligibility = await pms.verifyStayEligibility(session.demoParentReservationRef || session.reservationRef);
    if (!eligibility.isEligible) {
      return {
        valid: false,
        error: eligibility.reason || 'Reservation is no longer active in the property system.',
      };
    }

    if (session.demoParentReservationRef && (!eligibility.reservation || eligibility.reservation.stayStatus !== 'checked_in' ||
      Date.parse(eligibility.reservation.checkInDate)>now.getTime() || Date.parse(eligibility.reservation.checkOutDate)<=now.getTime() ||
      eligibility.reservation.apartment.unitNumber!==session.apartmentRef.split(' - ')[0])) return {valid:false,error:'Invalid or expired access pass'};
    session.lastActiveAt = now.toISOString();
    rateLimiter.reset(`auth:${clientIp}`);

    return {
      valid: true,
      session,
    };
  }

  /** Demo-only staff inbox: never infer or expose parent stay records to guests. */
  async listDemoQrSessions(): Promise<PortalSession[]> {
    if (!isDemoMode) return [];
    const active: PortalSession[]=[];
    const now=Date.now();
    for(const session of loadStoredSessions()) {
      if(!session.demoParentReservationRef||session.revokedAt||Date.parse(session.expiresAt)<=now)continue;
      const stay=await pmsService.getAdapter().getReservation(session.demoParentReservationRef);
      if(stay?.stayStatus==='checked_in'&&Date.parse(stay.checkInDate)<=now&&Date.parse(stay.checkOutDate)>now&&stay.apartment.unitNumber===session.apartmentRef.split(' - ')[0])active.push(session);
    }
    return active;
  }

  /**
   * Manually revokes a session
   */
  async revokeSession(sessionId: string, reason: string): Promise<boolean> {
    if (isDemoMode) this.inMemorySessions = loadStoredSessions();
    const session = this.inMemorySessions.find(s => s.id === sessionId);
    if (!session) return false;

    session.revokedAt = new Date().toISOString();
    session.revocationReason = reason;
    saveStoredSessions(this.inMemorySessions);
    await revokePortalSessionInSupabase(sessionId, reason);
    return true;
  }

  /**
   * Revoke all sessions for a reservation
   */
  async revokeAllForReservation(reservationRef: string, reason: string): Promise<number> {
    if (isDemoMode) this.inMemorySessions = loadStoredSessions();
    let count = 0;
    const now = new Date().toISOString();
    this.inMemorySessions.forEach(s => {
      if (s.reservationRef === reservationRef && !s.revokedAt) {
        s.revokedAt = now;
        s.revocationReason = reason;
        count++;
      }
    });
    if (count > 0) {
      saveStoredSessions(this.inMemorySessions);
    }

    // Also clear unit QR cache for this reservation
    const map = loadUnitTokenMap();
    Object.keys(map).forEach(unit => {
      if (map[unit]?.session?.reservationRef === reservationRef) {
        delete map[unit];
      }
    });
    saveUnitTokenMap(map);

    await revokeReservationSessionsInSupabase(reservationRef, reason);
    return count;
  }

  async listSessions(): Promise<PortalSession[]> {
    return [...this.inMemorySessions];
  }
}

export const tokenService = new TokenService();
