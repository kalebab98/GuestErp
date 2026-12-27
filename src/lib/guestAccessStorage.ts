// Remember only the high-entropy stay token and its public apartment locator.
// Guest details are never stored by this module.
// Guest RPCs continue to use the per-tab credential (not the shared fallback).
export const REMEMBERED_GUEST_KEY = 'guestcare_remembered_stay_v1';
const TOKEN_KEY = 'guestcare_token';
const UNIT_KEY = 'guestcare_apartment_unit';
const LEGACY_SESSION_KEY = 'guestcare_active_session';

export interface GuestAccess { token: string; unit: string; }

export function normalizeApartmentUnit(unit: string | null | undefined): string | null {
  const value = typeof unit === 'string' ? unit.trim().toUpperCase() : '';
  return /^[A-Z0-9-]{1,24}$/.test(value) ? value : null;
}

function readStorage(kind: 'localStorage' | 'sessionStorage', key: string): string | null {
  try { return window[kind].getItem(key); } catch { return null; }
}
function writeStorage(kind: 'localStorage' | 'sessionStorage', key: string, value: string | null) {
  try {
    if (value === null) window[kind].removeItem(key);
    else window[kind].setItem(key, value);
  } catch { /* Storage may be disabled; don't bypass the server session check. */ }
}

export function parseRememberedGuest(raw: string | null): GuestAccess | null {
  try {
    const record = raw ? JSON.parse(raw) : null;
    const unit = normalizeApartmentUnit(record?.unit);
    return unit && typeof record?.token === 'string' && /^[a-f0-9]{64}$/.test(record.token)
      ? {token: record.token, unit} : null;
  } catch { return null; }
}
export function getRememberedGuest(): GuestAccess | null {
  return parseRememberedGuest(readStorage('localStorage', REMEMBERED_GUEST_KEY));
}
export function getActiveGuestToken(): string | null {
  return readStorage('sessionStorage', TOKEN_KEY);
}
export function getSelectedGuestUnit(): string | null {
  return normalizeApartmentUnit(readStorage('sessionStorage', UNIT_KEY)) || getRememberedGuest()?.unit || null;
}

// A specific room URL must never silently restore a different apartment.
export function getGuestAccessCandidate(unit: string | null): string | null {
  const active = getActiveGuestToken();
  const activeUnit = normalizeApartmentUnit(readStorage('sessionStorage', UNIT_KEY));
  if (active && (!unit || !activeUnit || activeUnit === unit)) return active;
  const saved = getRememberedGuest();
  return saved && (!unit || saved.unit === unit) ? saved.token : null;
}

export function selectGuestUnit(unit: string | null) {
  const previous = normalizeApartmentUnit(readStorage('sessionStorage', UNIT_KEY));
  if (!unit || previous !== unit) {
    writeStorage('sessionStorage', TOKEN_KEY, null);
    writeStorage('sessionStorage', LEGACY_SESSION_KEY, null);
  }
  writeStorage('sessionStorage', UNIT_KEY, unit);
}

export function rememberVerifiedGuest(token: string, unit: string, newLogin: boolean) {
  const normalized = normalizeApartmentUnit(unit);
  if (!normalized || !/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid stay credential.');
  writeStorage('sessionStorage', TOKEN_KEY, token);
  writeStorage('sessionStorage', UNIT_KEY, normalized);
  writeStorage('sessionStorage', LEGACY_SESSION_KEY, null);
  if (getActiveGuestToken() !== token) throw new Error('This browser cannot save your sign-in. Enable browser storage and try again.');
  // Reopening an older tab must not overwrite a more recently signed-in stay.
  if (newLogin || !getRememberedGuest() || getRememberedGuest()?.token === token) {
    writeStorage('localStorage', REMEMBERED_GUEST_KEY, JSON.stringify({token, unit: normalized}));
  }
}

// Only remove the rejected credential, not a different room's remembered stay.
export function discardGuestToken(token: string | null) {
  if (token && getActiveGuestToken() === token) {
    writeStorage('sessionStorage', TOKEN_KEY, null);
    writeStorage('sessionStorage', LEGACY_SESSION_KEY, null);
  }
  if (token && getRememberedGuest()?.token === token) {
    writeStorage('localStorage', REMEMBERED_GUEST_KEY, null);
  }
}

export function forgetGuestDevice(unit: string | null = getSelectedGuestUnit()) {
  const token = getActiveGuestToken();
  const remembered = getRememberedGuest();
  if (remembered && (!unit || remembered.unit === unit || remembered.token === token)) {
    writeStorage('localStorage', REMEMBERED_GUEST_KEY, null);
  }
  writeStorage('sessionStorage', TOKEN_KEY, null);
  writeStorage('sessionStorage', LEGACY_SESSION_KEY, null);
  // Keep the public apartment locator so a new device session can be opened.
  writeStorage('sessionStorage', UNIT_KEY, unit);
}

/** Stop background guest reads while a credential is being revalidated. */
export function suspendActiveGuestToken(token:string|null) {
  if(token&&getActiveGuestToken()===token){
    writeStorage('sessionStorage', TOKEN_KEY, null);
    writeStorage('sessionStorage', LEGACY_SESSION_KEY, null);
  }
}
