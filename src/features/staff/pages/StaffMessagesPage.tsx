import React, {useEffect,useState,useCallback,useRef} from 'react';
import {MessageCircle,RefreshCw,Search,ChevronRight,Building2} from 'lucide-react';
import {stayMessagingService,StayThread,StayMessage} from '@/features/messaging/stayMessagingService';
import {groupStaffInbox,inboxUnit} from '@/features/messaging/staffInbox';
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
  const groups=groupStaffInbox(threads);
  const filtered=search.trim()?groupStaffInbox(threads,search):groups;
  const currentGroup=current?groups.find(g=>g.unit===inboxUnit(current)):undefined;

  const refresh=useCallback(async()=>{
    const run=++generation.current;
    try{
      const rows=await stayMessagingService.staffThreads();
      if(run!==generation.current)return;
      setThreads(rows);
      const ref=selectedRef.current;
      if(ref && rows.some(t=>t.reservation_ref===ref)){
        const conversation=await stayMessagingService.staffMessages(ref);
        if(selectedRef.current!==ref||run!==generation.current)return;
        setMessages(conversation);
        const latest=conversation[conversation.length-1];
        if(latest && conversation.some(m=>m.author_type==='guest'&&!m.staff_read_at)){
          await stayMessagingService.markRead(ref,latest.created_at);
          if(run===generation.current)setThreads(previous=>previous.map(t=>t.reservation_ref===ref?{...t,unread_count:0}:t));
        }
      }else if(ref){
        selectedRef.current='';setSelected('');setMessages([]);
      }
      if(run===generation.current)setError('');
    }catch(e){if(run===generation.current)setError(e instanceof Error?e.message:'Unable to synchronize conversations.');}
    finally{if(run===generation.current)setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},7000);window.addEventListener('focus',refresh);return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);};},[refresh]);

  function open(thread:StayThread){
    if(selectedRef.current===thread.reservation_ref)return;
    selectedRef.current=thread.reservation_ref;setSelected(thread.reservation_ref);setMessages([]);setLoading(true);void refresh();
  }

  return <div className="space-y-5 text-left">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Guest Messages</h1><p className="text-sm text-slate-500">Conversations organized by apartment</p></div><Button variant="outline" onClick={()=>void refresh()}><RefreshCw className="h-4 w-4"/> Refresh</Button></div>
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] gap-4 items-start">
      <section aria-label="Apartment inbox" className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 border-b border-slate-100 relative"><Search className="absolute left-6 top-6 h-4 w-4 text-slate-400"/><input aria-label="Search conversations" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search apartment or message" className="w-full pl-9 pr-3 h-10 rounded-xl bg-slate-50 border border-slate-200 text-sm"/></div>
        <div className="max-h-[400px] lg:max-h-[66vh] overflow-y-auto divide-y divide-slate-100">
          {filtered.length?filtered.map(group=><button key={group.unit} type="button" aria-pressed={currentGroup?.unit===group.unit} onClick={()=>{if(currentGroup?.unit!==group.unit)open(group.threads[0]);}} className={`w-full p-4 text-left hover:bg-slate-50 transition flex items-center gap-3 ${currentGroup?.unit===group.unit?'bg-[#ECF5F2]':''}`}>
            <div className="shrink-0 rounded-xl bg-[#ECF5F2] text-[#0F4C40] p-2.5"><Building2 className="h-5 w-5"/></div>
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900 truncate">Apartment {group.unit}</p>
              <p className="text-xs text-slate-500 truncate mt-1">{group.latest.last_author==='staff'?'You: ':''}{group.latest.last_message}</p>
              <p className="text-[11px] text-slate-500 mt-1">{group.threads.length>1?`${group.threads.length} conversations · `:''}{group.activeCount?'Active':'Past stay'}{group.latest.last_at?` · ${formatTimeAgo(group.latest.last_at)}`:''}</p>
            </div>
            {group.unreadCount>0?<span aria-label={`${group.unreadCount} unread messages`} className="bg-rose-500 text-white text-xs rounded-full px-2 py-1">{group.unreadCount}</span>:<ChevronRight className="h-4 w-4 text-slate-400"/>}
          </button>):<p className="p-6 text-sm text-slate-500">{loading?'Loading conversations…':search.trim()?'No matching conversations.':'No guest messages yet. Apartments appear here when a conversation starts.'}</p>}
        </div>
      </section>
      {current&&currentGroup?<section className="min-w-0 space-y-3">
        <div className="rounded-xl bg-white border border-slate-200 px-4 py-3 space-y-2">
          <div><h2 className="font-semibold text-slate-900">Apartment {currentGroup.unit}</h2><p className="text-xs text-slate-500">{current.guest_name} · {current.active?'Active stay':'Past stay'}</p></div>
          {currentGroup.threads.length>1&&<div>
            <label htmlFor="staff-private-thread" className="block text-xs font-medium text-slate-700 mb-1">Private conversation</label>
            <select id="staff-private-thread" value={selected} onChange={e=>{const thread=currentGroup.threads.find(t=>t.reservation_ref===e.target.value);if(thread)open(thread);}} className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {currentGroup.threads.map((thread,index)=><option key={thread.reservation_ref} value={thread.reservation_ref}>{index+1}. {thread.reservation_ref.startsWith('qr-device:')?'Guest device':thread.guest_name} · {thread.active?'Active':'Past stay'}{thread.unread_count?` · ${thread.unread_count} unread`:''} · {(thread.last_message||'').slice(0,56)}</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">Replies go only to the selected conversation.</p>
          </div>}
          {current.reservation_ref.startsWith('qr-device:')&&<p className="text-xs text-amber-700">Unverified QR device — do not share private booking details or access credentials.</p>}
        </div>
        <Conversation key={current.reservation_ref} messages={messages} ownType="staff" canSend={current.active&&!loading} loading={loading} error={error} onSend={async text=>{const saved=await stayMessagingService.sendStaff(current,text);if(selectedRef.current===current.reservation_ref)setMessages(prev=>[...prev.filter(m=>m.id!==saved.id),saved]);void refresh();}}/>
      </section>:<div className="rounded-2xl bg-white border border-slate-200 h-[420px] flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-500"><MessageCircle className="h-10 w-10 text-[#0F4C40]"/><h2 className="font-semibold text-slate-900">Select an apartment</h2><p className="text-sm">Open an apartment conversation to read or reply to a guest.</p></div>}
    </div>
  </div>;
}
