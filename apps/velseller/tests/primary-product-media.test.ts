import {expect,test} from "bun:test";
import {decodeProductMedia,validImageFile,verifiedMediaBlob,validImageMeta,mediaPath,MAX_IMAGE_BYTES,MAX_GALLERY_IMAGES} from "../src/lib/primary-product-media";
const id="1b5bd620-713a-44c9-927f-0cf99c1a97ed",asset="cb76edb7-47b3-4bee-8956-b1d27710ce03";
const wrap=(items:unknown)=>({success:true,data:{items}});
const item={id:asset,contentType:"image/png",sizeBytes:123,isPrimary:true};
test("strict owner gallery response: type, bytes, UUID, primary and cap",()=>{
 expect(decodeProductMedia(wrap([item]))).toEqual([item]);
 expect(decodeProductMedia(wrap([]))).toEqual([]);
 expect(decodeProductMedia(wrap([item,item]))).toBeNull();
 for(const delta of [{id:"../media"},{contentType:"image/svg+xml"},{sizeBytes:MAX_IMAGE_BYTES+1},{sizeBytes:0},{sizeBytes:"10"},{isPrimary:false}])expect(decodeProductMedia(wrap([{...item,...delta}]))).toBeNull();
 expect(decodeProductMedia(wrap(Array(MAX_GALLERY_IMAGES+1).fill(item)))).toBeNull();
 expect(decodeProductMedia({success:false,data:{items:[]}})).toBeNull();
});
test("file constraints and genuine image signature",async()=>{
 const png=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:"image/png"});
 expect(await validImageFile(png)).toBe(true);
 expect(await validImageFile(new Blob(["<svg/>"],{type:"image/png"}))).toBe(false);
 expect(await validImageFile(new Blob([new Uint8Array([255,216,255,100])],{type:"image/jpeg"}))).toBe(true);
 expect(await validImageFile(new Blob(["RIFFabcdWEBP"],{type:"image/webp"}))).toBe(true);
 expect(validImageMeta({type:"image/webp",size:MAX_IMAGE_BYTES})).toBe(true);
 expect(validImageMeta({type:"image/webp",size:MAX_IMAGE_BYTES+1})).toBe(false);
});
test("asset paths never accept externally controlled URL or storage key",()=>{
 expect(mediaPath(id)).toBe("/api/auth/provisional-seller/products/"+id+"/media");
 expect(mediaPath(id,asset,true)).toBe("/api/auth/provisional-seller/products/"+id+"/media/"+asset+"/primary");
 expect(()=>mediaPath(id,"https://evil.example")).toThrow();
 expect(()=>mediaPath("..",asset)).toThrow();
 expect(()=>mediaPath(id,undefined,true)).toThrow();
});

test("binary response matches metadata and refuses overflow or invalid signature",async()=>{const bytes=new Uint8Array([137,80,78,71,13,10,26,10]);const info={...item,contentType:"image/png" as const,sizeBytes:bytes.length};const response=(body:Uint8Array<ArrayBuffer>,type="image/png")=>new Response(body,{headers:{"Content-Type":type}});expect((await verifiedMediaBlob(response(bytes),info))?.size).toBe(8);expect(await verifiedMediaBlob(response(new Uint8Array([...bytes,0])),info)).toBeNull();expect(await verifiedMediaBlob(response(bytes,"image/jpeg"),info)).toBeNull();expect(await verifiedMediaBlob(response(bytes.slice(0,7)),info)).toBeNull();});
