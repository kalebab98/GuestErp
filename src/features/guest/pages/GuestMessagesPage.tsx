import { LanguagePicker, useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React,{useEffect,useState,useCallback,useRef} from 'react';
import {Navigate,useNavigate} from 'react-router-dom';
import {ArrowLeft,RefreshCw,MessageCircle} from 'lucide-react';
import {useGuestStay} from '../hooks/useGuestStay';
import {stayMessagingService,StayMessage} from '@/features/messaging/stayMessagingService';
import {Conversation} from '@/features/messaging/Conversation';
import {Button} from '@/components/ui/Button';
import {GuestBottomNav} from '../components/GuestBottomNav';
import {FrontDeskContactDialog} from '../components/FrontDeskContactDialog';

export function GuestMessagesPage(){
  const {t} = useGuestLanguage();
  const navigate=useNavigate();
  const {session,loading:verifying}=useGuestStay();
  const [contactOpen,setContactOpen]=useState(false);
  const [messages,setMessages]=useState<StayMessage[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    if(!session)return;
    const run=++generation.current;
    try{const rows=await stayMessagingService.guestMessages(session);if(run===generation.current){setMessages(rows);setError('');}}
    catch(e){
      if(run!==generation.current)return;
      const message=e instanceof Error?e.message:'Unable to load messages.';
      if(/invalid or expired access pass|stay access has expired/i.test(message)){
        setMessages([]);navigate('/portal',{replace:true});return;
      }
      setError(message);
    }
    finally{if(run===generation.current)setLoading(false);}
  },[session,navigate]);
  useEffect(()=>{if(!session)return;void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},7000);window.addEventListener('focus',refresh);return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[session,refresh]);
  if(verifying)return <main role="status" className="min-h-[100dvh] flex items-center justify-center p-6 text-sm text-slate-600">{t("Verifying your stay…")}</main>;
  if(!session)return <Navigate to="/portal" replace/>;
  return <div className="guest-mobile-shell guest-chat-screen porcelain-canvas min-h-[100dvh] pb-28 lg:pb-10">
    <header className="guest-safe-header bg-white/85 border-b border-slate-200 sticky top-0 z-20 backdrop-blur"><div className="guest-content max-w-5xl mx-auto px-4 sm:px-8 min-h-16 py-2 flex items-center justify-between gap-2"><Button variant="outline" onClick={()=>navigate('/portal')}><ArrowLeft className="h-4 w-4"/> {t("Portal")}</Button><LanguagePicker /><Button variant="outline" size="icon" onClick={()=>void refresh()} aria-label={t("Refresh messages")}><RefreshCw className="h-4 w-4"/></Button></div></header>
    <main className="guest-content guest-chat-content max-w-5xl mx-auto px-4 sm:px-8 py-4 sm:py-9 space-y-4 lg:space-y-5">
      <div className="guest-chat-heading flex items-center gap-3"><span className="shrink-0 p-3 rounded-2xl bg-[#ECF5F2] text-[#0F4C40]"><MessageCircle className="h-6 w-6"/></span><div><h1 className="text-xl sm:text-3xl font-bold break-words text-slate-900">{t("Message Front Desk")}</h1><p className="text-sm text-slate-500 mt-1">{session?`${t("Apartment")} ${session.apartmentRef.split(' - ')[0]}`:t("Your stay")} · {t("Direct conversation")}</p></div></div>
      {session?<Conversation messages={messages} ownType="guest" canSend={!loading} loading={loading} error={error} onSend={async text=>{const saved=await stayMessagingService.sendGuest(session,text);generation.current++;setMessages(prev=>[...prev.filter(m=>m.id!==saved.id),saved]);}}/>:<div role={error?'alert':undefined} className="bg-white rounded-xl p-6 text-sm text-slate-600">{error||t("Verifying your stay…")}</div>}
    </main>
    <GuestBottomNav activeTab="messages" onNavigateHome={()=>navigate('/portal')} onNavigateRequests={()=>navigate('/portal/requests')} onNavigateMessages={()=>{}} onOpenContact={()=>setContactOpen(true)}/>
    <FrontDeskContactDialog isOpen={contactOpen} onClose={()=>setContactOpen(false)} apartmentUnit={session.apartmentRef.split(' - ')[0]}/>
  </div>;
}
