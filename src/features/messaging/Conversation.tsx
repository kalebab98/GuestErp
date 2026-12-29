import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React, {useEffect,useRef,useState} from 'react';
import {Send,MessageCircle} from 'lucide-react';
import {Button} from '@/components/ui/Button';
import {formatDate} from '@/lib/utils';
import {StayMessage} from './stayMessagingService';

export function Conversation({messages,ownType,canSend,onSend,loading,error}:{messages:StayMessage[];ownType:'guest'|'staff';canSend:boolean;onSend:(text:string)=>Promise<void>;loading:boolean;error?:string}) {
  const {t} = useGuestLanguage();
  const [draft,setDraft]=useState('');
  const [sending,setSending]=useState(false);
  const [sendError,setSendError]=useState('');
  const list=useRef<HTMLDivElement>(null);
  const latest=messages[messages.length-1]?.id;
  useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight;},[latest]);
  async function submit(e:React.FormEvent) {
    e.preventDefault();
    if(sending||!canSend||!draft.trim())return;
    setSending(true);setSendError('');
    try{await onSend(draft.trim());setDraft('');}catch(e){setSendError(e instanceof Error?e.message:'Message not sent. Please try again.');}finally{setSending(false);}
  }
  return <div className={`${ownType === "guest" ? "guest-chat-conversation" : ""} flex min-h-0 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden`}>
    <div ref={list} aria-label={t("Conversation")} className="guest-chat-list h-[48vh] min-h-[240px] max-h-[580px] overflow-y-auto p-4 sm:p-6 space-y-4 bg-[#F8FAFA]">
      {loading && !messages.length ? <p className="text-sm text-slate-500 text-center py-10">{t("Loading conversation…")}</p> : !messages.length ? <div className="guest-chat-empty flex flex-col items-center text-center gap-3 py-14 text-slate-500"><MessageCircle className="h-9 w-9 text-[#0F4C40]"/><h3 className="font-semibold text-slate-900">{t("Start a conversation")}</h3><p className="text-sm max-w-xs">{t("Ask a question, share an update, or message the front desk. No service request required.")}</p></div> : messages.map(m=>{
        const own=m.author_type===ownType;
        return <div key={m.id} className={`flex ${own?'justify-end':'justify-start'}`}><div className={`max-w-[88%] sm:max-w-[78%] min-w-0 rounded-2xl px-4 py-3 text-sm ${own?'bg-[#0F4C40] text-white rounded-br-sm':'bg-white border border-slate-200 text-slate-900 rounded-bl-sm'}`}>
          <div className={`flex flex-wrap gap-x-3 gap-y-1 items-center justify-between text-xs mb-1 ${own?'text-teal-100':'text-slate-500'}`}><span className="font-semibold">{own?t("You"):m.author_name}</span><span>{formatDate(m.created_at)}</span></div>
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.content}</p>
        </div></div>
      })}
    </div>
    <form onSubmit={submit} className="guest-chat-composer shrink-0 p-4 border-t border-slate-200 space-y-2">
      {(error||sendError)&&<p role="alert" className="text-sm text-rose-700">{t(sendError||error||"")}</p>}
      {canSend ? <><div className="flex items-end gap-2"><textarea aria-label={t("Write a message")} placeholder={t("Write a message…")} maxLength={4000} rows={2} disabled={sending} value={draft} onChange={e=>setDraft(e.target.value)} className="flex-1 min-w-0 resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#0F4C40]/25" /><Button type="submit" size="lg" loading={sending} disabled={!draft.trim()}><Send className="h-4 w-4"/> {t("Send")}</Button></div><p className="text-xs text-slate-500">{t("Messages are visible only to the guest for this stay and authorized staff.")}</p></> : <p className="text-sm text-slate-500">{loading?t("Loading conversation…"):t("This stay has ended. The conversation is read-only.")}</p>}
    </form>
  </div>;
}
