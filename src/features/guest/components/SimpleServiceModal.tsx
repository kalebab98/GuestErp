import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React, { useState, useEffect, useMemo } from 'react';
import { Category, Priority, RequestedItemPayload, LocalServiceProvider } from '@/types/guestcare';
import { portalConfigService } from '@/features/config/portalConfigService';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ServiceFeeNotice } from "./StayGuideCard";
import { PhotoUploader, UploadedFile } from './PhotoUploader';
import { Plus, Minus, Check, AlertCircle, Phone, MessageCircle, Store, X, ShoppingBag } from 'lucide-react';

interface SimpleServiceModalProps {
  isOpen: boolean;
  stayGuide?: unknown;
  onClose: () => void;
  category: Category | null;
  initialPreset?: string;
  apartmentRef?: string;
  onSubmit: (data: {
    categoryId: string;
    title: string;
    description: string;
    priority?: Priority;
    requestedItems?: RequestedItemPayload[];
    attachments: UploadedFile[];
  }) => Promise<void>;
}

export const SimpleServiceModal: React.FC<SimpleServiceModalProps> = ({
  isOpen,
  stayGuide,
  onClose,
  category,
  initialPreset,
  apartmentRef = 'My Apartment',
  onSubmit,
}) => {
  const {t} = useGuestLanguage();
  const [generalIssue, setGeneralIssue] = useState<string>('');
  const [isPresetText,setIsPresetText]=useState(false);
  const [itemQuantities, setItemQuantities] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [attachments, setAttachments] = useState<UploadedFile[]>([]);
  const [photoProcessing,setPhotoProcessing] = useState(false);
  const [providers, setProviders] = useState<LocalServiceProvider[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (category && isOpen) {
      setGeneralIssue(initialPreset || '');
      setIsPresetText(Boolean(initialPreset));
      setItemQuantities({});
      setNote('');
      setIsUrgent(false);
      setAttachments([]);
      setError(null);
      if (category.code === 'shop_delivery') {
        setProviders(portalConfigService.getProviders(true));
      } else {
        setProviders([]);
      }
    }
  }, [category, isOpen, initialPreset]);

  const deliverableItems = category?.presetItems || [];
  const quickChips = category?.commonIssues || [];

  const selectedItems = useMemo(() => {
    return deliverableItems
      .filter(item => (itemQuantities[item.id] || 0) > 0)
      .map(item => ({
        id: item.id,
        name: item.name,
        quantity: itemQuantities[item.id],
        unit: item.unit,
      }));
  }, [deliverableItems, itemQuantities]);

  const totalSelectedCount = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.quantity, 0),
    [selectedItems]
  );

  if (!category) return null;

  const updateQty = (id: string, delta: number, max = 10) => {
    setItemQuantities(prev => {
      const next = Math.max(0, Math.min(max, (prev[id] || 0) + delta));
      return { ...prev, [id]: next };
    });
  };

  const removeItem = (id: string) => {
    setItemQuantities(prev => ({ ...prev, [id]: 0 }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(photoProcessing||loading)return;

    const requestedItems: RequestedItemPayload[] = selectedItems.map(i => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
    }));

    let title = generalIssue.trim();
    if (!title && requestedItems.length > 0) {
      title = requestedItems.map(i => `${i.quantity}x ${i.name}`).join(', ');
    }

    if (!title) {
      setError('Please enter your general issue/request or select items to deliver.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const itemsText =
        requestedItems.length > 0
          ? `Items: ${requestedItems.map(i => `${i.quantity}x ${i.name}`).join(', ')}`
          : '';
      const combinedDesc = [title, itemsText, note.trim() ? `Note: ${note.trim()}` : '']
        .filter(Boolean)
        .join('\n');

      await onSubmit({
        categoryId: category.id,
        title,
        description: combinedDesc,
        priority: isUrgent ? 'urgent' : category.defaultPriority,
        requestedItems: requestedItems.length > 0 ? requestedItems : undefined,
        attachments,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Could not send request. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={()=>{if(!photoProcessing&&!loading)onClose();}}
      title={t(category.shortName || category.name)}
      description={t("Estimated response: ~{minutes} min", {minutes:category.slaMinutes})}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-start">
        <ServiceFeeNotice value={stayGuide} category={category.code} />
        {/* 1. Quick Tap Common Options */}
        {quickChips.length > 0 && (
          <div className="space-y-2">
            <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
              {t("Quick select")}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {quickChips.map((chip, idx) => {
                const active = isPresetText && generalIssue === chip;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {setGeneralIssue(active ? '' : chip);setIsPresetText(!active);}}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all active:scale-95 ${
                      active
                        ? 'bg-[#0F4C40] text-white shadow-[0_2px_8px_-2px_rgba(15,76,64,0.4)]'
                        : 'bg-[#F6F8FA] text-slate-700 ring-1 ring-slate-900/[0.06] hover:bg-white hover:ring-[#0F4C40]/30'
                    }`}
                  >
                    {active && <Check className="h-3 w-3 stroke-[2.5]" />}
                    <span>{t(chip)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Deliverable Items (Editable from Staff Dashboard) */}
        {deliverableItems.length > 0 && (
          <div className="space-y-2.5">
            <label className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
              {t("Or add items to deliver")}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {deliverableItems.map(item => {
                const qty = itemQuantities[item.id] || 0;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between rounded-xl px-3 py-2 transition-all ${
                      qty > 0
                        ? 'bg-[#F2F7F5] ring-1 ring-[#0F4C40]/30'
                        : 'bg-[#F6F8FA] ring-1 ring-slate-900/[0.05]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <span className="block text-xs font-semibold text-slate-800 truncate">
                        {t(item.name)}
                      </span>
                      {item.priceLabel && (
                        <span className="block text-[10px] text-slate-400">{item.priceLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`− ${t(item.name)}`} onClick={() => updateQty(item.id, -1, item.maxQty)}
                        disabled={qty === 0}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-white ring-1 ring-slate-900/[0.08] text-slate-600 disabled:opacity-30 active:scale-90 transition-all"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-4 text-center text-xs font-mono tabular-nums font-bold text-slate-900">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`+ ${t(item.name)}`} onClick={() => updateQty(item.id, 1, item.maxQty)}
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0F4C40] hover:bg-[#0B3B31] text-white active:scale-90 transition-all"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live Selected Items Summary Box shown right below */}
            {selectedItems.length > 0 && (
              <div className="rounded-xl bg-[#F2F7F5] ring-1 ring-[#0F4C40]/20 p-3 space-y-2 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C40] tabular-nums">
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>{t("Selected to Deliver")} ({totalSelectedCount})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setItemQuantities({})}
                    className="text-[11px] font-medium text-slate-500 hover:text-rose-600 transition-colors"
                  >
                    {t("Clear all")}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {selectedItems.map(item => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-[#0F4C40]/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                    >
                      <span className="text-[#0F4C40] font-mono tabular-nums font-bold">
                        {item.quantity}x
                      </span>
                      <span>{t(item.name)}</span>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="ml-0.5 text-slate-400 hover:text-rose-600"
                        aria-label={`Remove ${t(item.name)}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. General Issue / Request Box (BEFORE Additional Note) */}
        <div className="space-y-1.5">
          <label htmlFor="guest-service-issue" className="text-sm font-semibold text-slate-700">
            {t("General issue / What do you need?")}
          </label>
          <input
            id="guest-service-issue"
            type="text"
            value={isPresetText?t(generalIssue):generalIssue}
            onChange={e => {setIsPresetText(false);setGeneralIssue(e.target.value);}}
            placeholder={
              category.code === 'shop_delivery'
                ? t("e.g. 2 hot coffees, mobile recharge card, bottle of water...")
                : category.code === 'laundry'
                ? t("e.g. Wash & fold pickup for 1 laundry bag...")
                : t("Describe your main issue or request...")
            }
            className="w-full rounded-xl ring-1 ring-slate-900/[0.1] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-[#0F4C40]/40 focus:outline-none transition-all"
          />
        </div>

        {/* 4. Additional Note (Optional) */}
        <div className="space-y-1.5">
          <label htmlFor="guest-service-note" className="text-sm font-medium text-slate-600">
            {t("Additional note (optional)")}
          </label>
          <textarea
            id="guest-service-note"
            rows={2}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={t("Preferred time, brand preference, or extra details...")}
            className="w-full rounded-xl ring-1 ring-slate-900/[0.07] bg-[#F6F8FA] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-[#0F4C40]/40 focus:outline-none transition-all"
          />
        </div>

        {/* 5. Direct Local Service Providers (for Shop & Delivery) */}
        {category.code === 'shop_delivery' && providers.length > 0 && (
          <div className="space-y-2 pt-2.5 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
              <Store className="h-3.5 w-3.5 text-[#0F4C40]" />
              <span>{t("Or call local service directly")}</span>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
              {providers.map(p => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#F6F8FA] ring-1 ring-slate-900/[0.05] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{p.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{p.category} • {p.hours}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={`tel:${p.phone.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-white ring-1 ring-slate-900/[0.08] h-7 px-2 text-[11px] font-mono tabular-nums font-semibold text-[#0F4C40] hover:ring-[#0F4C40]/40"
                      title={`Call ${p.name}`}
                    >
                      <Phone className="h-3 w-3" />
                      <span>{p.phone}</span>
                    </a>
                    {p.whatsapp && (
                      <a
                        href={`https://wa.me/${p.whatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                          `Hello ${p.name}, I am staying at ${apartmentRef} and would like to order: `
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#25D366]/10 text-[#15803D] ring-1 ring-[#25D366]/25 hover:bg-[#25D366] hover:text-white transition-colors"
                        title={`WhatsApp ${p.name}`}
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Compact Photo Attachment */}
        <PhotoUploader files={attachments} onFilesChange={setAttachments} maxFiles={2} disabled={loading} onProcessingChange={setPhotoProcessing} />

        {/* Urgent Toggle (Maintenance only) */}
        {category.code === 'maintenance' && (
          <label className="guest-touch-target flex items-center gap-2.5 cursor-pointer text-sm text-slate-600">
            <input
              type="checkbox"
              checked={isUrgent}
              onChange={e => setIsUrgent(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            <span>{t("Mark as urgent (active water leak, power outage, lockout)")}</span>
          </label>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{t(error)}</span>
          </div>
        )}

        {/* Submit Footer */}
        <div className="guest-request-actions flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="ghost" onClick={onClose} disabled={loading||photoProcessing} className="rounded-full text-xs">
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            loading={loading}
            disabled={photoProcessing}
            className="bg-[#0F4C40] hover:bg-[#0B3B31] text-white rounded-full px-5 text-xs font-semibold shadow-[0_2px_10px_-2px_rgba(15,76,64,0.4)]"
          >
            {t("Send Request")}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
