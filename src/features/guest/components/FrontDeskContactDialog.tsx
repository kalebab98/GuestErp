import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import { useEffect, useId, useRef, useState } from 'react';
import { PhoneCall, MessageCircle, ChevronRight, X } from 'lucide-react';
import { portalConfigService } from '@/features/config/portalConfigService';

interface FrontDeskContactDialogProps {
  isOpen: boolean;
  onClose: () => void;
  apartmentUnit?: string;
}

export function FrontDeskContactDialog({ isOpen, onClose, apartmentUnit }: FrontDeskContactDialogProps) {
  const {t} = useGuestLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [contact, setContact] = useState(() => portalConfigService.getContact());

  useEffect(() => {
    if (!isOpen) return;
    const readContact = () => setContact(portalConfigService.getContact());
    const unsubscribe = portalConfigService.subscribe(readContact);
    readContact();
    // Fetch staff-managed details again when the guest opens the contact menu.
    void portalConfigService.syncFromSupabase().catch(() => {
      // The existing configuration error banner reports failed synchronization.
    });
    return unsubscribe;
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    else if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const phone = (contact.frontDeskPhone || '').trim();
  const whatsapp = (contact.frontDeskWhatsapp || '').trim();
  const phoneNumber = phone.replace(/[\s().-]/g, '');
  const whatsappNumber = whatsapp.replace(/[\s().+-]/g, '');
  const callUrl = /^\+?[0-9]{1,15}$/.test(phoneNumber) ? `tel:${phoneNumber}` : '';
  // wa.me expects an international number without a leading plus or punctuation.
  const whatsappUrl = /^[1-9][0-9]{6,14}$/.test(whatsappNumber)
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(apartmentUnit
        ? `Hello Front Desk, I am staying in Apt ${apartmentUnit}. I would like some assistance.`
        : 'Hello Front Desk, I would like some assistance.')}`
    : '';

  const options = [
    { label: 'Phone call', number: phone, href: callUrl, icon: PhoneCall, color: 'bg-[#E9F3EE] text-[#0F4C40]', external: false },
    { label: 'WhatsApp', number: whatsapp, href: whatsappUrl, icon: MessageCircle, color: 'bg-[#E7F8EE] text-[#15803D]', external: true },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="guest-contact-sheet fixed inset-auto bottom-0 left-0 right-0 m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-[1.75rem] bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/55 backdrop:backdrop-blur-sm sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="guest-sheet-padding p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-lg font-bold tracking-tight">{t("Contact Front Desk")}</h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-500">{t("Choose how you would like to get in touch.")}</p>
          </div>
          <button type="button" autoFocus aria-label={t("Close contact options")} onClick={onClose} className="guest-touch-target flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C40]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3">
          {options.map(({ label, number, href, icon: Icon, color, external }) => {
            const content = <>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${color}`}><Icon className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block text-sm font-semibold">{t(label)}</span>
                <span className="mt-0.5 block break-words text-xs text-slate-500">{href ? number : t("Not configured")}</span>
              </span>
              {href && <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
            </>;
            const classes = 'flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-slate-200 p-3';
            return href
              ? <a key={label} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={onClose} className={`${classes} transition-colors hover:border-[#0F4C40]/45 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0F4C40]`}>{content}</a>
              : <div key={label} aria-disabled="true" className={`${classes} bg-slate-50 opacity-65`}>{content}</div>;
          })}
        </div>
        {!callUrl && !whatsappUrl && <p className="mt-4 text-xs text-slate-500">{t("Contact details are not available. You can still use Messages to reach the front desk.")}</p>}
      </div>
    </dialog>
  );
}
