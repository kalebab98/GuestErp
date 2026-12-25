import React, {useEffect,useState} from 'react';

// An unavailable external image must not make a service unusable.
export function CategoryPicture({src,className=''}:{src?:string;className?:string}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[src]);
  if(!src||failed)return null;
  return <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={className} onError={()=>setFailed(true)} />;
}
