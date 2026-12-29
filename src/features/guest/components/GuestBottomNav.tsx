import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React from 'react';
import { Home, ClipboardList, PhoneCall, MessageCircle } from 'lucide-react';

interface GuestBottomNavProps {
  activeTab: 'home' | 'requests' | 'messages';
  activeRequestCount?: number;
  onNavigateHome: () => void;
  onNavigateRequests: () => void;
  onNavigateMessages: () => void;
  onOpenContact: () => void;
}

export const GuestBottomNav: React.FC<GuestBottomNavProps> = ({
  activeTab,
  activeRequestCount = 0,
  onNavigateHome,
  onNavigateRequests,
  onNavigateMessages,
  onOpenContact,
}) => {
  const {t} = useGuestLanguage();
  const items = [
    {id:'home', label:'Home', Icon:Home, action:onNavigateHome},
    {id:'requests', label:'Requests', Icon:ClipboardList, action:onNavigateRequests},
    {id:'messages', label:'Messages', Icon:MessageCircle, action:onNavigateMessages},
    {id:'contact', label:'Front Desk', Icon:PhoneCall, action:onOpenContact},
  ] as const;
  return (
    <div className="guest-mobile-dock lg:hidden fixed z-40 pointer-events-none">
      <nav
        aria-label={t('Guest Navigation')}
        className="pointer-events-auto mx-auto max-w-md rounded-[1.4rem] border border-slate-200/90 bg-white shadow-[0_8px_28px_-6px_rgba(15,23,42,0.20)] p-1.5"
      >
        <div className="grid grid-cols-4 gap-1">
          {items.map(({id,label,Icon,action}) => {
            const active = activeTab === id;
            return <button
              key={id}
              type="button"
              onClick={action}
              aria-current={active ? 'page' : undefined}
              aria-haspopup={id === 'contact' ? 'dialog' : undefined}
              className={`relative flex min-w-0 min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] leading-tight font-semibold transition-colors active:scale-95 ${active ? 'bg-[#0F4C40] text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F4C40]'}`}
            >
              <Icon aria-hidden="true" className="h-5 w-5 shrink-0 stroke-[1.8]"/>
              <span className="max-w-full text-center break-words">{t(label)}</span>
              {id === 'requests' && activeRequestCount > 0 && !active && (
                <span className="absolute top-1 end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white ring-2 ring-white tabular-nums">
                  {activeRequestCount > 99 ? '99+' : activeRequestCount}
                </span>
              )}
            </button>;
          })}
        </div>
      </nav>
    </div>
  );
};
