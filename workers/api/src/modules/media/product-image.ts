import {MAX_IMAGE_BYTES,validatePrivateMedia} from "./private-media-candidate.js";

// Header and container validation, not a decoder or content-moderation service.
// Bound the decoded raster dimensions as well as the compressed upload.
export function validateProductImage(type:string,body:ArrayBuffer){
 const format=validatePrivateMedia("product_image",type,body);
 const b=new Uint8Array(body),v=new DataView(body);
 const ascii=(p:number,s:string)=>p+s.length<=b.length&&[...s].every((c,i)=>b[p+i]===c.charCodeAt(0));
 let width=0,height=0;
 if(type==="image/png"){width=v.getUint32(16);height=v.getUint32(20);}
 else if(type==="image/jpeg"){
  // Locate a supported SOF marker before the first scan, rejecting malformed segments.
  let p=2;
  while(p+4<=b.length){
   if(b[p++]!==255)throw Error("Invalid JPEG marker");
   while(p<b.length&&b[p]===255)p++;
   const m=b[p++]!;
   if(m===0xda||m===0xd9)break;
   if(m===0x01||m>=0xd0&&m<=0xd7)continue;
   if(p+2>b.length)throw Error("Invalid JPEG segment");
   const n=v.getUint16(p);
   if(n<2||p+n>b.length)throw Error("Invalid JPEG length");
   if([0xc0,0xc1,0xc2].includes(m)){
    if(n<8)throw Error("Invalid JPEG dimensions");
    height=v.getUint16(p+3);width=v.getUint16(p+5);break;
   }
   p+=n;
  }
 }else if(type==="image/webp"){
   if(ascii(12,"VP8X")&&b.length>=30){
    if(b[20]!&2)throw Error("Animated images unsupported");
    width=1+b[24]!+256*b[25]!+65536*b[26]!;
    height=1+b[27]!+256*b[28]!+65536*b[29]!;
   }else if(ascii(12,"VP8L")&&b.length>=25&&b[20]===0x2f){
    const bits=v.getUint32(21,true);width=1+(bits&0x3fff);height=1+((bits>>>14)&0x3fff);
   }else if(ascii(12,"VP8 ")&&b.length>=30&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a){
    width=v.getUint16(26,true)&0x3fff;height=v.getUint16(28,true)&0x3fff;
   }
 }
 if(width<1||height<1||width>4096||height>4096||width*height>12_000_000)throw Error("Image dimensions unsupported");
 return format;
}

export async function boundedProductImage(request:Request){
 const length=request.headers.get("Content-Length");
 if(length!==null&&(!/^\d+$/.test(length)||!Number.isSafeInteger(Number(length))||Number(length)>MAX_IMAGE_BYTES))
  throw Object.assign(Error("Too large"),{status:413});
 if(!request.body)throw Error("Empty body");
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let n=0;
 try{while(true){const r=await reader.read();if(r.done)break;n+=r.value.length;
  if(n>MAX_IMAGE_BYTES){await reader.cancel();throw Object.assign(Error("Too large"),{status:413});}parts.push(r.value);
 }}finally{reader.releaseLock();}
 if(!n||length!==null&&Number(length)!==n)throw Error("Invalid body size");
 const out=new Uint8Array(n);let p=0;for(const part of parts){out.set(part,p);p+=part.length;}
 return out.buffer;
}
