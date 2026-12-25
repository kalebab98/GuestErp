import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {ImageOff,X,ZoomIn} from 'lucide-react';
import {isDemoMode,supabase} from '@/lib/supabase';
import {RequestAttachment} from '@/types/guestcare';

export function RequestPhoto({attachment,staff=false}:{attachment:RequestAttachment;staff?:boolean}){
  const {t} = useGuestLanguage();
  const [src,setSrc]=useState('');
  const [failed,setFailed]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    let active=true;
    setSrc('');setFailed(false);
    async function load(){
      try{
        if(isDemoMode){
          if(/^data:image\/jpeg;base64,/.test(attachment.filePath)||attachment.filePath.startsWith('https://')){if(active)setSrc(attachment.filePath);return;}
          throw new Error('Photo unavailable');
        }
        if(attachment.filePath.startsWith('db-photo:')){
          const {data,error}=staff?await supabase.rpc('staff_request_photo',{photo_id:attachment.id}):await supabase.rpc('guest_request_photo',{token:sessionStorage.getItem('guestcare_token'),photo_id:attachment.id});
          if(error||!data)throw new Error('Photo unavailable');
          if(active)setSrc(data as string);
          return;
        }
        if(staff){
          const {data,error}=await supabase.storage.from('guestcare-attachments').createSignedUrl(attachment.filePath,300);
          if(error||!data?.signedUrl)throw new Error('Photo unavailable');
          if(active)setSrc(data.signedUrl);return;
        }
        throw new Error('Photo unavailable');
      }catch{if(active)setFailed(true);}
    }
    void load();
    return()=>{active=false;};
  },[attachment.id,attachment.filePath,staff]);
  useEffect(()=>{
    if(!open)return;
    const handle=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};
    window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle);
  },[open]);
  return <>
    {src&&!failed?<button type="button" onClick={()=>setOpen(true)} aria-label={`View photo ${attachment.fileName}`} className="relative h-24 w-24 rounded-xl border border-slate-200 overflow-hidden bg-slate-100 group"><img src={src} alt={attachment.fileName} onError={()=>setFailed(true)} className="w-full h-full object-cover"/><span className="absolute bottom-1 right-1 rounded-full bg-slate-900/65 text-white p-1"><ZoomIn className="h-3.5 w-3.5"/></span></button>:<div className="h-24 w-24 rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1 text-slate-500 text-[10px] text-center"><ImageOff className="h-5 w-5"/>{failed?t("Photo unavailable"):t("Loading photo…")}</div>}
    {open&&src&&createPortal(<div className="fixed inset-0 z-[80] bg-black/85 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={attachment.fileName} onClick={()=>setOpen(false)}><div className="max-w-5xl max-h-[90dvh] w-full flex flex-col gap-3" onClick={e=>e.stopPropagation()}><div className="flex items-center justify-between text-white gap-2"><p className="text-sm font-semibold truncate">{attachment.fileName}</p><button type="button" autoFocus onClick={()=>setOpen(false)} aria-label={t("Close photo")} className="p-2 rounded-full bg-white/15 hover:bg-white/25"><X className="h-5 w-5"/></button></div><img src={src} alt={attachment.fileName} className="max-h-[78dvh] object-contain rounded-xl w-full"/></div></div>,document.body)}
  </>;
}
