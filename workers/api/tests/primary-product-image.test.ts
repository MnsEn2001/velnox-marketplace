import {test,expect} from "bun:test";
import {boundedProductImage,validateProductImage} from "../src/modules/media/product-image";
const decode=(s:string)=>Uint8Array.from(Buffer.from(s,"base64"));
const png=decode("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGMMqFjAwMDAwMDAxAADABk8AWwyUid+AAAAAElFTkSuQmCC");
const webp=decode("UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoDAAIAAUAmJZACdLoAA5gA/ueL/9wZn1djh+6Ni62icAAA");
const jpeg=decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwChRRRXsHln/9k=");
test("real PNG/JPEG/WebP headers and bounded dimensions; reject disguised, huge or malformed",()=>{
 for(const [mime,data] of [["image/png",png],["image/webp",webp],["image/jpeg",jpeg]] as const)expect(validateProductImage(mime,data.buffer).contentType).toBe(mime);
 expect(()=>validateProductImage("image/jpeg",png.buffer)).toThrow();
 expect(()=>validateProductImage("image/svg+xml",png.buffer)).toThrow();
 const big=png.slice();new DataView(big.buffer).setUint32(16,65536);expect(()=>validateProductImage("image/png",big.buffer)).toThrow();
 const bad=webp.slice();bad[23]=0;expect(()=>validateProductImage("image/webp",bad.buffer)).toThrow();
});
test("bounded body checks real length even with absent or misleading Content-Length",async()=>{
 const make=(data:BodyInit,headers?:HeadersInit)=>new Request("https://fixture.invalid",{method:"POST",body:data,headers,duplex:"half"} as RequestInit);
 expect(new Uint8Array(await boundedProductImage(make(png as BodyInit)))).toEqual(png);
 await expect(boundedProductImage(make(png as BodyInit,{"Content-Length":"1"}))).rejects.toThrow();
 await expect(boundedProductImage(make(new Uint8Array(5242881) as BodyInit))).rejects.toMatchObject({status:413});
});
