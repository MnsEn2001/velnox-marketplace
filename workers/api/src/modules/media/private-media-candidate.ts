import type { IDatabaseClient } from "../../core/database/db-client.js";

export const MAX_IMAGE_BYTES=5*1024*1024, MAX_VIDEO_BYTES=12*1024*1024;
const MAX_OWNER_BYTES=50*1024*1024, MAX_OWNER_OBJECTS=25;
export const MEDIA_PURPOSES=["avatar","profile_cover","shop_logo","shop_cover","product_image","product_video"] as const;
export type PrivateMediaPurpose=typeof MEDIA_PURPOSES[number];
export type MediaActor={id:string;role:"customer"|"seller"};
type ContentType="image/jpeg"|"image/png"|"image/webp"|"video/mp4";
type Format={contentType:ContentType;extension:string;durationSeconds:number|null};
type PrivateRecord={id:string;owner_id:string;purpose:PrivateMediaPurpose;target_id:string;object_key:string;content_type:ContentType;size_bytes:number;duration_seconds:number|null;state:"pending"|"ready"|"failed"};
export type PrivateMediaMetadata={id:string;purpose:PrivateMediaPurpose;targetId:string;contentType:ContentType;sizeBytes:number;durationSeconds:number|null};
export interface PrivateBucket {
 put(key:string,body:ArrayBuffer,options:{httpMetadata:{contentType:string;cacheControl:string};customMetadata:{ownerId:string;assetId:string};onlyIf:{etagDoesNotMatch:string}}):Promise<unknown|null>;
 get(key:string):Promise<{body:ReadableStream<Uint8Array>;size:number}|null>;
 delete(key:string):Promise<void>;
}
class MediaError extends Error { constructor(message:string,public status:number){super(message);} }
function denied():never{throw new MediaError("Media not found or not permitted.",404);}
function bad(message:string):never{throw new MediaError(message,400);}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ascii=(b:Uint8Array,o:number,s:string)=>o>=0&&o+s.length<=b.length&&[...s].every((c,i)=>b[o+i]===c.charCodeAt(0));
const bytes=(b:Uint8Array,o:number,vals:number[])=>o>=0&&o+vals.length<=b.length&&vals.every((v,i)=>b[o+i]===v);
function u32(b:Uint8Array,o:number){return new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(o);}
function little32(b:Uint8Array,o:number){return new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(o,true);}
function boxes(b:Uint8Array,start:number,end:number) {
 const result:{type:string,start:number,end:number}[]=[];
 for(let p=start;p<end;){
  if(end-p<8||result.length>=2048)bad("Malformed MP4 container.");
  const size=u32(b,p);
  // Only bounded conventional 32-bit boxes: no ambiguous open-ended/wide boxes.
  if(size<8||size>end-p)bad("Malformed MP4 box.");
  result.push({type:String.fromCharCode(...b.slice(p+4,p+8)),start:p+8,end:p+size});p+=size;
 }
 return result;
}
function mp4Duration(b:Uint8Array):number {
 const top=boxes(b,0,b.length);
 if(top[0]?.type!=="ftyp"||top[0].end-top[0].start<8||
   !["isom","iso2","mp41","mp42","avc1","M4V "].some(x=>ascii(b,top[0].start,x)))bad("Unsupported MP4 brand.");
 const moovs=top.filter(x=>x.type==="moov"), data=top.filter(x=>x.type==="mdat");
 if(moovs.length!==1||!data.some(x=>x.end>x.start)||top.some(x=>x.type==="moof"))bad("Unsupported MP4 layout.");
 const children=boxes(b,moovs[0].start,moovs[0].end), mvhd=children.filter(x=>x.type==="mvhd");
 if(mvhd.length!==1||!children.some(x=>x.type==="trak"))bad("Missing MP4 movie header.");
 const h=mvhd[0], view=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(h.end-h.start<20)bad("Invalid movie header.");
 const v=b[h.start];let scale:number,duration:number;
 if(v===0){scale=u32(b,h.start+12);duration=u32(b,h.start+16);}
 else if(v===1&&h.end-h.start>=32){scale=u32(b,h.start+20);duration=Number(view.getBigUint64(h.start+24));}
 else bad("Unsupported movie header.");
 const seconds=duration/scale;
 if(!Number.isFinite(seconds)||seconds<=0||seconds>60)bad("Clip duration must not exceed 60 seconds.");
 return seconds;
}
/** Signature/container validation, not a decoder or malware/content moderation. */
export function validatePrivateMedia(purpose:PrivateMediaPurpose,declared:string,body:ArrayBuffer):Format{
 if(!(body instanceof ArrayBuffer)||!body.byteLength)bad("Empty media.");
 if(!MEDIA_PURPOSES.includes(purpose))bad("Unsupported purpose.");
 const video=purpose==="product_video",limit=video?MAX_VIDEO_BYTES:MAX_IMAGE_BYTES;
 if(body.byteLength>limit)throw new MediaError("Media exceeds maximum size.",413);
 const b=new Uint8Array(body);
 if(video){
  if(declared!=="video/mp4"||b.length<24||!ascii(b,4,"ftyp"))bad("Only MP4 clips accepted.");
  return {contentType:"video/mp4",extension:"mp4",durationSeconds:mp4Duration(b)};
 }
 if(declared==="image/jpeg"&&b.length>=8&&bytes(b,0,[0xff,0xd8,0xff])&&bytes(b,b.length-2,[0xff,0xd9]))return {contentType:declared,extension:"jpg",durationSeconds:null};
 if(declared==="image/png"&&b.length>=45&&bytes(b,0,[137,80,78,71,13,10,26,10])&&u32(b,8)===13&&ascii(b,12,"IHDR")&&u32(b,b.length-12)===0&&ascii(b,b.length-8,"IEND"))return {contentType:declared,extension:"png",durationSeconds:null};
 if(declared==="image/webp"&&b.length>=20&&ascii(b,0,"RIFF")&&little32(b,4)+8===b.length&&ascii(b,8,"WEBP")&&["VP8 ","VP8L","VP8X"].some(x=>ascii(b,12,x)))return {contentType:declared,extension:"webp",durationSeconds:null};
 bad("Image signature and allowed MIME do not match.");
}
const eligible=(purpose:PrivateMediaPurpose)=>purpose==="avatar"||purpose==="profile_cover";
function validateInput(actor:MediaActor,purpose:PrivateMediaPurpose,target:string){
 if(!uuid.test(actor.id)||!uuid.test(target)||!MEDIA_PURPOSES.includes(purpose)||!["customer","seller"].includes(actor.role))denied();
 if(eligible(purpose)){if(actor.id!==target)denied();}
 else if(actor.role!=="seller")denied();
}
async function authorize(tx:IDatabaseClient,actor:MediaActor,purpose:PrivateMediaPurpose,target:string){
 validateInput(actor,purpose,target);
 // Serializes quota reservations and prevents role/status drift during metadata mutations.
 const user=await tx.query<{id:string}>("SELECT id FROM users WHERE id=$1 AND role=$2 AND status='active' FOR UPDATE",[actor.id,actor.role]);
 if(user.rows.length!==1)denied();
 if(eligible(purpose))return;
 const product=purpose==="product_image"||purpose==="product_video";
 const result=await tx.query<{id:string}>(product
  ? "SELECT p.id FROM products p JOIN shops h ON h.id=p.shop_id JOIN sellers s ON s.id=h.seller_id WHERE p.id=$2 AND s.user_id=$1 AND s.verification_status='verified' AND h.status='active' AND p.status='draft' FOR SHARE OF p,h,s"
  : "SELECT h.id FROM shops h JOIN sellers s ON s.id=h.seller_id WHERE h.id=$2 AND s.user_id=$1 AND s.verification_status='verified' AND h.status='active' FOR SHARE OF h,s",
   [actor.id,target]);
 if(result.rows.length!==1)denied();
}
const metadata=(r:PrivateRecord):PrivateMediaMetadata=>({id:r.id,purpose:r.purpose,targetId:r.target_id,contentType:r.content_type,sizeBytes:r.size_bytes,durationSeconds:r.duration_seconds});
/** Local candidate. No route or public URL; call only after validated portal/session identity. */
export class PrivateMediaCandidate {
 constructor(private db:IDatabaseClient,private bucket:PrivateBucket){}
 async upload(actor:MediaActor,input:{purpose:PrivateMediaPurpose;targetId:string;contentType:string;body:ArrayBuffer}):Promise<PrivateMediaMetadata>{
  validateInput(actor,input.purpose,input.targetId);
  // Copy bounded bytes so caller cannot mutate file after validation.
  const format=validatePrivateMedia(input.purpose,input.contentType,input.body),body=input.body.slice(0);
  const id=crypto.randomUUID(),key=`private/v1/${actor.id}/${id}.${format.extension}`;
  const r=await this.db.transaction(async tx=>{
   await authorize(tx,actor,input.purpose,input.targetId);
   const quota=await tx.query<{n:string;bytes:string}>("SELECT count(*) AS n, COALESCE(sum(size_bytes),0) AS bytes FROM owned_private_media WHERE owner_id=$1 AND state IN ('pending','ready','failed')",[actor.id]);
   if(Number(quota.rows[0]?.n)>=MAX_OWNER_OBJECTS||Number(quota.rows[0]?.bytes)+body.byteLength>MAX_OWNER_BYTES)throw new MediaError("Private media quota exceeded.",429);
   const out=await tx.query<PrivateRecord>("INSERT INTO owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes,duration_seconds) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
    [id,actor.id,input.purpose,input.targetId,key,format.contentType,body.byteLength,format.durationSeconds]);
   if(out.rows.length!==1)throw new MediaError("Media reservation failed.",503);
   return out.rows[0];
  });
  let putAccepted=false;
  try{
   const put=await this.bucket.put(key,body,{httpMetadata:{contentType:format.contentType,cacheControl:"private, no-store"},customMetadata:{ownerId:actor.id,assetId:id},onlyIf:{etagDoesNotMatch:"*"}});
   if(!put)throw new MediaError("Private object write rejected.",503);
   putAccepted=true;
   const ready=await this.db.transaction(async tx=>{
    await authorize(tx,actor,input.purpose,input.targetId);
    const changed=await tx.query<PrivateRecord>("UPDATE owned_private_media SET state='ready' WHERE id=$1 AND owner_id=$2 AND state='pending' RETURNING *",[id,actor.id]);
    if(changed.rows.length!==1)throw new MediaError("Media finalization failed.",503);
    return changed.rows[0];
   });
   return metadata(ready);
  }catch{
   // A DB response can fail after commit; never delete a potentially ready object.
   // Failed reservations remain charged to quota until operator verifies cleanup.
   try{
    const failed=await this.db.query<{id:string}>("UPDATE owned_private_media SET state='failed' WHERE id=$1 AND owner_id=$2 AND state='pending' RETURNING id",[r.id,actor.id]);
    if(failed.rows.length===1&&putAccepted)await this.bucket.delete(key);
   }catch{/* Unknown outcome remains private and requires reconciliation. */}
   throw new MediaError("Private upload could not be completed.",503);
  }
 }
 async read(actor:MediaActor,id:string):Promise<{metadata:PrivateMediaMetadata;body:ReadableStream<Uint8Array>} >{
  if(!uuid.test(id))denied();
  const r=await this.db.transaction(async tx=>{
   const selected=await tx.query<PrivateRecord>("SELECT * FROM owned_private_media WHERE id=$1 AND owner_id=$2 AND state='ready'",[id,actor.id]);
   if(selected.rows.length!==1)denied();
   const row=selected.rows[0];await authorize(tx,actor,row.purpose,row.target_id);return row;
  });
  const extension=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","video/mp4":"mp4"} as const)[r.content_type];
  if(r.object_key!==`private/v1/${actor.id}/${id}.${extension}`)denied();
  const obj=await this.bucket.get(r.object_key);
  if(!obj||obj.size!==r.size_bytes)throw new MediaError("Private media unavailable.",503);
  return {metadata:metadata(r),body:obj.body};
 }
}
