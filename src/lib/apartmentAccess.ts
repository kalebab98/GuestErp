// A printed apartment URL is public; only a current stay's secret grants access.
import { hashToken } from './crypto';
import { isDemoMode, supabase } from './supabase';
import { tokenService } from './tokenService';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEMO_KEY = 'guestcare_demo_stay_access_codes';
const demoPending = new Map<string, Promise<string>>();

export function normalizeApartmentUnit(unit: string | null | undefined): string | null {
  const value = unit?.trim().toUpperCase() || '';
  return /^[A-Z0-9-]{1,24}$/.test(value) ? value : null;
}

export function apartmentPortalUrl(unit: string, origin: string): string {
  const normalized = normalizeApartmentUnit(unit);
  if (!normalized) throw new Error('Invalid apartment number.');
  return `${origin.replace(/\/$/, '')}/portal?unit=${encodeURIComponent(normalized)}`;
}

export function normalizeStayAccessCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

export function formatStayAccessCode(code: string): string {
  return normalizeStayAccessCode(code).match(/.{1,4}/g)?.join('-') || '';
}

export async function deriveStayAccessToken(unit: string, code: string): Promise<string> {
  const normalizedUnit = normalizeApartmentUnit(unit);
  const normalizedCode = normalizeStayAccessCode(code);
  if (!normalizedUnit || normalizedCode.length !== 12 || [...normalizedCode].some(c => !ALPHABET.includes(c))) {
    throw new Error('Enter the 12-character access code provided by reception.');
  }
  return hashToken(`guestcare:permanent-qr:v1:${normalizedUnit}:${normalizedCode}`);
}

function generateDemoCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => ALPHABET[byte & 31]).join('');
}

// Production codes are issued/retrieved atomically in Supabase, not browser storage.
export async function getStaffStayAccessCode(unit: string, reservationId: string, rotate = false): Promise<string | null> {
  const normalized = normalizeApartmentUnit(unit);
  if (!normalized) throw new Error('Invalid apartment number.');
  if (!isDemoMode) {
    const { data, error } = await supabase.rpc('staff_unit_access_code', {
      unit_code: normalized, expected_reservation_ref: reservationId, rotate_code: rotate,
    });
    if (error) throw new Error(error.message);
    return typeof data === 'string' ? data : null;
  }

  // Demo only; the live credential never uses this local cache. Keep one
  // key per unit so parallel QR card loads cannot overwrite one another.
  const storageKey = `${DEMO_KEY}:${normalized}`;
  let existing: { reservationId: string; code: string } | null = null;
  try { existing = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { /* empty demo */ }
  if (!rotate && existing?.reservationId === reservationId) return existing.code;
  const pendingKey = `${normalized}:${reservationId}`;
  const pending = demoPending.get(pendingKey);
  if (pending && !rotate) return pending;
  const issue = (async () => {
    if (pending) await pending;
    if (rotate) await tokenService.revokeAllForReservation(reservationId, 'Stay access code reset');
    const code = generateDemoCode();
    const token = await deriveStayAccessToken(normalized, code);
    await tokenService.createPortalSession(reservationId, 2, token);
    localStorage.setItem(storageKey, JSON.stringify({ reservationId, code }));
    return code;
  })();
  demoPending.set(pendingKey, issue);
  try { return await issue; } finally { if (demoPending.get(pendingKey) === issue) demoPending.delete(pendingKey); }
}
