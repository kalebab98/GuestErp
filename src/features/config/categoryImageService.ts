import { isDemoMode, supabase } from '@/lib/supabase';

const allowed = ['image/jpeg','image/png','image/webp'];
export function validateCategoryImageUrl(value:string) {
  const url=value.trim();
  if(!url)return '';
  if(isDemoMode && /^data:image\/(jpeg|png|webp);base64,/.test(url))return url;
  try { const parsed=new URL(url); if(parsed.protocol==='https:' && !parsed.username && !parsed.password)return parsed.href; }
  catch { /* show friendly validation below */ }
  throw new Error('Enter a valid HTTPS image URL, or upload a JPG, PNG or WebP photo.');
}
export async function uploadCategoryImage(code:string,file:File):Promise<string> {
  if(!allowed.includes(file.type))throw new Error('Choose a JPG, PNG or WebP photo.');
  if(file.size>2*1024*1024)throw new Error('Choose a photo smaller than 2 MB.');
  if(isDemoMode)return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Could not read the photo.'));reader.readAsDataURL(file);
  });
  const ext=file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp';
  const path=`${code}/${crypto.randomUUID()}.${ext}`;
  const bucket=supabase.storage.from('guestcare-category-images');
  const {error}=await bucket.upload(path,file,{contentType:file.type,upsert:false,cacheControl:'31536000'});
  if(error)throw new Error(error.message);
  return bucket.getPublicUrl(path).data.publicUrl;
}
