import { isDemoMode } from '@/lib/supabase';
import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { tokenService } from '@/lib/tokenService';
import { stayMessagingService, StayMessage } from '@/features/messaging/stayMessagingService';
import { exchangeStayAccessCode, normalizeApartmentUnit } from '@/lib/apartmentAccess';
import { requestService } from '@/features/requests/requestService';
import {
  portalConfigService,
  WifiConfig,
  ContactAndBuildingConfig,
  PortalBrandingConfig,
  PopularServiceConfig,
} from '@/features/config/portalConfigService';
import { PortalSession, Category, GuestRequest, FAQItem, LocalServiceProvider } from '@/types/guestcare';
import { ServiceGrid } from '../components/ServiceGrid';
import { PopularServicesRow, PopularServiceItem } from '../components/PopularServicesRow';
import { LocalProvidersSection } from '../components/LocalProvidersSection';
import { GuestFAQSection } from '../components/GuestFAQSection';
import { SimpleServiceModal } from '../components/SimpleServiceModal';
import { ConfirmResolutionModal } from '../components/ConfirmResolutionModal';
import { PrivateFeedbackModal } from '../components/PrivateFeedbackModal';
import { GuestBottomNav } from '../components/GuestBottomNav';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { generateQRCodeDataUrl } from '@/lib/crypto';
import {
  MapPin,
  Search,
  Wifi,
  Phone,
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Check,
  ClipboardList,
  MessageSquareHeart,
  ArrowRight,
  X,
  QrCode,
  MessageCircle,
  Cross,
  Store,
  Calendar,
} from 'lucide-react';

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const GuestPortalPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tokenParam = searchParams.get('token');
  const unitParam = searchParams.get('unit');
  const accessUnit = normalizeApartmentUnit(unitParam || sessionStorage.getItem('guestcare_apartment_unit'));

  const [session, setSession] = useState<PortalSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [stayAccessCode, setStayAccessCode] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [myRequests, setMyRequests] = useState<GuestRequest[]>([]);
  const [latestDeskMessage,setLatestDeskMessage] = useState<StayMessage|null>(null);
  const [faqs, setFaqs] = useState<FAQItem[]>([]);
  const [providers, setProviders] = useState<LocalServiceProvider[]>([]);
  const [popularServices, setPopularServices] = useState<PopularServiceConfig[]>(
    portalConfigService.getPopularServices(true)
  );
  const [wifi, setWifi] = useState<WifiConfig>(portalConfigService.getWifi());
  const [contact, setContact] = useState<ContactAndBuildingConfig>(portalConfigService.getContact());
  const [branding, setBranding] = useState<PortalBrandingConfig>(portalConfigService.getBranding());

  const [searchQuery, setSearchQuery] = useState('');
  const [showAllCategories, setShowAllCategories] = useState(true);

  // Modals & Interactive App State
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [initialPreset, setInitialPreset] = useState<string | undefined>(undefined);
  const [confirmModalRequest, setConfirmModalRequest] = useState<GuestRequest | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [wifiQrOpen, setWifiQrOpen] = useState(false);
  const [wifiQrDataUrl, setWifiQrDataUrl] = useState<string | null>(null);
  const [wifiCopied, setWifiCopied] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const showToast = (message: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ message, actionLabel, onAction });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Generate standard WPA Wi-Fi QR code whenever Wi-Fi QR modal opens
  useEffect(() => {
    if (!wifiQrOpen) return;
    const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
    const payload = `WIFI:T:WPA;S:${esc(wifi.networkName)};P:${esc(wifi.password)};;`;
    generateQRCodeDataUrl(payload)
      .then(setWifiQrDataUrl)
      .catch(() => setWifiQrDataUrl(null));
  }, [wifiQrOpen, wifi.networkName, wifi.password]);

  // The permanent room URL is a locator, never a guest credential.
  async function validateStay(token: string, expectedUnit: string | null): Promise<PortalSession> {
    const result = await tokenService.validateToken(token);
    if (!result.valid || !result.session) throw new Error(result.error || 'Invalid or expired access code.');
    const actualUnit = normalizeApartmentUnit(result.session.apartmentRef.split(' - ')[0]);
    if (!actualUnit || (expectedUnit && actualUnit !== expectedUnit)) {
      throw new Error('This access pass belongs to a different apartment.');
    }
    return result.session;
  }

  async function rememberStay(token: string, verified: PortalSession, stripToken: boolean) {
    const unit = verified.apartmentRef.split(' - ')[0];
    sessionStorage.setItem('guestcare_token', token);
    sessionStorage.setItem('guestcare_apartment_unit', unit);
    if (isDemoMode) sessionStorage.setItem('guestcare_active_session', JSON.stringify(verified));
    else sessionStorage.removeItem('guestcare_active_session');
    if (stripToken) window.history.replaceState(window.history.state, '', `/portal?unit=${encodeURIComponent(unit)}`);
    if (!isDemoMode) await Promise.all([requestService.syncFromSupabase(), portalConfigService.syncFromSupabase()]);
  }

  function clearGuestCredential() {
    sessionStorage.removeItem('guestcare_token');
    sessionStorage.removeItem('guestcare_active_session');
  }

  useEffect(() => {
    let active = true;
    async function initSession() {
      setLoading(true);
      setSession(null);
      setAuthError(null);
      const requestedUnit = normalizeApartmentUnit(unitParam);
      if (unitParam && !requestedUnit) {
        clearGuestCredential();
        setAuthError('Invalid apartment QR. Please scan the label in your apartment.');
        setLoading(false);
        return;
      }
      const token = tokenParam || sessionStorage.getItem('guestcare_token');
      if (!token) { setLoading(false); return; }
      try {
        const verified = await validateStay(token, requestedUnit);
        if (!active) return;
        await rememberStay(token, verified, Boolean(tokenParam));
        if (active) setSession(verified);
      } catch (error) {
        if (!active) return;
        clearGuestCredential();
        if (tokenParam) setAuthError(error instanceof Error ? error.message : 'Access pass could not be verified.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void initSession();
    return () => { active = false; };
  }, [tokenParam, unitParam]);

  async function unlockStay(event: React.FormEvent) {
    event.preventDefault();
    if (!accessUnit || unlocking) return;
    setUnlocking(true);
    setAuthError(null);
    try {
      const token = await exchangeStayAccessCode(accessUnit, stayAccessCode);
      const verified = await validateStay(token, accessUnit);
      await rememberStay(token, verified, Boolean(tokenParam));
      setSession(verified);
      setStayAccessCode('');
    } catch (error) {
      clearGuestCredential();
      setAuthError(error instanceof Error ? error.message : 'Unable to verify the stay access code.');
    } finally { setUnlocking(false); }
  }

  useEffect(() => {
    if (isDemoMode || !session) return;
    let active = true;
    const timer = window.setInterval(async () => {
      const token = sessionStorage.getItem('guestcare_token');
      const result = token ? await tokenService.validateToken(token) : { valid: false };
      if (!active) return;
      if (!result.valid || !result.session) {
        clearGuestCredential();
        setSession(null);
        setAuthError('This access pass is no longer valid. Contact reception.');
      } else if (result.session.guestName !== session.guestName || result.session.apartmentRef !== session.apartmentRef ||
                 result.session.checkOutDate !== session.checkOutDate || result.session.checkInDate !== session.checkInDate) {
        setSession(result.session);
      }
    }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [session]);

  // Load live data & subscribe to requestService, staff portalConfigService, and apartment stays
  useEffect(() => {
    if (!session) return;

    const loadData = () => {
      setCategories(requestService.getCategories());
      setMyRequests(requestService.listRequests({ reservationRef: session.reservationRef }));
      setFaqs(portalConfigService.getFaqs(true));
      setProviders(portalConfigService.getProviders(true));
      setPopularServices(portalConfigService.getPopularServices(true));
      setWifi(portalConfigService.getWifi());
      setContact(portalConfigService.getContact());
      setBranding(portalConfigService.getBranding());
    };


    loadData();
    const unsubReq = requestService.subscribe(loadData);
    const unsubCfg = portalConfigService.subscribe(loadData);
    return () => {
      unsubReq();
      unsubCfg();
    };
  }, [session]);

  useEffect(() => {
    setLatestDeskMessage(null);
    if (!session) return;
    let active=true;
    async function loadLatest() {
      try {
        const messages=await stayMessagingService.guestMessages(session!);
        if(active)setLatestDeskMessage([...messages].reverse().find(m=>m.author_type==='staff')||null);
      } catch { if(active)setLatestDeskMessage(null); }
    }
    void loadLatest();
    const timer=window.setInterval(()=>{if(!document.hidden)void loadLatest();},12000);
    return()=>{active=false;window.clearInterval(timer);};
  },[session]);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return categories;
    const q = searchQuery.toLowerCase().trim();
    return categories.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        (c.shortName && c.shortName.toLowerCase().includes(q)) ||
        c.description.toLowerCase().includes(q) ||
        (c.tagline && c.tagline.toLowerCase().includes(q)) ||
        (c.commonIssues && c.commonIssues.some(issue => issue.toLowerCase().includes(q))) ||
        (c.presetItems && c.presetItems.some(item => item.name.toLowerCase().includes(q)))
    );
  }, [categories, searchQuery]);

  const filteredProviders = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    return providers.filter(
      p =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
    );
  }, [providers, searchQuery]);

  const filteredFaqs = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    return faqs.filter(
      f => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q)
    );
  }, [faqs, searchQuery]);

  const handleCreateRequest = async (data: {
    categoryId: string;
    title: string;
    description: string;
    priority?: any;
    requestedItems?: any[];
    attachments: any[];
  }) => {
    if (!session) return;
    const created = await requestService.createRequest({
      reservationRef: session.reservationRef,
      apartmentRef: session.apartmentRef,
      guestName: session.guestName,
      categoryId: data.categoryId,
      title: data.title,
      description: data.description,
      priority: data.priority,
      requestedItems: data.requestedItems,
      attachments: data.attachments,
    });
    showToast(`Request sent (${created.ticketNumber})`, 'Track', () => navigate('/portal/requests'));
  };

  const handleSelectPopular = (item: PopularServiceItem) => {
    const matchedCategory = categories.find(c => c.code === item.categoryCode) || categories[0];
    setSelectedCategory(matchedCategory);
    setInitialPreset(item.presetText);
  };

  const handleOrderViaDesk = (provider: LocalServiceProvider) => {
    const shopCategory = categories.find(c => c.code === 'shop_delivery') || categories[0];
    setSelectedCategory(shopCategory);
    setInitialPreset(`Order from ${provider.name} (${provider.category})`);
  };

  const handleConfirmResolution = async (satisfied: boolean, notesOrReason?: string) => {
    if (!confirmModalRequest || !session) return;
    await requestService.confirmResolution({
      requestId: confirmModalRequest.id,
      satisfied,
      guestName: session.guestName,
      notesOrReason,
    });
    showToast(
      satisfied ? 'Thank you! Ticket confirmed closed.' : 'Ticket reopened with priority escalation.'
    );
  };

  const handleFeedbackSubmit = async (feedback: {
    overallRating: number;
    cleanlinessRating?: number;
    staffRating?: number;
    comfortRating?: number;
    comments?: string;
    isAnonymous?: boolean;
  }) => {
    if (!session) return;
    await requestService.submitFeedback({
      reservationRef: session.reservationRef,
      apartmentRef: session.apartmentRef,
      guestName: session.guestName,
      ...feedback,
    });
    showToast('Feedback sent directly to management. Thank you!');
  };

  const handleCopyWifi = async () => {
    if (!wifi.password) return;
    try {
      await navigator.clipboard.writeText(wifi.password);
      setWifiCopied(true);
      showToast(`Wi-Fi password copied (${wifi.networkName})`);
      setTimeout(() => setWifiCopied(false), 2000);
    } catch {
      window.alert('Could not copy automatically. Select and copy the password shown on screen.');
    }
  };

  if (loading) {
    return (
      <div className="porcelain-canvas flex min-h-[100dvh] flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center space-y-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0F4C40] border-t-transparent" />
          <p className="text-xs font-medium tracking-[-0.01em] text-slate-500">
            Loading your stay portal...
          </p>
        </div>
      </div>
    );
  }

  if (authError || !session) {
    return (
      <div className="porcelain-canvas flex min-h-[100dvh] flex-col items-center justify-center p-5 text-center">
        <div className="bezel-shell max-w-md w-full rounded-[1.5rem] p-1.5">
          <div className="bezel-core rounded-[1.15rem] p-7 space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 ring-1 ring-teal-200 text-teal-800">
              <QrCode className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                {accessUnit ? `Welcome to Apartment ${accessUnit}` : 'GuestCare access'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {accessUnit ? 'Enter the four-digit stay code from reception to open your private guest portal.' : 'Scan the permanent QR label inside your apartment.'}
              </p>
            </div>
            {accessUnit && (
              <form className="space-y-3 text-left" onSubmit={unlockStay}>
                <label htmlFor="stay-access-code" className="block text-sm font-semibold text-slate-700">Stay access code</label>
                <input id="stay-access-code" value={stayAccessCode} onChange={e => setStayAccessCode(e.target.value.replace(/[^0-9]/g, '').slice(0,4))}
                  autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{4}" spellCheck={false} maxLength={4} required
                  placeholder="0000" className="w-full rounded-xl border border-slate-300 px-3 py-3 text-center font-mono text-base tracking-wider focus:outline-none focus:ring-2 focus:ring-teal-600" />
                {authError && <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">{authError}</p>}
                <Button type="submit" className="w-full rounded-xl" loading={unlocking} disabled={stayAccessCode.length!==4}>Unlock Guest Portal</Button>
              </form>
            )}
            {!accessUnit && authError && <p role="alert" className="text-sm text-rose-700">{authError}</p>}
            <p className="text-xs text-slate-500">Need a code? Contact reception.</p>
            <Button variant="outline" className="w-full text-xs rounded-xl" onClick={() => {
              clearGuestCredential();
              sessionStorage.removeItem('guestcare_apartment_unit');
              window.location.href = '/';
            }}>Return to Home</Button>
          </div>
        </div>
      </div>
    );
  }

  const activeRequests = myRequests.filter(r => !['closed', 'cancelled'].includes(r.status));
  const resolvedPendingConfirmation = myRequests.filter(r => r.status === 'resolved');
  const unitLabel = session.apartmentRef.split(' - ')[0];
  const wifiAvailable = Boolean(wifi.networkName.trim());
  const wifiCredentialsAvailable = wifiAvailable && Boolean(wifi.password);
  const staffReplies = myRequests.flatMap(request =>
    (request.comments || []).filter(comment => !comment.isInternal && comment.authorType === 'staff')
      .map(comment => ({ ...comment, requestTitle: request.title }))
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latestStaffReply = staffReplies[0];
  const latestReplyPath = latestStaffReply ? `/portal/requests?request=${encodeURIComponent(latestStaffReply.requestId)}` : '/portal/requests';

  return (
    <div className="porcelain-canvas min-h-[100dvh] overflow-x-hidden text-slate-900 font-sans pb-28 md:pb-14 antialiased">
      {/* Frosted Porcelain Header Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/65 bg-[#F6F8FA]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between px-4 sm:px-6 lg:px-10 h-14 sm:h-16 lg:h-[76px]">
          {/* Brand Lockup + Full Word + Live Apt Pill */}
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F4C40] text-white font-bold text-[11px] tracking-wider shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-4px_rgba(15,76,64,0.5)]">
              GC
            </span>
            <div className="text-left leading-tight">
              <span className="block text-[14px] sm:text-[15px] lg:text-lg font-bold tracking-[-0.02em] text-slate-900">
                {branding.portalBrandName || 'GuestCare'}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>Apt {unitLabel}</span>
              </span>
            </div>
          </div>

          {/* Desktop / Tablet Segmented Nav */}
          <div className="hidden md:flex items-center gap-1 rounded-full bg-white/85 ring-1 ring-slate-900/[0.06] p-1 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => navigate('/portal/requests')}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 lg:px-5 lg:py-2.5 text-xs lg:text-sm font-semibold text-slate-600 hover:bg-[#F2F7F5] hover:text-[#0F4C40] transition-colors"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#0F4C40]" />
              <span>My Requests</span>
              {myRequests.length > 0 && (
                <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F4C40] px-1 text-[10px] font-bold text-white tabular-nums">
                  {myRequests.length}
                </span>
              )}
            </button>

            <button type="button" onClick={() => navigate('/portal/messages')} className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 lg:px-5 lg:py-2.5 text-xs lg:text-sm font-semibold text-slate-600 hover:bg-[#F2F7F5] hover:text-[#0F4C40]"><MessageCircle className="h-4 w-4"/> Messages</button>
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 lg:px-5 lg:py-2.5 text-xs lg:text-sm font-semibold text-slate-600 hover:bg-rose-50/70 hover:text-rose-600 transition-colors"
            >
              <MessageSquareHeart className="h-3.5 w-3.5 text-rose-500" />
              <span>Feedback</span>
            </button>
          </div>

          {/* Crisp Direct Call Front Desk Pill */}
          {contact.frontDeskPhone ? <a
            href={`tel:${contact.frontDeskPhone.replace(/\s+/g, '')}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.08] hover:ring-[#0F4C40]/35 px-3 sm:px-3.5 h-8 sm:h-9 text-[11.5px] sm:text-xs font-semibold text-slate-800 hover:text-[#0F4C40] shadow-[0_1px_2px_rgba(15,23,42,0.04)] active:scale-95 transition-all"
            title="Call Front Desk"
          >
            <Phone className="h-3.5 w-3.5 text-[#0F4C40] stroke-[1.75]" />
            <span>Front Desk</span>
          </a> : <button type="button" onClick={() => navigate('/portal/requests')} className="inline-flex rounded-xl bg-white ring-1 ring-slate-200 px-3 py-2 text-xs font-semibold text-[#0F4C40] md:hidden">My requests</button>}
        </div>
      </header>

      {/* Floating Native App Toast */}
      {toast && (
        <div className="fixed top-16 sm:top-20 left-4 right-4 z-50 flex justify-center pointer-events-none">
          <div className="pointer-events-auto animate-toast-in inline-flex items-center gap-2.5 rounded-full bg-[#0B231E] text-white pl-3.5 pr-2.5 py-2 text-xs font-medium ring-1 ring-white/15 shadow-[0_14px_36px_-10px_rgba(11,35,30,0.65)] max-w-md">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span className="truncate">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  setToast(null);
                }}
                className="shrink-0 rounded-full bg-white/15 hover:bg-white/25 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 transition-colors"
              >
                {toast.actionLabel} &rarr;
              </button>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss"
              className="shrink-0 rounded-full p-0.5 text-white/50 hover:text-white transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-10 pt-4 sm:pt-6 lg:pt-8 flex flex-col gap-5 sm:gap-7 text-left">
        {/* Optional Staff Live Announcement Banner */}
        {branding.noticeBanner?.trim() && (
          <div className="order-0 flex items-center gap-2.5 rounded-2xl bg-white ring-1 ring-[#0F4C40]/20 px-4 py-2.5 text-xs font-medium text-[#0F4C40] shadow-[0_2px_10px_-4px_rgba(15,76,64,0.12)] animate-fadeIn">
            <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
            <span className="leading-snug">{branding.noticeBanner}</span>
          </div>
        )}

        {/* Spotlight Unified Search Bar */}
        <div className="relative order-1 lg:order-2">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 stroke-[1.75]" />
          <input
            type="text"
            aria-label="Search guest services and information"
            placeholder="Search for services, local contacts or information..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full rounded-2xl bg-white pl-10 pr-10 h-11 sm:h-12 lg:h-14 text-xs sm:text-[13.5px] lg:text-base text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/[0.07] shadow-[0_1px_2px_rgba(15,23,42,0.03),0_6px_18px_-12px_rgba(15,23,42,0.12)] focus:ring-2 focus:ring-[#0F4C40]/35 focus:outline-none transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Double-Bezel Machined Obsidian-Emerald Hero + Wi-Fi Hardware Card */}
        {!searchQuery && (
          <div className="order-2 lg:order-1 animate-section-rise space-y-3">
            <div className="bezel-shell rounded-[1.75rem] p-1.5">
              <div
                className="relative overflow-hidden rounded-[1.375rem] bg-[#0B231E] p-5 sm:p-6 md:p-7 lg:p-9 xl:px-11 xl:py-10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_48px_-20px_rgba(11,35,30,0.65)]"
                style={{
                  backgroundImage:
                    'radial-gradient(ellipse 70% 80% at 10% 0%, rgba(45, 212, 191, 0.22), transparent 58%), radial-gradient(ellipse 60% 70% at 95% 100%, rgba(16, 185, 129, 0.16), transparent 55%)',
                }}
              >
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.1]"
                  style={{
                    backgroundImage:
                      'radial-gradient(rgba(255,255,255,0.45) 0.75px, transparent 0.75px)',
                    backgroundSize: '18px 18px',
                  }}
                />

                <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(300px,36%)] gap-4 lg:gap-10 items-center">
                  {/* Left: Dynamic Time Greeting + Stay Badge + Headline */}
                  <div className="min-w-0 space-y-2.5 lg:space-y-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.09] ring-1 ring-white/[0.14] px-2.5 py-0.5 text-[11px] font-medium text-teal-100 backdrop-blur-md">
                        <MapPin className="h-3 w-3 text-teal-300" />
                        <span>
                          {getTimeGreeting()}, {session.guestName.split(' ')[0]} • Apt {unitLabel}
                        </span>
                      </span>
                      {session.checkOutDate && (
                        <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/[0.06] ring-1 ring-white/[0.1] px-2.5 py-0.5 text-[10.5px] font-mono tabular-nums text-teal-200/80">
                          <Calendar className="h-2.5 w-2.5" />
                          <span>
                            Until{' '}
                            {new Date(session.checkOutDate).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </span>
                      )}
                    </div>

                    <h1 className="text-[22px] sm:text-[28px] md:text-[32px] lg:text-[40px] xl:text-[44px] font-bold tracking-[-0.03em] text-white leading-[1.1] [text-wrap:balance]">
                      {branding.heroHeadline}
                    </h1>

                    <p className="text-xs sm:text-[13.5px] lg:text-base text-teal-100/90 leading-relaxed max-w-lg font-normal">
                      {branding.heroSubtitle}
                    </p>

                    <div className="pt-0.5 hidden sm:block">
                      <button
                        type="button"
                        onClick={() => {
                          const target = document.getElementById('service-categories-section');
                          target?.scrollIntoView({ behavior: 'smooth' });
                        }}
                        className="group inline-flex items-center gap-2 rounded-full bg-white hover:bg-teal-50 text-[#0B231E] font-semibold text-xs lg:text-sm px-4 lg:px-5 py-2 lg:py-3 shadow-[0_6px_20px_-6px_rgba(0,0,0,0.4)] active:scale-95 transition-all"
                      >
                        <span>{branding.heroCtaLabel || 'Explore Services'}</span>
                        <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </button>
                    </div>
                  </div>

                  {/* Right: Zero-Truncation Machined Smoked-Glass Wi-Fi Card */}
                  <div className="min-w-0">
                    <div className="rounded-2xl bg-white/[0.07] backdrop-blur-xl ring-1 ring-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] p-3.5 sm:p-4 lg:p-5 space-y-2.5 lg:space-y-4">
                      {/* Header Row: Wi-Fi Label + QR & Copy Actions */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-400/15 ring-1 ring-teal-300/25 text-teal-200">
                            <Wifi className="h-3.5 w-3.5 stroke-[1.8]" />
                          </div>
                          <span className="text-[10.5px] uppercase tracking-[0.08em] text-teal-200/85 font-semibold truncate">
                            Room Wi-Fi
                          </span>
                        </div>

                        {wifiCredentialsAvailable && <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setWifiQrOpen(true)}
                            aria-label="Show Wi-Fi QR Code"
                            title="Scan to connect Wi-Fi"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 ring-1 ring-white/20 text-teal-100 active:scale-95 transition-all"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={handleCopyWifi}
                            className={`inline-flex items-center gap-1 rounded-full px-3 h-8 text-[11px] font-semibold active:scale-95 transition-all whitespace-nowrap ${
                              wifiCopied
                                ? 'bg-emerald-400 text-slate-950'
                                : 'bg-white text-[#0B231E] hover:bg-teal-50'
                            }`}
                          >
                            {wifiCopied ? (
                              <>
                                <Check className="h-3 w-3 stroke-[2.5]" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>}
                      </div>

                      {/* Full Untruncated Network & Password Rows */}
                      {wifiAvailable ? <div className="rounded-xl bg-black/25 ring-1 ring-white/[0.08] divide-y divide-white/[0.07]">
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-[11px] text-teal-200/70 font-medium shrink-0">Network</span>
                          <span className="font-mono text-[12.5px] lg:text-sm font-semibold text-white break-all text-right">
                            {wifi.networkName}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-[11px] text-teal-200/70 font-medium shrink-0">Password</span>
                          <span className="font-mono tabular-nums text-[12.5px] lg:text-sm font-semibold tracking-wide text-white select-all break-all text-right">
                            {wifi.password || 'Not provided'}
                          </span>
                        </div>
                      </div> : <p className="text-xs lg:text-sm text-teal-100/90">Wi-Fi details are not available yet. Please contact the front desk.</p>}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* One-Tap Native Quick Actions Pill Rail */}
            <div className="no-scrollbar flex lg:hidden items-center gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 py-0.5">
              <button type="button" onClick={()=>navigate('/portal/messages')} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[#ECF5F2] ring-1 ring-[#0F4C40]/15 px-3.5 h-9 text-xs font-semibold text-[#0F4C40]"><MessageCircle className="h-3.5 w-3.5"/> Message desk</button>
              {providers.length > 0 && <button
                type="button"
                onClick={() => setDirectoryOpen(true)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.07] hover:ring-[#0F4C40]/35 px-3.5 h-9 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-95 transition-all"
              >
                <Store className="h-3.5 w-3.5 text-[#0F4C40]" />
                <span>Quick Dial & Rides</span>
              </button>}

              <button
                type="button"
                onClick={() => navigate('/portal/requests')}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.07] hover:ring-[#0F4C40]/35 px-3.5 h-9 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-95 transition-all"
              >
                <ClipboardList className="h-3.5 w-3.5 text-[#0F4C40]" />
                <span>My Requests</span>
                {myRequests.length > 0 && (
                  <span className="rounded-full bg-[#ECF5F2] px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-bold text-[#0F4C40]">
                    {myRequests.length}
                  </span>
                )}
              </button>

              {wifiCredentialsAvailable && <button
                type="button"
                onClick={() => setWifiQrOpen(true)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.07] hover:ring-[#0F4C40]/35 px-3.5 h-9 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-95 transition-all"
              >
                <QrCode className="h-3.5 w-3.5 text-[#0F4C40]" />
                <span>Wi-Fi QR</span>
              </button>}

              {contact.medicalStorePhone && <a
                href={`tel:${contact.medicalStorePhone.replace(/\s+/g, '')}`}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.07] hover:ring-rose-300 px-3.5 h-9 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-95 transition-all"
              >
                <Cross className="h-3.5 w-3.5 text-rose-500" />
                <span>Medical Store</span>
              </a>}

              {contact.frontDeskWhatsapp && (
                <a
                  href={`https://wa.me/${contact.frontDeskWhatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `Hello Front Desk, I am staying in Apt ${unitLabel} (${session.guestName}). `
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white ring-1 ring-slate-900/[0.07] hover:ring-[#25D366]/50 px-3.5 h-9 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] active:scale-95 transition-all"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#16A34A]" />
                  <span>WhatsApp Desk</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Action Banner: Guest Confirmation Pending */}
        {resolvedPendingConfirmation.length > 0 && (
          <div className="order-3 rounded-2xl bg-white ring-1 ring-emerald-500/30 shadow-[0_8px_24px_-12px_rgba(16,185,129,0.22)] p-4 sm:p-5 text-left space-y-3 animate-fadeIn">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-950 font-semibold text-xs sm:text-sm">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Service Marked Completed by Staff</span>
              </div>
              <span className="rounded-full bg-emerald-50 ring-1 ring-emerald-200 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                Action Required
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Our team marked "<strong className="text-slate-900">{resolvedPendingConfirmation[0].title}</strong>" as resolved. Was everything completed to your satisfaction?
            </p>
            <Button
              size="sm"
              variant="success"
              className="w-full sm:w-auto text-xs font-semibold rounded-full px-4 py-2"
              onClick={() => setConfirmModalRequest(resolvedPendingConfirmation[0])}
            >
              Confirm Satisfaction or Reopen
            </Button>
          </div>
        )}

        {latestDeskMessage && !searchQuery && <button type="button" onClick={()=>navigate('/portal/messages')} className="order-3 lg:hidden rounded-2xl bg-white border border-emerald-200 p-3.5 text-left flex items-center gap-3"><MessageCircle className="h-5 w-5 text-[#0F4C40] shrink-0"/><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#0F4C40]">Latest front-desk message</p><p className="truncate text-sm text-slate-600">{latestDeskMessage.content}</p></div><ArrowRight className="h-4 w-4 text-[#0F4C40] shrink-0"/></button>}

        {/* Active In-Progress Banner */}
        {(activeRequests.length > 0 || latestStaffReply) && resolvedPendingConfirmation.length === 0 && !searchQuery && (
          <div
            onClick={() => navigate(latestReplyPath)}
            role="button"
            tabIndex={0}
            aria-label={latestStaffReply ? 'Open latest staff reply' : 'Track active requests'}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(latestReplyPath); }
            }}
            className={`order-3 lg:hidden porcelain-card flex items-center justify-between gap-3 rounded-2xl border p-3.5 sm:p-4 cursor-pointer active:scale-[0.995] ${latestStaffReply ? 'border-emerald-200' : 'border-amber-200/80'}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ${latestStaffReply ? 'bg-emerald-50 ring-emerald-200 text-[#0F4C40]' : 'bg-amber-50 ring-amber-200/70 text-amber-600'}`}>
                {latestStaffReply ? <MessageCircle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 tabular-nums">
                  {latestStaffReply ? 'Latest reply from staff' : `${activeRequests.length} active request${activeRequests.length !== 1 ? 's' : ''}`}
                </p>
                <p className="text-[11px] text-slate-500 truncate max-w-[200px] sm:max-w-md">
                  {latestStaffReply?.content || activeRequests[0]?.title}
                </p>
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#F2F7F5] px-3 py-1 text-[11px] font-semibold text-[#0F4C40]">
              <span>{latestStaffReply ? 'Read' : 'Track'}</span>
              <ArrowRight className="h-3 w-3" />
            </span>
          </div>
        )}

        <div className={`order-4 grid grid-cols-1 gap-5 sm:gap-7 items-start ${!searchQuery ? 'lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_360px] lg:gap-8' : ''}`}>
          <div className="min-w-0 space-y-5 sm:space-y-7">
        {/* Section 1: Service Categories */}
        {(!searchQuery || filteredCategories.length > 0) && (
          <div id="service-categories-section" className="animate-section-rise scroll-mt-24">
            <ServiceGrid
              categories={filteredCategories}
              compactDesktop={!searchQuery}
              onSelectCategory={cat => {
                setSelectedCategory(cat);
                setInitialPreset(undefined);
              }}
              showAll={showAllCategories}
              onToggleShowAll={() => setShowAllCategories(!showAllCategories)}
            />
          </div>
        )}

        {/* Unified Search Results: Matching Local Quick Dial Contacts */}
        {searchQuery && filteredProviders.length > 0 && (
          <section className="space-y-2.5 animate-fadeIn">
            <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-400 px-0.5">
              Quick Dial Matches ({filteredProviders.length})
            </h2>
            <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-900/[0.06] divide-y divide-slate-100">
              {filteredProviders.map(p => (
                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{p.category} • {p.hours}</p>
                  </div>
                  <a
                    href={`tel:${p.phone.replace(/\s+/g, '')}`}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0F4C40] text-white h-8 px-2.5 text-[11px] font-mono tabular-nums font-semibold"
                  >
                    <Phone className="h-3 w-3" />
                    <span>{p.phone}</span>
                  </a>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Unified Search Results: Matching FAQs */}
        {searchQuery && filteredFaqs.length > 0 && (
          <div className="animate-fadeIn">
            <GuestFAQSection faqs={filteredFaqs} />
          </div>
        )}

        {/* Unified Search Empty State */}
        {searchQuery &&
          filteredCategories.length === 0 &&
          filteredProviders.length === 0 &&
          filteredFaqs.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center space-y-2 animate-fadeIn">
              <p className="text-sm font-semibold text-slate-800">
                No matches for "{searchQuery}"
              </p>
              <p className="text-xs text-slate-500">
                Try searching towels, laundry, coffee, RIDE, pharmacy, or checkout — or contact Front Desk.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center rounded-full bg-[#0F4C40] text-white px-4 h-8 text-xs font-semibold mt-1"
              >
                Clear Search
              </button>
            </div>
          )}

        {/* Section 2: Popular Requests (Mobile Snap Carousel / Desktop 4-Col Grid) */}
        {!searchQuery && (
          <PopularServicesRow items={popularServices} onSelectPopular={handleSelectPopular} />
        )}

        {/* Section 3: ONE Unified Local Shops, Food & Ethiopia Ride Directory Card */}
        {!searchQuery && (
          <LocalProvidersSection
            providers={providers}
            apartmentRef={session.apartmentRef}
            branding={branding}
            externalOpen={directoryOpen}
            onExternalOpenChange={setDirectoryOpen}
            onOrderViaDesk={handleOrderViaDesk}
          />
        )}

          </div>

          {!searchQuery && <aside aria-label="Stay information and help" className="min-w-0 flex flex-col gap-5 sm:gap-7">
            <section aria-label="Your stay" className="hidden lg:block rounded-2xl border border-slate-200 bg-white shadow-sm p-5 xl:p-6">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ECF5F2] text-[#0F4C40]"><MapPin className="h-5 w-5" /></span>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900">Your stay</h2>
                  <p className="text-sm text-slate-500 break-words">Apartment {unitLabel} · {session.guestName}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 py-4">
                <div><p className="text-2xl font-semibold text-[#0F4C40] tabular-nums">{activeRequests.length}</p><p className="text-xs text-slate-500">Active requests</p></div>
                <div><p className="text-2xl font-semibold text-slate-900 tabular-nums">{myRequests.length}</p><p className="text-xs text-slate-500">Total requests</p></div>
              </div>
              {latestStaffReply && (
                <button type="button" aria-label="Open latest staff reply" onClick={() => navigate(latestReplyPath)} className="block w-full text-left rounded-xl bg-[#F1F7F4] hover:bg-[#E4F1EA] px-3 py-3 mb-4 transition-colors">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0F4C40]"><MessageCircle className="h-3.5 w-3.5" /> Latest staff reply</p>
                  <p className="text-xs text-slate-500 mt-1 truncate">{latestStaffReply.requestTitle}</p>
                  <p className="text-sm text-slate-800 mt-1 line-clamp-2 break-words">{latestStaffReply.content}</p>
                  <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0F4C40]">Open conversation <ArrowRight className="h-3 w-3" /></span>
                </button>
              )}
              {latestDeskMessage && <button type="button" onClick={()=>navigate('/portal/messages')} className="block w-full text-left rounded-xl bg-[#F1F7F4] hover:bg-[#E4F1EA] px-3 py-3 mb-3"><span className="block text-xs font-semibold text-[#0F4C40]">Latest front-desk message</span><span className="block text-sm text-slate-800 mt-1 line-clamp-2 break-words">{latestDeskMessage.content}</span></button>}
              <button type="button" onClick={() => navigate('/portal/messages')} className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#ECF5F2] hover:bg-[#DEF0E9] text-[#0F4C40] px-4 py-3 text-sm font-semibold mb-2"><span className="flex items-center gap-2"><MessageCircle className="h-4 w-4"/> Message front desk</span><ArrowRight className="h-4 w-4"/></button>
              <button type="button" onClick={() => navigate('/portal/requests')} className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#0F4C40] hover:bg-[#0B3B31] text-white px-4 py-3 text-sm font-semibold transition-colors">
                <span>View my requests</span><ArrowRight className="h-4 w-4" />
              </button>
            </section>

        {/* Section 4: Frequently Asked Questions (Smooth Accordion) */}
        {faqs.length > 0 && <div className="lg:order-3"><GuestFAQSection faqs={faqs} compactDesktop /></div>}

        {/* Section 5: Feedback & 24/7 Front Desk (Call + WhatsApp) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 pt-1 lg:pt-0 lg:order-2">
            <div className="porcelain-card flex items-center justify-between gap-3 rounded-2xl border border-slate-200/75 p-4">
              <div className="space-y-0.5 min-w-0">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-500">
                  <MessageSquareHeart className="h-3 w-3" />
                  <span>Direct to Management</span>
                </span>
                <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-slate-900">
                  Private Feedback
                </h3>
                <p className="text-[11.5px] text-slate-500">
                  Share thoughts anytime during your stay
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackOpen(true)}
                className="shrink-0 rounded-full ring-1 ring-slate-200 bg-white hover:ring-rose-300 hover:text-rose-600 px-3.5 h-8 text-xs font-semibold text-slate-700 active:scale-95 transition-all"
              >
                Rate Stay
              </button>
            </div>

            <div className="porcelain-card flex items-center justify-between gap-3 rounded-2xl border border-slate-200/75 p-4">
              <div className="space-y-0.5 min-w-0">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0F4C40]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>Front Desk</span>
                </span>
                <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-slate-900">
                  Need Immediate Help?
                </h3>
                <p className="text-[11.5px] text-slate-500 font-mono tabular-nums">
                  {contact.frontDeskPhone || 'Contact the team through your requests.'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {contact.frontDeskWhatsapp && (
                  <a
                    href={`https://wa.me/${contact.frontDeskWhatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                      `Hello Front Desk, I am staying in Apt ${unitLabel} (${session.guestName}). `
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="WhatsApp Front Desk"
                    title="WhatsApp Front Desk"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#25D366]/10 text-[#15803D] ring-1 ring-[#25D366]/25 hover:bg-[#25D366] hover:text-white active:scale-95 transition-all"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                  </a>
                )}
                {contact.frontDeskPhone ? <a
                  href={`tel:${contact.frontDeskPhone.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F4C40] hover:bg-[#0B3B31] px-3.5 h-8 text-xs font-semibold text-white shadow-[0_2px_10px_-2px_rgba(15,76,64,0.4)] active:scale-95 transition-all"
                >
                  <Phone className="h-3 w-3" />
                  <span>Call</span>
                </a> : <button type="button" onClick={() => navigate('/portal/requests')} className="rounded-full bg-[#0F4C40] text-white px-3 h-8 text-xs font-semibold">View</button>}
              </div>
            </div>
            {contact.medicalStorePhone && <a href={`tel:${contact.medicalStorePhone.replace(/\s+/g, '')}`} className="hidden lg:flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-800 hover:border-[#0F4C40]/40"><span className="rounded-xl bg-rose-50 p-2 text-rose-600"><Cross className="h-4 w-4" /></span><span className="flex-1">Medical store</span><ArrowRight className="h-4 w-4 text-slate-400" /></a>}
          </div>
          </aside>}
        </div>
      </main>

      {/* Instant Wi-Fi QR Quick-Connect Modal */}
      <Modal
        isOpen={wifiQrOpen}
        onClose={() => setWifiQrOpen(false)}
        title="Connect to Apartment Wi-Fi"
        description="Point another phone or tablet camera at this code to join automatically"
        size="sm"
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto inline-flex flex-col items-center rounded-2xl bg-[#F6F8FA] ring-1 ring-slate-900/[0.06] p-4">
            {wifiQrDataUrl ? (
              <img
                src={wifiQrDataUrl}
                alt={`Wi-Fi QR for ${wifi.networkName}`}
                className="h-48 w-48 rounded-xl bg-white p-2 ring-1 ring-slate-900/[0.05] object-contain"
              />
            ) : (
              <div className="h-48 w-48 flex items-center justify-center text-xs text-slate-400">
                Generating Wi-Fi QR...
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#F6F8FA] ring-1 ring-slate-900/[0.05] p-3.5 text-left space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Network</span>
              <span className="font-mono font-semibold text-slate-900">{wifi.networkName}</span>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200/70 pt-2">
              <span className="text-slate-500">Password</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 select-all">
                {wifi.password}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyWifi}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0F4C40] hover:bg-[#0B3B31] text-white h-10 text-xs font-semibold active:scale-[0.98] transition-all"
          >
            {wifiCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{wifiCopied ? 'Password Copied' : 'Copy Wi-Fi Password'}</span>
          </button>
        </div>
      </Modal>

      {/* Fast Service Request Modal (with Selected Items Summary + General Issue Box) */}
      <SimpleServiceModal
        isOpen={Boolean(selectedCategory)}
        onClose={() => {
          setSelectedCategory(null);
          setInitialPreset(undefined);
        }}
        category={selectedCategory}
        initialPreset={initialPreset}
        apartmentRef={session.apartmentRef}
        onSubmit={handleCreateRequest}
      />

      {/* Confirmation of Resolution Modal */}
      <ConfirmResolutionModal
        isOpen={Boolean(confirmModalRequest)}
        onClose={() => setConfirmModalRequest(null)}
        request={confirmModalRequest}
        onConfirm={handleConfirmResolution}
      />

      {/* Private Feedback Modal */}
      <PrivateFeedbackModal
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        onSubmit={handleFeedbackSubmit}
      />

      {/* Mobile Sticky Bottom Navigation (with Full Word Labels) */}
      <GuestBottomNav
        activeTab="home"
        activeRequestCount={activeRequests.length}
        onNavigateHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        onNavigateRequests={() => navigate('/portal/requests')}
        onNavigateMessages={() => navigate('/portal/messages')}
        onOpenFeedback={() => setFeedbackOpen(true)}
        onOpenContact={() => {
          window.location.href = `tel:${contact.frontDeskPhone.replace(/\s+/g, '')}`;
        }}
      />
    </div>
  );
};
