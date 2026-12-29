import { isDemoMode, supabase } from '@/lib/supabase';
import { PortalSession } from '@/types/guestcare';
import { mockPMSAdapter } from '@/features/pms/mockAdapter';
import { tokenService } from '@/lib/tokenService';
import { hasMessages } from './staffInbox';

export interface StayMessage {
  id: string;
  reservation_ref: string;
  apartment_ref: string;
  guest_name: string;
  author_type: 'guest' | 'staff';
  author_name: string;
  content: string;
  created_at: string;
  staff_read_at?: string | null;
}

export interface StayThread {
  reservation_ref: string;
  apartment_ref: string;
  guest_name: string;
  active: boolean;
  last_message?: string;
  last_author?: 'guest' | 'staff';
  last_at?: string;
  unread_count: number;
}

const KEY = 'guestcare_demo_stay_messages_v1';
function demoRows(): StayMessage[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
function storeDemo(rows: StayMessage[]) { localStorage.setItem(KEY, JSON.stringify(rows)); }
function demoMessages(ref: string) { return demoRows().filter(m => m.reservation_ref === ref).slice(-300); }
function token() {
  const value = sessionStorage.getItem('guestcare_token');
  if (!value) throw new Error('Your stay access has expired. Open the guest portal again.');
  return value;
}
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const {data,error} = await supabase.rpc(name,args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const stayMessagingService = {
  async guestMessages(session: PortalSession) {
    return isDemoMode ? demoMessages(session.reservationRef) : rpc<StayMessage[]>('guest_stay_messages',{ token: token() });
  },
  async sendGuest(session: PortalSession, content: string) {
    if (!isDemoMode) return rpc<StayMessage>('guest_send_stay_message',{token:token(),message_text:content});
    const m: StayMessage = {id:crypto.randomUUID(),reservation_ref:session.reservationRef,apartment_ref:session.apartmentRef,guest_name:session.guestName,author_type:'guest',author_name:session.guestName,content,created_at:new Date().toISOString()};
    storeDemo([...demoRows(),m]); return m;
  },
  async staffThreads(): Promise<StayThread[]> {
    if (!isDemoMode) return (await rpc<StayThread[]>('staff_stay_threads')).filter(hasMessages);
    const rows = demoRows();
    const active = (await mockPMSAdapter.listActiveReservations()).filter(r => new Date(r.checkInDate).getTime()<=Date.now() && new Date(r.checkOutDate).getTime()>Date.now());
    const threads = new Map<string,StayThread>();
    rows.forEach(m => threads.set(m.reservation_ref,{reservation_ref:m.reservation_ref,apartment_ref:m.apartment_ref,guest_name:m.guest_name,active:false,last_message:m.content,last_author:m.author_type,last_at:m.created_at,unread_count:0}));
    active.forEach(r => threads.set(r.id,{...threads.get(r.id),reservation_ref:r.id,apartment_ref:r.apartment.unitNumber+' - '+r.apartment.name,guest_name:r.primaryGuest.fullName,active:true,unread_count:0}));
    for(const s of await tokenService.listDemoQrSessions())threads.set(s.reservationRef,{...threads.get(s.reservationRef),reservation_ref:s.reservationRef,apartment_ref:s.apartmentRef,guest_name:s.guestName,active:true,unread_count:0});
    rows.forEach(m => {if(m.author_type==='guest'&&!m.staff_read_at) threads.get(m.reservation_ref)!.unread_count++;});
    return [...threads.values()].filter(hasMessages).sort((a,b)=>Number(b.active)-Number(a.active)||b.unread_count-a.unread_count||(b.last_at||'').localeCompare(a.last_at||''));
  },
  async staffMessages(ref: string) { return isDemoMode ? demoMessages(ref) : rpc<StayMessage[]>('staff_stay_messages',{stay_ref:ref}); },
  async markRead(ref:string, through:string) {
    if (!isDemoMode) {await rpc('staff_mark_stay_messages_read',{stay_ref:ref,through_at:through});return;}
    storeDemo(demoRows().map(m=>m.reservation_ref===ref && m.author_type==='guest' && m.created_at<=through ? {...m,staff_read_at:m.staff_read_at||new Date().toISOString()} : m));
  },
  async sendStaff(thread:StayThread,content:string) {
    if (!isDemoMode) return rpc<StayMessage>('staff_send_stay_message',{stay_ref:thread.reservation_ref,message_text:content});
    if (!thread.active) throw new Error('This stay is no longer active.');
    const m: StayMessage = {id:crypto.randomUUID(),reservation_ref:thread.reservation_ref,apartment_ref:thread.apartment_ref,guest_name:thread.guest_name,author_type:'staff',author_name:'Front Desk',content,created_at:new Date().toISOString()};
    storeDemo([...demoRows(),m]); return m;
  }
};
