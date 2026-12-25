import React,{useEffect,useState,useCallback,useRef} from 'react';
import {useNavigate} from 'react-router-dom';
import {ArrowLeft,RefreshCw,MessageCircle} from 'lucide-react';
import {tokenService} from '@/lib/tokenService';
import {PortalSession} from '@/types/guestcare';
import {stayMessagingService,StayMessage} from '@/features/messaging/stayMessagingService';
import {Conversation} from '@/features/messaging/Conversation';
import {Button} from '@/components/ui/Button';

export function GuestMessagesPage(){
  const navigate=useNavigate();
  const [session,setSession]=useState<PortalSession|null>(null);
  const [messages,setMessages]=useState<StayMessage[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const generation=useRef(0);
  useEffect(()=>{
    let active=true;
    async function verify(){
      const token=sessionStorage.getItem('guestcare_token');
      try {
        const res=token?await tokenService.validateToken(token):null;
        if(!active)return;
        if(!res?.valid||!res.session){sessionStorage.removeItem('guestcare_token');navigate('/portal',{replace:true});return;}
        setSession(res.session);
      } catch {if(active){setError('Could not verify your stay. Return to the portal and try again.');setLoading(false);}}
    }
    void verify();
    return()=>{active=false;};
  },[navigate]);
  const refresh=useCallback(async()=>{
    if(!session)return;
    const run=++generation.current;
    try{const rows=await stayMessagingService.guestMessages(session);if(run===generation.current){setMessages(rows);setError('');}}
    catch(e){
      if(run!==generation.current)return;
      const message=e instanceof Error?e.message:'Unable to load messages.';
      if(/invalid or expired access pass|stay access has expired/i.test(message)){
        sessionStorage.removeItem('guestcare_token');setMessages([]);setSession(null);navigate('/portal',{replace:true});return;
      }
      setError(message);
    }
    finally{if(run===generation.current)setLoading(false);}
  },[session,navigate]);
  useEffect(()=>{if(!session)return;void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},7000);window.addEventListener('focus',refresh);return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[session,refresh]);
  return <div className="porcelain-canvas min-h-[100dvh] pb-10">
    <header className="bg-white/85 border-b border-slate-200 sticky top-0 z-20 backdrop-blur"><div className="max-w-5xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between"><Button variant="outline" onClick={()=>navigate('/portal')}><ArrowLeft className="h-4 w-4"/> Portal</Button><span className="text-sm font-semibold text-[#0F4C40]">GuestCare</span><Button variant="outline" onClick={()=>void refresh()} aria-label="Refresh messages"><RefreshCw className="h-4 w-4"/></Button></div></header>
    <main className="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-9 space-y-5">
      <div className="flex items-center gap-3"><span className="p-3 rounded-2xl bg-[#ECF5F2] text-[#0F4C40]"><MessageCircle className="h-6 w-6"/></span><div><h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Message Front Desk</h1><p className="text-sm text-slate-500 mt-1">{session?`Apartment ${session.apartmentRef.split(' - ')[0]}`:'Your stay'} · Direct conversation</p></div></div>
      {session?<Conversation messages={messages} ownType="guest" canSend={!loading} loading={loading} error={error} onSend={async text=>{const saved=await stayMessagingService.sendGuest(session,text);generation.current++;setMessages(prev=>[...prev.filter(m=>m.id!==saved.id),saved]);}}/>:<div role={error?'alert':undefined} className="bg-white rounded-xl p-6 text-sm text-slate-600">{error||'Verifying your stay…'}</div>}
    </main>
  </div>;
}
