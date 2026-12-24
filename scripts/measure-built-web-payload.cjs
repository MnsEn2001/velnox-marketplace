const fs=require('node:fs/promises'),path=require('node:path'),z=require('node:zlib');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
// Usage: PERF_CATEGORIES_FIXTURE=<public JSON snapshot> PERF_CATALOG_FIXTURE=<public JSON snapshot> node scripts/measure-built-web-payload.cjs apps/velshop/dist
const cats=require(path.resolve(process.env.PERF_CATEGORIES_FIXTURE)),products=require(path.resolve(process.env.PERF_CATALOG_FIXTURE)),base=path.resolve(process.argv[2]),origin='https://velshop.pages.dev';
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});try{
const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
const assets=new Map();
await ctx.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());const json=(data,status=200)=>route.fulfill({status,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'},json:data});
if(u.pathname.startsWith('/api/')){if(u.pathname.includes('/categories'))return json(cats);if(u.pathname.includes('/products/catalog'))return json(products);return json({success:false,error:{code:'UNAUTHORIZED'}},u.pathname.includes('/auth/')?401:404);}
if(u.origin!==origin)return route.abort();
let f=path.resolve(base,'.'+decodeURIComponent(u.pathname));if(f!==base&&!f.startsWith(base+'/'))return route.abort();
if(!(await fs.stat(f).catch(()=>null))?.isFile())f=path.join(base,'index.html');const body=await fs.readFile(f),ext=path.extname(f);
if(ext==='.js'||ext==='.css')assets.set(path.basename(f),{raw:body.length,gzip:z.gzipSync(body).length});
const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'}[ext]||'application/octet-stream';return route.fulfill({body,contentType:type});});
const page=await ctx.newPage();await page.goto(origin+'/');await page.waitForFunction(()=>document.body.innerText.includes('ตลาด')||document.body.innerText.includes('Market'),{timeout:10000});await page.waitForTimeout(1000);
const sum=()=>({files:assets.size,raw:[...assets.values()].reduce((s,x)=>s+x.raw,0),gzip:[...assets.values()].reduce((s,x)=>s+x.gzip,0),big:[...assets.entries()].sort((a,b)=>b[1].raw-a[1].raw).slice(0,8)});
console.log('HOME',JSON.stringify(sum()));assets.clear();
await page.goto(origin+'/products');await page.waitForTimeout(1400);console.log('MARKET',JSON.stringify(sum()));
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
