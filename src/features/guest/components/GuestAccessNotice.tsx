import { QrCode } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LanguagePicker, useGuestLanguage } from '../i18n/GuestLanguage';

/** Only shown when automatic entry cannot open a verified stay. */
export function GuestAccessNotice({error,onRetry,onHome}:{
  error:string|null;
  onRetry?:()=>void;
  onHome:()=>void;
}) {
  const {t}=useGuestLanguage();
  return <main className="guest-access-screen porcelain-canvas min-h-[100dvh] flex items-center justify-center p-5">
    <section className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-lg p-6 sm:p-8 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <span className="rounded-xl p-3 bg-[#ECF5F2] text-[#0F4C40]"><QrCode aria-hidden className="h-6 w-6"/></span>
        <LanguagePicker/>
      </div>
      <h1 className="text-xl font-bold text-slate-900">{t('Guest access')}</h1>
      <p role={error?'alert':undefined} className="text-sm leading-relaxed text-slate-600">{t(error||'Scan the permanent QR label inside your apartment.')}</p>
      {error&&<p className="text-xs text-slate-500">{t('Need help? Contact reception.')}</p>}
      {onRetry&&<Button type="button" className="w-full" onClick={onRetry}>{t('Retry connection')}</Button>}
      <button type="button" onClick={onHome} className="block text-sm font-semibold text-[#0F4C40] hover:underline">{t('Return to Home')}</button>
    </section>
  </main>;
}
