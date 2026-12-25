import React, { useSyncExternalStore } from 'react';
import { isDemoMode, isSupabaseConfigured } from '@/lib/supabase';
import { backendStatus } from '@/lib/backendStatus';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { GuestLanguageProvider } from '@/features/guest/i18n/GuestLanguage';
import { HomePage } from './pages/HomePage';
import { GuestPortalPage } from './features/guest/pages/GuestPortalPage';
import { GuestMessagesPage } from './features/guest/pages/GuestMessagesPage';
import { StaffMessagesPage } from './features/staff/pages/StaffMessagesPage';
import { MyRequestsPage } from './features/guest/pages/MyRequestsPage';
import { RequireStaff } from './components/layout/RequireStaff';
import { StaffLayout } from './components/layout/StaffLayout';
import { OverviewPage } from './features/staff/pages/OverviewPage';
import { AllRequestsPage } from './features/staff/pages/AllRequestsPage';
import { MaintenancePage } from './features/staff/pages/MaintenancePage';
import { HousekeepingPage } from './features/staff/pages/HousekeepingPage';
import { GuestHealthPage } from './features/staff/pages/GuestHealthPage';
import { FeedbackPage } from './features/staff/pages/FeedbackPage';
import { ReportsPage } from './features/staff/pages/ReportsPage';
import { SettingsPage } from './features/staff/pages/SettingsPage';
import { PortalConfigPage } from './features/staff/pages/PortalConfigPage';
import { ApartmentQRCodesPage } from './features/staff/pages/ApartmentQRCodesPage';

export function App() {
  const error = useSyncExternalStore(backendStatus.subscribe, backendStatus.getError);
  if (!isDemoMode && !isSupabaseConfigured) {
    return <main className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
      <div role="alert" className="max-w-md rounded-xl border bg-white p-6">
        <h1 className="text-xl font-bold">GuestCare is unavailable</h1>
        <p className="mt-2 text-slate-600">The database connection is not configured. Contact your administrator.</p>
      </div>
    </main>;
  }
  return (
    <BrowserRouter>
      <GuestLanguageProvider>
      {error && <div role="alert" className="bg-red-50 border-b border-red-200 text-red-900 p-3 text-sm text-center">{error}</div>}
      {isDemoMode && <div className="bg-amber-100 text-amber-900 p-2 text-xs text-center">Demo mode — data is not saved to the live database.</div>}
      <Routes>
        {/* Landing / Gateway */}
        <Route path="/" element={<HomePage />} />

        {/* Guest Mobile Portal Routes */}
        <Route path="/portal" element={<GuestPortalPage />} />
        <Route path="/portal/requests" element={<MyRequestsPage />} />
        <Route path="/portal/messages" element={<GuestMessagesPage />} />

        {/* Staff Management Dashboard Routes */}
        <Route path="/staff" element={<RequireStaff><StaffLayout /></RequireStaff>}>
          <Route index element={<OverviewPage />} />
          <Route path="requests" element={<AllRequestsPage />} />
          <Route path="messages" element={<StaffMessagesPage />} />
          <Route path="maintenance" element={<MaintenancePage />} />
          <Route path="housekeeping" element={<HousekeepingPage />} />
          <Route path="health" element={<GuestHealthPage />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="qr-codes" element={<ApartmentQRCodesPage />} />
          <Route path="portal-config" element={<PortalConfigPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </GuestLanguageProvider>
    </BrowserRouter>
  );
}

export default App;

