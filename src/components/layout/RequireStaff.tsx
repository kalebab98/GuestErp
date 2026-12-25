import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { isDemoMode, supabase } from '@/lib/supabase';
import { isAuthorizedStaff } from '@/lib/staffAuth';

export function RequireStaff({ children }: { children: React.ReactNode }) {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    const validate = async () => {
      const result = await isAuthorizedStaff().catch(() => false);
      if (active) setAllowed(result);
    };
    void validate();
    const subscription = isDemoMode ? undefined : supabase.auth.onAuthStateChange(() => {
      // Avoid awaiting Auth operations inside the auth callback.
      setTimeout(() => { if (active) void validate(); }, 0);
    }).data.subscription;
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);
  if (allowed === null) return <main role="status" className="p-6 text-center text-slate-600">Checking staff access…</main>;
  if (!allowed) return <Navigate to="/" replace />;
  return <>{children}</>;
}
