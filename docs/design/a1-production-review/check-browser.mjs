// Uses an existing Playwright/Chrome installation. No application dependencies are added.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const here=path.dirname(fileURLToPath(import.meta.url));
const origin=process.env.PFB_REVIEW_ORIGIN??'http://127.0.0.1:4338';
const modulePath=process.env.PFB_PLAYWRIGHT_PATH;
const {chromium}=modulePath?await import(pathToFileURL(modulePath)):await import('playwright');
const browser=await chromium.launch({headless:true,...(process.env.PFB_CHROMIUM_PATH?{executablePath:process.env.PFB_CHROMIUM_PATH}:{channel:'chrome'})});
const baseline=JSON.parse(await readFile(path.join(here,'evidence/page-baseline.json'),'utf8'));
const screenshots=path.join(here,'screenshots');await mkdir(screenshots,{recursive:true});
const selected=new Set(['/','/painting-basics/','/home-painting/','/furniture-projects/','/canvas-painting/','/fun-projects/','/supplies-tools/','/apply-paint/','/limited-palette-still-life/','/leaf-and-botanical-silhouette-painting/','/pumpkin-painting-for-beginners/','/how-to-paint-a-room/','/articles/','/painting-basics/plan-prepare/','/contact/']);
const results=[];
await Promise.all([1440,768,390,320].map(async width=>{
  const page=await browser.newPage({viewport:{width,height:width<500?844:1000}});
  const scriptErrors=[];page.on('pageerror',e=>scriptErrors.push(e.message));
  for(const file of Object.keys(baseline.pages)){
    const route=file==='index.html'?'/':file.endsWith('/index.html')?'/'+file.slice(0,-10):'/'+file;
    const response=await page.goto(origin+route,{waitUntil:'networkidle'});
    await page.evaluate(async()=>{document.querySelectorAll('img').forEach(i=>i.loading='eager');await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));await document.fonts.ready;});
    const audit=await page.evaluate(()=>{
      const visible=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
      const rgba=s=>(s.match(/[\d.]+/g)??[]).map(Number);
      const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const background=el=>{if(!el)return[255,255,255];const c=rgba(getComputedStyle(el).backgroundColor),a=c[3]??1;if(a>=1)return c.slice(0,3);return background(el.parentElement).map((v,i)=>v*(1-a)+c[i]*a);};
      const contrastFailures=[],warmBackgrounds=[];
      const elements=[...document.querySelectorAll('body *')].filter(el=>!el.closest('astro-dev-toolbar')&&visible(el));
      for(const el of elements){
        const s=getComputedStyle(el);
        if(!el.closest('.swatch,.variation-swatches')){
          const[r,g,b,a=1]=rgba(s.backgroundColor);
          if(a>0&&((r>220&&g>200&&b>160&&r-b>12&&Math.abs(r-g)<25)||(r>170&&r-g>18&&b-g>6)))warmBackgrounds.push({element:el.tagName+'.'+el.className,color:s.backgroundColor});
        }
        if(el.closest('[aria-hidden="true"]')||![...el.childNodes].some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()))continue;
        const fg=rgba(s.color),bg=background(el),[low,high]=[lum(fg),lum(bg)].sort((a,b)=>a-b),ratio=(high+.05)/(low+.05);
        const large=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&parseInt(s.fontWeight)>=700);
        if(ratio<(large?3:4.5)-.01)contrastFailures.push({element:el.tagName+'.'+el.className,text:el.textContent.trim().slice(0,85),foreground:s.color,background:bg,ratio});
      }
      const overflow=document.documentElement.scrollWidth>innerWidth;
      const overflowElements=overflow?elements.filter(el=>{const r=el.getBoundingClientRect();return r.right>innerWidth+1||r.left< -1}).slice(0,12).map(el=>({element:el.tagName+'.'+el.className,rect:el.getBoundingClientRect().toJSON()})):[];
      return {overflow,documentWidth:document.documentElement.scrollWidth,overflowElements,contrastFailures,warmBackgrounds,missingImages:[...document.images].filter(i=>!i.naturalWidth).map(i=>i.src),h1Count:document.querySelectorAll('h1').length,headingFont:getComputedStyle(document.querySelector('h1')).fontFamily,stages:document.querySelectorAll('.tutorial-step').length,prototypeUI:!!document.querySelector('.preview-bar,[aria-label="Switch design concept"]')};
    });
    results.push({route,width,status:response.status(),scriptErrors:[...scriptErrors],...audit});scriptErrors.length=0;
    if(((width===1440||width===390)&&selected.has(route))||(width===768&&route==='/pumpkin-painting-for-beginners/')){
      const name=route==='/'?'home':route.replaceAll('/','_').slice(1,-1);
      await page.screenshot({path:path.join(screenshots,`${name}-${width}.jpg`),type:'jpeg',quality:80,fullPage:true,style:'astro-dev-toolbar{display:none!important}'});
    }
    console.log(width,route,audit.overflow?'OVERFLOW':'',audit.contrastFailures.length?'CONTRAST':'',audit.warmBackgrounds.length?'WARM':'');
  }
  await page.close();
}));
await writeFile(path.join(here,'evidence/responsive.json'),JSON.stringify(results,null,2));

const interactions=[];
for(const width of [1440,1024,832,820,768,620,390,320]){
  const p=await browser.newPage({viewport:{width,height:1000}});
  await p.goto(origin,{waitUntil:'networkidle'});
  if(width<1181){
    await p.locator('.nav-shell summary').click();assert.equal(await p.locator('[data-mobile-navigation] a:visible').count(),8);
    const rect=await p.locator('[data-mobile-navigation]').boundingBox();assert(rect.x>=0&&rect.x+rect.width<=width+.1);
    await p.keyboard.press('Escape');assert.equal(await p.locator('.nav-shell').getAttribute('open'),null);
  }
  await p.locator('.search-shell summary').click();await p.locator('#site-search').waitFor({state:'visible'});
  await p.waitForFunction(()=>document.activeElement?.id==='site-search');
  await p.keyboard.press('Escape');assert.equal(await p.locator('.search-shell').getAttribute('open'),null);
  await p.locator('#home-query').fill('acrylic');await p.locator('#home-query').press('Enter');await p.waitForURL('**/articles/?query=acrylic');
  assert(Number(await p.locator('[data-result-count]').innerText())>0);
  await p.locator('#library-query').fill('');await p.locator('[data-section="fun"][data-library-filter-option]').click();assert.equal(await p.locator('[data-library-group]:visible').count(),1);
  await p.locator('#library-query').fill('limited-palette');assert.equal(await p.locator('[data-library-item]:visible').count(),1);
  const colors=await p.locator('[aria-checked="true"]').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
  assert.deepEqual(colors,{background:'rgb(239, 184, 40)',color:'rgb(40, 40, 45)'});
  await p.locator('#library-query').fill('no-matching-guide-xyz');await p.locator('[data-empty-state]').waitFor({state:'visible'});
  if(width===390)await p.screenshot({path:path.join(screenshots,'library-empty-390.jpg'),fullPage:true,type:'jpeg',quality:85,style:'astro-dev-toolbar{display:none!important}'});
  await p.locator('#library-query').fill('');await p.locator('[data-section=""][data-library-filter-option]').click();await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('[aria-checked="true"]').getAttribute('data-section'),'basics');
  await p.goto(origin+'/pumpkin-painting-for-beginners/',{waitUntil:'networkidle'});
  const pumpkin=await p.evaluate(()=>({viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,figure:document.querySelector('.article-image--detail').getBoundingClientRect().toJSON()}));
  assert.equal(pumpkin.viewport,pumpkin.documentWidth);assert(pumpkin.figure.x>=0&&pumpkin.figure.right<=width);
  await p.goto(origin+'/limited-palette-still-life/',{waitUntil:'networkidle'});assert.equal(await p.locator('.tutorial-step').count(),6);
  const columns=await p.locator('.tutorial-step').first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.equal(columns,width<=820?1:2);
  assert.equal(await p.locator('.tutorial-step img').first().evaluate(el=>getComputedStyle(el).objectFit),'contain');
  interactions.push({width,menu:'pass',search:'pass',homepageSearch:'pass',libraryFilters:'pass',keyboardRadioNavigation:'pass',emptyState:'pass',pumpkin,tutorialColumns:columns,sixStages:'pass'});
  console.log('INTERACTIONS PASS',width);await p.close();
}
await browser.close();
await writeFile(path.join(here,'evidence/interactions.json'),JSON.stringify(interactions,null,2));
const failures=results.filter(r=>r.overflow||r.contrastFailures.length||r.warmBackgrounds.length||r.missingImages.length||r.scriptErrors.length||r.h1Count!==1||r.prototypeUI||(r.status!==200&&r.route!=='/404.html'));
const summary={origin,pageViewportChecks:results.length,interactionWidths:interactions.map(r=>r.width),failures:failures.length,details:failures};
await writeFile(path.join(here,'evidence/browser-summary.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary));if(failures.length)process.exitCode=1;
