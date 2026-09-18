import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';
const PROXY = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const b = await chromium.launch({ args:['--no-sandbox'], proxy: PROXY });
const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], viewport:{width:393,height:852}, deviceScaleFactor:1, hasTouch:true, isMobile:true, serviceWorkers:'block', ...(PROXY?{ignoreHTTPSErrors:true}:{}) });
const p = await ctx.newPage();
await installLiveApiShim(p); await skipFirstRun(p);
await p.goto('http://localhost:4173', { waitUntil:'domcontentloaded', timeout:45000 });
await p.waitForSelector('.feed-card', { timeout:30000 });
await p.waitForFunction(()=>!document.body.textContent.includes('loading more'),{timeout:45000}).catch(()=>{});
await p.waitForTimeout(2000);
await p.locator('button[aria-label="Switch to the grid"]').click();
await p.waitForTimeout(1200);
console.log('collectionFilter in storage:', await p.evaluate(()=>JSON.parse(localStorage.getItem('tonight:v2')).collectionFilter));
console.log('header reads:', (await p.locator('span',{hasText:/shows/}).first().innerText()).replace(/\s+/g,' ').trim());
console.log('\nhow each collection chip looks by default:');
console.log(await p.evaluate(()=>[...document.querySelectorAll('div[aria-label="Collections"] button')].map(b=>({
  text: b.innerText.replace(/\s+/g,' ').trim(), pressed: b.getAttribute('aria-pressed'),
  bg: getComputedStyle(b).backgroundColor, border: getComputedStyle(b).borderColor }))));
await p.screenshot({ path:'shots/27-default-grid.png' });
await b.close();
