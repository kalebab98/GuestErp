import {ArrowRight, Building2, Check, Globe2, QrCode, ShieldCheck} from 'lucide-react';
import {Button} from '@/components/ui/Button';
import {useGuestLanguage,GUEST_LANGUAGES} from '../i18n/GuestLanguage';

interface WelcomeProps {
  unit:string|null;
  error:string|null;
  busy:boolean;
  retryable:boolean;
  onContinue:()=>void;
  onRetry:()=>void;
  onForget:()=>void;
  onHome:()=>void;
}

/** A permanent apartment QR always opens this welcome gate on a new device. */
export function GuestWelcome({unit,error,busy,retryable,onContinue,onRetry,onForget,onHome}:WelcomeProps) {
  const {language,setLanguage,t}=useGuestLanguage();
  return <main className="porcelain-canvas min-h-[100dvh] px-4 py-8 sm:py-12 flex flex-col items-center justify-center">
    <section className="bg-white w-full max-w-[540px] rounded-[2rem] border border-emerald-100 shadow-xl shadow-[#0F4C40]/10 overflow-hidden">
      <header className="bg-[#0F4C40] px-6 py-8 sm:px-9 sm:py-10 text-white text-center">
        <div className="flex items-center justify-center gap-2 font-semibold tracking-wide text-sm text-emerald-100"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15"><Building2 className="h-4 w-4"/></span>GuestCare</div>
        <div className="mx-auto mt-6 mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/25"><QrCode className="h-8 w-8"/></div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">{unit?t('Welcome to Apartment {unit}',{unit}):t('GuestCare access')}</h1>
        <p className="mt-3 max-w-sm mx-auto text-sm leading-relaxed text-emerald-100">{unit?t('Make yourself at home'):t('Scan the permanent QR label inside your apartment.')}</p>
      </header>
      <div className="p-5 sm:p-8 space-y-5">
        <fieldset className="min-w-0" disabled={busy}>
          <legend className="flex items-center gap-2 font-bold text-base text-slate-900 mb-3"><Globe2 className="h-5 w-5 text-[#0F4C40]"/>{t('Choose your language')}</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {GUEST_LANGUAGES.map(item=><button key={item.code} type="button" lang={item.code} aria-pressed={item.code===language} onClick={()=>setLanguage(item.code)} className={`flex min-h-12 text-start items-center justify-between gap-1.5 px-3 py-2 rounded-xl border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${item.code===language?'border-emerald-700 bg-[#ECF5F2] text-[#0F4C40]':'border-slate-200 text-slate-700 hover:bg-slate-50'}`}><span className="break-words min-w-0">{item.label}</span>{item.code===language&&<Check className="h-4 w-4 shrink-0" aria-hidden/>}</button>)}
          </div>
        </fieldset>
        {error&&<p role="alert" className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">{t(error)}</p>}
        {unit&&<div className="space-y-3">
          <Button type="button" size="lg" className="w-full h-14 text-base bg-[#0F4C40]" loading={busy} onClick={retryable?onRetry:onContinue}>{t(retryable?'Retry connection':'Continue')} <ArrowRight aria-hidden className="h-5 w-5 rtl:rotate-180"/></Button>
          {retryable&&<button type="button" onClick={onForget} disabled={busy} className="text-sm text-[#0F4C40] underline block mx-auto">{t('Start a new session')}</button>}
          <div className="flex items-start gap-2 text-xs text-slate-500 leading-relaxed"><ShieldCheck aria-hidden className="h-4 w-4 shrink-0 text-[#0F4C40]"/><span>{t('Your new requests and messages are visible only on this browser and to authorized staff.')}</span></div>
        </div>}
        <div className="text-center space-y-2"><p className="text-xs text-slate-500">{t('Need help? Contact reception.')}</p><button type="button" onClick={onHome} disabled={busy} className="text-sm font-semibold text-[#0F4C40] hover:underline">{t('Return to Home')}</button></div>
      </div>
    </section>
  </main>;
}
