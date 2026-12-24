import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';
const S='/tmp/claude-0/s/524683312627/scratchpad/sh/';
const b=await chromium.launch({args:['--no-sandbox']});
const c=await b.newContext({...devices['iPhone 13 Pro'],viewport:{width:393,height:760},deviceScaleFactor:1,serviceWorkers:'block'});
const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.route(u=>u.protocol==='https:',async r=>{if(r.request().resourceType()!=='image')return r.abort();try{const x=await fetch(r.request().url(),{headers:{accept:'image/webp,image/*'}});await r.fulfill({status:x.status,contentType:x.headers.get('content-type')||'image/jpeg',body:Buffer.from(await x.arrayBuffer())})}catch{await r.abort()}});
await installLiveApiShim(p);await skipFirstRun(p,{profile:'together'});
await p.goto('http://localhost:4173');await p.waitForSelector('.feed-card');await p.waitForTimeout(2500);
await p.locator('.feed-rail button').nth(2).click();await p.waitForTimeout(700);await p.screenshot({path:S+'pill.png'});
await p.locator('nav button',{hasText:'News'}).click();await p.waitForSelector('[data-goss]');await p.waitForTimeout(4500);
for(let i=0;i<5;i++){await p.screenshot({path:S+`g${i}.png`});await p.mouse.wheel(0,640);await p.waitForTimeout(1300)}
await p.evaluate(()=>scrollTo(0,0));await p.locator('button[aria-pressed]',{hasText:'Buzz'}).click();await p.waitForTimeout(2000);await p.mouse.wheel(0,300);await p.waitForTimeout(1200);await p.screenshot({path:S+'g5.png'});
await p.locator('button[aria-pressed]',{hasText:'Heard it'}).click();await p.waitForTimeout(1500);await p.screenshot({path:S+'g6.png'});
await b.close();
