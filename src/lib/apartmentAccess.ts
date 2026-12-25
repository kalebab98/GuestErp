// A printed unit URL is public. Four-digit PINs are exchanged server-side for
// high-entropy session tokens; never derive bearer tokens from short PINs.
import { isDemoMode, supabase } from './supabase';
import { tokenService } from './tokenService';

const DEMO_KEY = 'guestcare_demo_short_stay_access_v2';
const demoPending = new Map<string, Promise<string>>();
type DemoCode = {reservationId:string;code:string;token:string;failures:number};

export function normalizeApartmentUnit(unit: string | null | undefined): string | null {
  const value = unit?.trim().toUpperCase() || '';
  return /^[A-Z0-9-]{1,24}$/.test(value) ? value : null;
}
export function apartmentPortalUrl(unit: string, origin: string): string {
  const normalized = normalizeApartmentUnit(unit);
  if (!normalized) throw new Error('Invalid apartment number.');
  return `${origin.replace(/\/$/, '')}/portal?unit=${encodeURIComponent(normalized)}`;
}
export function normalizeStayAccessCode(code:string) { return code.trim(); }
export function formatStayAccessCode(code:string) {return normalizeStayAccessCode(code);}
function demoCode(unit:string):DemoCode|null {
  try{return JSON.parse(localStorage.getItem(`${DEMO_KEY}:${unit}`)||'null');}catch{return null;}
}
function generateDemoCode(previous?:string) {
  const used=new Set<string>();
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i);
    if(k?.startsWith(DEMO_KEY+':')){const record=demoCode(k.slice(DEMO_KEY.length+1));if(record)used.add(record.code);}
  }
  if(previous)used.add(previous);
  for(let i=0;i<100;i++){
    const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%10000).padStart(4,'0');
    if(!used.has(code))return code;
  }
  throw new Error('Could not generate a distinct demo PIN.');
}
export async function exchangeStayAccessCode(unit:string,code:string):Promise<string>{
  const normalized=normalizeApartmentUnit(unit);
  const pin=normalizeStayAccessCode(code);
  if(!normalized||!/^\d{4}$/.test(pin))throw new Error('Enter the four-digit code provided by reception.');
  if(!isDemoMode){
    const {data,error}=await supabase.rpc('guest_exchange_short_code',{unit_code:normalized,pin});
    if(error)throw new Error(error.message);
    if(!data?.ok||typeof data.token!=='string')throw new Error(data?.message||'Invalid or expired stay code.');
    return data.token;
  }
  const record=demoCode(normalized);
  if(!record)throw new Error('Invalid or expired stay code.');
  if(record.failures>=5)throw new Error('Too many attempts. Ask reception to reset your stay code.');
  if(record.code!==pin){
    record.failures++;
    localStorage.setItem(`${DEMO_KEY}:${normalized}`,JSON.stringify(record));
    throw new Error(record.failures>=5?'Too many attempts. Ask reception to reset your stay code.':'Incorrect stay code. Check the code from reception.');
  }
  record.failures=0;localStorage.setItem(`${DEMO_KEY}:${normalized}`,JSON.stringify(record));
  return record.token;
}
export async function getStaffStayAccessCode(unit:string,reservationId:string,rotate=false):Promise<string|null>{
  const normalized=normalizeApartmentUnit(unit);
  if(!normalized)throw new Error('Invalid apartment number.');
  if(!isDemoMode){
    const {data,error}=await supabase.rpc('staff_unit_short_access_code',{unit_code:normalized,expected_reservation_ref:reservationId,rotate_code:rotate});
    if(error)throw new Error(error.message);
    return typeof data==='string'?data:null;
  }
  const existing=demoCode(normalized);
  if(!rotate&&existing?.reservationId===reservationId)return existing.code;
  const pendingKey=`${normalized}:${reservationId}`;
  const pending=demoPending.get(pendingKey);
  if(pending&&!rotate)return pending;
  const issue=(async()=>{
    if(pending)await pending;
    if(rotate)await tokenService.revokeAllForReservation(reservationId,'Stay access code reset');
    const code=generateDemoCode(demoCode(normalized)?.code);
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    await tokenService.createPortalSession(reservationId,2,token);
    localStorage.setItem(`${DEMO_KEY}:${normalized}`,JSON.stringify({reservationId,code,token,failures:0}));
    return code;
  })();
  demoPending.set(pendingKey,issue);
  try{return await issue;}finally{if(demoPending.get(pendingKey)===issue)demoPending.delete(pendingKey);}
}
