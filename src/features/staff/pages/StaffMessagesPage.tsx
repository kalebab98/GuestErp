import React,{useEffect,useState,useCallback,useRef} from 'react';
import {MessageCircle,RefreshCw,Search,ChevronRight} from 'lucide-react';
import {stayMessagingService,StayThread,StayMessage} from '@/features/messaging/stayMessagingService';
import {Conversation} from '@/features/messaging/Conversation';
import {Button} from '@/components/ui/Button';
import {formatTimeAgo} from '@/lib/utils';

export function StaffMessagesPage(){
  const [threads,setThreads]=useState<StayThread[]>([]);
  const [selected,setSelected]=useState('');
  const [messages,setMessages]=useState<StayMessage[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [search,setSearch]=useState('');
  const selectedRef=useRef('');
  const generation=useRef(0);
  const current=threads.find(t=>t.reservation_ref===selected);
  const refresh=useCallback(async()=>{
    const run=++generation.current;
    try{
      const rows=await stayMessagingService.staffThreads();
      if(run!==generation.current)return;
      setThreads(rows);
      const ref=selectedRef.current;
      if(ref){
        const conversation=await stayMessagingService.staffMessages(ref);
        if(selectedRef.current!==ref||run!==generation.current)return;
        setMessages(conversation);
        const latest=conversation[conversation.length-1];
        if(latest && conversation.some(m=>m.author_type==='guest'&&!m.staff_read_at)){
          await stayMessagingService.markRead(ref,latest.created_at);
          if(run===generation.current)setThreads(previous=>previous.map(t=>t.reservation_ref===ref?{...t,unread_count:0}:t));
        }
      }
      if(run===generation.current)setError('');
    }catch(e){if(run===generation.current)setError(e instanceof Error?e.message:'Unable to synchronize conversations.');}
    finally{if(run===generation.current)setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},7000);window.addEventListener('focus',refresh);return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[refresh]);
  function open(thread:StayThread){selectedRef.current=thread.reservation_ref;setSelected(thread.reservation_ref);setMessages([]);setLoading(true);void refresh();}
  const filtered=threads.filter(t=>[t.apartment_ref,t.guest_name,t.last_message||''].some(v=>v.toLowerCase().includes(search.toLowerCase())));
  return <div className="space-y-5 text-left">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Guest Messages</h1><p className="text-sm text-slate-500">Direct front-desk conversations, separate from service requests</p></div><Button variant="outline" onClick={()=>void refresh()}><RefreshCw className="h-4 w-4"/> Refresh</Button></div>
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] gap-4 items-start">
      <section aria-label="Guest conversations" className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 border-b border-slate-100 relative"><Search className="absolute left-6 top-6 h-4 w-4 text-slate-400"/><input aria-label="Search conversations" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search apartment or guest" className="w-full pl-9 pr-3 h-10 rounded-xl bg-slate-50 border border-slate-200 text-sm"/></div>
        <div className="max-h-[400px] lg:max-h-[66vh] overflow-y-auto divide-y divide-slate-100">{filtered.length?filtered.map(t=><button key={t.reservation_ref} type="button" aria-pressed={selected===t.reservation_ref} onClick={()=>open(t)} className={`w-full p-4 text-left hover:bg-slate-50 transition flex items-center gap-3 ${selected===t.reservation_ref?'bg-[#ECF5F2]':''}`}><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 truncate">{t.apartment_ref.split(' - ')[0]} · {t.guest_name}</p><p className="text-xs text-slate-500 truncate mt-1">{t.last_message||(t.active?'No messages yet':'Stay ended')}</p><p className="text-[11px] text-slate-400 mt-1">{t.active?'Active stay':'Past stay'}{t.last_at?` · ${formatTimeAgo(t.last_at)}`:''}</p></div>{t.unread_count>0?<span className="bg-rose-500 text-white text-xs rounded-full px-2 py-1">{t.unread_count}</span>:<ChevronRight className="h-4 w-4 text-slate-400"/>}</button>):<p className="p-6 text-sm text-slate-500">{loading?'Loading conversations…':'No matching conversations.'}</p>}</div>
      </section>
      {current?<section className="min-w-0 space-y-3"><div className="rounded-xl bg-white border border-slate-200 px-4 py-3"><h2 className="font-semibold text-slate-900">{current.guest_name}</h2><p className="text-xs text-slate-500">{current.apartment_ref} · {current.active?'Active stay':'Past stay'}</p>{current.reservation_ref.startsWith('qr-device:')&&<p className="mt-2 text-xs text-amber-700">Unverified QR device — do not share private booking details or access credentials.</p>}</div><Conversation key={current.reservation_ref} messages={messages} ownType="staff" canSend={current.active&&!loading} loading={loading} error={error} onSend={async text=>{const saved=await stayMessagingService.sendStaff(current,text);if(selectedRef.current===current.reservation_ref)setMessages(prev=>[...prev.filter(m=>m.id!==saved.id),saved]);void refresh();}}/></section>:<div className="rounded-2xl bg-white border border-slate-200 h-[420px] flex flex-col items-center justify-center text-center gap-3 text-slate-500"><MessageCircle className="h-10 w-10 text-[#0F4C40]"/><h2 className="font-semibold text-slate-900">Select a guest</h2><p className="text-sm">Open an apartment conversation to read or send a message.</p></div>}
    </div>
  </div>;
}
