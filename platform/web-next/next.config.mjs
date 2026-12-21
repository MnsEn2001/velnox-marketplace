import {fileURLToPath} from "node:url";
const valid=new Set(["shop","seller","center"]);
const role=process.env.VELNOX_PORTAL ?? "shop";
if(!valid.has(role)) throw new Error("VELNOX_PORTAL must be shop, seller, or center");
export default {output:"export",trailingSlash:true,turbopack:{root:fileURLToPath(new URL(".",import.meta.url))},images:{unoptimized:true},poweredByHeader:false};
