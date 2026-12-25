import { isDemoMode, supabase } from './supabase';
import { forgetGuestDevice } from './guestAccessStorage';

const DEMO_KEY = 'guestcare_demo_staff_session';

// Membership is assigned only through the Auth admin API/dashboard; never use user_metadata.
export async function isAuthorizedStaff(): Promise<boolean> {
  if (isDemoMode) return sessionStorage.getItem(DEMO_KEY) === 'true';
  const { data, error } = await supabase.auth.getUser();
  return !error && data.user?.app_metadata?.guestcare_staff === true;
}

export async function signInStaff(email: string, password: string): Promise<void> {
  if (isDemoMode) {
    if (email !== 'demo@example.test' || password !== 'demo') throw new Error('Invalid demo credentials.');
    sessionStorage.setItem(DEMO_KEY, 'true');
    return;
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Sign-in failed. Check your staff email and password.');
  if (data.user?.app_metadata?.guestcare_staff !== true) {
    await supabase.auth.signOut();
    throw new Error('This account is not authorized for GuestCare staff access.');
  }
}

export async function signOutStaff(): Promise<void> {
  if (isDemoMode) { sessionStorage.removeItem(DEMO_KEY); return; }
  const { error } = await supabase.auth.signOut();
  if (!error) {
    if (sessionStorage.getItem('guestcare_token')) forgetGuestDevice();
    localStorage.removeItem('guestcare_unit_qr_tokens_v1');
  }
  if (error) throw new Error('Sign-out failed. Please try again.');
}
