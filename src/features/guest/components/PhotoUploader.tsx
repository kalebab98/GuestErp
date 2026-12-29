import { useGuestLanguage } from '@/features/guest/i18n/GuestLanguage';
import React,{useRef,useState} from 'react';
import {Camera,X,ImagePlus} from 'lucide-react';

export interface UploadedFile {
  fileName:string;
  filePath:string;
  fileSize:number;
  mimeType:string;
  previewUrl:string;
}

async function compressPhoto(file:File):Promise<UploadedFile>{
  if(!file.type.startsWith('image/'))throw new Error('Choose an image file.');
  if(file.size>20*1024*1024)throw new Error('Choose an image under 20 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const photo=new Image();photo.onload=()=>resolve(photo);photo.onerror=()=>reject(new Error('Could not read this image. Choose a JPG or PNG.'));photo.src=url;
    });
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Photo processing is unavailable in this browser.');
    for(const max of [1200,950,720,540]){
      const ratio=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
      for(const quality of [0.85,0.7,0.55,0.4]){
        const data=canvas.toDataURL('image/jpeg',quality);
        const size=Math.ceil((data.length-23)*3/4);
        if(data.startsWith('data:image/jpeg;base64,')&&size<=295000){
          return {fileName:file.name.replace(/\.[^.]+$/,'')+'.jpg',filePath:data,fileSize:size,mimeType:'image/jpeg',previewUrl:data};
        }
      }
    }
    throw new Error('This photo is too large to compress. Try a smaller image.');
  }finally{URL.revokeObjectURL(url);}
}
interface PhotoUploaderProps {files:UploadedFile[];onFilesChange:(files:UploadedFile[])=>void;maxFiles?:number;disabled?:boolean;onProcessingChange?:(processing:boolean)=>void;}
export const PhotoUploader:React.FC<PhotoUploaderProps>=({files,onFilesChange,maxFiles=2,disabled,onProcessingChange})=>{
  const {t} = useGuestLanguage();
  const input=useRef<HTMLInputElement>(null);
  const camera=useRef<HTMLInputElement>(null);
  const [processing,setProcessing]=useState(false);
  const [error,setError]=useState('');
  async function select(e:React.ChangeEvent<HTMLInputElement>){
    const selected=Array.from(e.target.files||[]);
    e.target.value='';
    if(!selected.length||processing||disabled)return;
    setProcessing(true);onProcessingChange?.(true);setError('');
    const next=[...files];
    try{
      for(const file of selected.slice(0,maxFiles-files.length)){
        try{next.push(await compressPhoto(file));}catch(e){setError(e instanceof Error?e.message:'Could not process image.');}
      }
      onFilesChange(next);
    }finally{setProcessing(false);onProcessingChange?.(false);}
  }
  return <div className="space-y-2 text-left">
    <label className="block text-sm font-semibold text-slate-700">{t("Attach photos (optional)")}</label>
    <p className="text-xs text-slate-500">{t("Add up to {count} photos of the issue. Photos are compressed and visible only to your stay and authorized staff.", {count:maxFiles})}</p>
    {files.length>0&&<div className="flex flex-wrap gap-2.5">{files.map((file,i)=><div key={i} className="relative h-24 w-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-100"><img src={file.previewUrl} alt={file.fileName} className="h-full w-full object-cover"/><button type="button" disabled={disabled||processing} aria-label={`Remove photo ${i+1}`} onClick={()=>onFilesChange(files.filter((_,j)=>j!==i))} className="absolute top-1 right-1 rounded-full bg-slate-900/80 p-1.5 text-white"><X className="w-3.5 h-3.5"/></button></div>)}</div>}
    <input ref={input} type="file" accept="image/*" multiple aria-label={t("Attach request photos")} onChange={select} className="sr-only" disabled={disabled||processing}/>
    <input ref={camera} type="file" accept="image/*" capture="environment" aria-label={t("Take request photo")} onChange={select} className="sr-only" disabled={disabled||processing}/>
    {files.length<maxFiles&&<div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={disabled||processing} onClick={()=>input.current?.click()} className="guest-touch-target flex flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs font-semibold text-[#0F4C40] hover:bg-[#ECF5F2] disabled:opacity-50"><ImagePlus className="h-4 w-4"/> {t("Choose photos")}</button>
      <button type="button" disabled={disabled||processing} onClick={()=>camera.current?.click()} className="guest-touch-target flex flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs font-semibold text-[#0F4C40] hover:bg-[#ECF5F2] disabled:opacity-50"><Camera className="h-4 w-4"/> {t("Take photo")}</button>
    </div>}
    {processing&&<p role="status" className="text-xs text-[#0F4C40]">{t("Preparing photos…")}</p>}
    {error&&<p role="alert" className="text-xs text-rose-700">{error}</p>}
  </div>;
};
