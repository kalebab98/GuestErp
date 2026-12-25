import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React, { useState } from 'react';
import { FAQItem } from '@/types/guestcare';
import { ChevronDown } from 'lucide-react';

interface GuestFAQSectionProps {
  faqs: FAQItem[];
  compactDesktop?: boolean;
}

export const GuestFAQSection: React.FC<GuestFAQSectionProps> = ({ faqs, compactDesktop = false }) => {
  const {t} = useGuestLanguage();
  const [openId, setOpenId] = useState<string | null>(null);

  if (faqs.length === 0) return null;

  return (
    <section className="space-y-3.5 text-left">
      <div className="flex items-end justify-between px-0.5">
        <div>
          <h2 className="text-[16px] sm:text-[18px] font-semibold text-slate-900 tracking-[-0.025em]">
            {t("Frequently Asked Questions")}
          </h2>
          <p className="text-[11.5px] sm:text-xs text-slate-500 mt-0.5">
            {t("Quick answers about your apartment and stay")}
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-400">
          {faqs.length} {t("topics")}
        </span>
      </div>

      <div className={`grid grid-cols-1 md:grid-cols-2 ${compactDesktop ? 'lg:grid-cols-1' : ''} gap-2.5 sm:gap-3 items-start`}>
        {faqs.map(faq => {
          const isOpen = openId === faq.id;
          return (
            <div
              key={faq.id}
              className={`rounded-2xl bg-white border transition-all duration-200 overflow-hidden ${
                isOpen
                  ? 'border-[#0F4C40]/30 shadow-[0_10px_28px_-16px_rgba(15,76,64,0.18)]'
                  : 'border-slate-200/75 hover:border-slate-300/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? null : faq.id)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[12.5px] sm:text-[13.5px] font-semibold tracking-[-0.01em] text-slate-900 leading-snug">
                    {t(faq.question)}
                  </span>
                </div>
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isOpen ? 'bg-[#ECF5F2] text-[#0F4C40] rotate-180' : 'bg-slate-100/80 text-slate-400'
                  }`}
                >
                  <ChevronDown className="h-3.5 w-3.5 stroke-[2]" />
                </span>
              </button>

              {/* Smooth iOS-Style Grid-Row Height Glide */}
              <div
                className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="px-4 pb-4 pt-2.5 text-xs sm:text-[13px] text-slate-600 leading-relaxed border-t border-slate-100 bg-[#FAFBFD]">
                    {t(faq.answer)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
