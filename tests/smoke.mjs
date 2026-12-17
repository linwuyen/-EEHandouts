/**
 * EE Handouts browser smoke/regression.
 * Run against a local static server using PLAYWRIGHT_BASE_URL (default http://127.0.0.1:4173).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173';
const outDir='tests/screenshots';
await fs.mkdir(outDir,{recursive:true});
const browser=await chromium.launch({headless:true});
const checks=[];
const failures=[];
function assertCheck(label,condition){checks.push(label);assert.ok(condition,label)}
async function navigate(page,route){await page.goto(BASE+'/'+route);await page.locator('#main-content h1').first().waitFor()}
async function setRange(page,id,value){
  await page.locator('[data-lab-input="'+id+'"]').evaluate((node,v)=>{
    node.value=String(v);
    node.dispatchEvent(new Event('input',{bubbles:true}));
  },value);
}
async function run(label,fn){
  try{await fn();console.log('PASS',label)}
  catch(err){failures.push({label,error:err.message});console.error('FAIL',label,err.stack)}
}
let desktop=await browser.newContext({viewport:{width:1440,height:900}});
let page=await desktop.newPage();
const pageErrors=[];
page.on('pageerror',err=>pageErrors.push(err.message));
// PDF.js must be self-hosted: block its former CDN to make a regression visible.
await page.route('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/**',route=>route.abort());

await run('首頁與 7 個主題卡片',async()=>{
  await navigate(page,'#home');
  assertCheck('七個主題',await page.locator('.subject-card').count()===7);
  assertCheck('完整索引導覽',await page.locator('a[href="#slides/all"]').count()>=1);
  await page.screenshot({path:outDir+'/home-desktop.png',fullPage:true});
});
await run('完整 107 頁索引與複合頁碼',async()=>{
  await navigate(page,'#slides/all');
  assertCheck('全部 107 頁',await page.locator('.slide-card').count()===107);
  for(const pg of [1,2,41,42,107]){
    await navigate(page,'#slide/'+pg);
    assertCheck('頁碼 '+pg,await page.locator('#main-content h1').innerText().then(t=>t.includes('第 '+pg+' 頁')));
  }
  await navigate(page,'#slide/6');
  assert.equal(await page.locator('[data-guide-page="6"]').count(),1,'Upper AC P6 must show original guide');
  await navigate(page,'#slide/41');
  assertCheck('GTO 第 41 頁有對應教材',await page.locator('a[href="#lesson/devices/legacy"]').count()>=1);
  await navigate(page,'#slide/42');
  assertCheck('GTO 第 42 頁有對應教材',await page.locator('a[href="#lesson/devices/legacy"]').count()>=1);
});
await run('upper AC P3-11 original deep guides and quiz',async()=>{
 for(let p=3;p<=11;p++){
  await navigate(page,'#slide/'+p);
  const g=page.locator('[data-guide-page="'+p+'"]');
  assert.equal(await g.count(),1,'Upper P.'+p+' unique guide');
  assert.ok(await g.locator('.guide-steps li').count()>=3,'Upper P.'+p+' steps');
  assert.ok(await g.locator('.guide-equation').count()>=2,'Upper P.'+p+' equations');
  assert.equal(await page.locator('#source-pdf-file').count(),1,'Upper source PDF untouched');
  const d=g.locator('details.guide-check');
  assert.equal(await d.evaluate(n=>n.open),false);await d.locator('summary').click();
  assert.equal(await d.evaluate(n=>n.open),true);
 }
 await navigate(page,'#slide/12');assert.equal(await page.locator('[data-guide-page="12"]').count(),1,'Upper P12 must now have its own magnetic guide');
});
await run('upper P12-26 magnetic original deep guides, equations, answers and local PDF',async()=>{
  const map={12:'ampere',13:'ampere',14:'bh',15:'reluctance',16:'reluctance',
    17:'reluctance',18:'reluctance',19:'reluctance',20:'faraday',
    21:'inductor',22:'transformer',23:'transformer',24:'transformer',
    25:'transformer',26:'transformer'};
  const titles=new Set();
  for(let p=12;p<=26;p++){
    await navigate(page,'#slide/'+p);
    const g=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await g.count(),1,'P.'+p+' one magnetic guide');
    const title=await g.locator('h2').innerText();
    assert.ok(title.length>=16,'P.'+p+' real title');
    titles.add(title);
    assert.ok(await g.locator('.guide-steps li').count()>=3,'P.'+p+' stages');
    assert.ok(await g.locator('.guide-equation').count()>=2,'P.'+p+' derived formulas');
    assert.ok(await g.locator('.guide-worked li').count()>=3,'P.'+p+' numeric example');
    assert.ok(await g.locator('.guide-assumptions li').count()>=2,'P.'+p+' domains');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' local original PDF preserved');
    const href=await g.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+map[p]),'P.'+p+' correct existing lesson');
    const eq=g.locator('.guide-equation').first();
    const rendered=await eq.evaluate(el=>el.classList.contains('guide-ready'));
    assert.ok(rendered||await eq.locator('.guide-math-fallback').isVisible(),
      'P.'+p+' KaTeX or readable fallback');
    const check=g.locator('details.guide-check');
    assert.equal(await check.evaluate(el=>el.open),false,'P.'+p+' answer initially hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(el=>el.open),true,'P.'+p+' answer revealed');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' real answer');
    if([12,14,19,20,22,23,25,26].includes(p))
      await page.screenshot({path:outDir+'/upper-magnetics-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,15,'Each magnetics page has independent teaching content');
  await navigate(page,'#slide/27');
  assert.equal(await page.locator('[data-guide-page="27"]').count(),1,'Upper P27 is now covered by semiconductor guides');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('磁通連續性');
  assert.ok(await page.locator('#search-results a[href="#slide/15"]').count()>0,
    'Magnetic original guide must be discoverable via search');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=12;p<=26;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const size=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(size.sw<=size.vw+2,'P.'+p+' mobile '+width+'px overflow '+JSON.stringify(size));
    }
    await mobile.close();
  }
});

await run('upper P27-40 source-grounded semiconductor deep guides, math, quiz, PDF and search',async()=>{
  const mapping={
    27:'diodes',28:'diodes',29:'diodes',30:'diodes',
    31:'legacy',32:'legacy',33:'legacy',34:'legacy',35:'legacy',
    36:'mosfet',37:'mosfet',38:'mosfet',39:'mosfet',40:'switchloss'
  };
  const titles=new Set();
  for(let p=27;p<=40;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' exactly one original page guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' specific title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' energy, charge or switching stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' formulas and valid ranges');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' three-step numeric verification');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' nonideal restrictions');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mapping[p]),'P.'+p+' original lesson mapping');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF viewer preserved');
    for(const formula of await guide.locator('.guide-equation').all()){
      const ready=await formula.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await formula.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' readable formula/fallback even if CDN unavailable');
    }
    const answer=guide.locator('details.guide-check');
    assert.equal(await answer.evaluate(el=>el.open),false,'P.'+p+' question initially hidden');
    await answer.locator('summary').click();
    assert.equal(await answer.evaluate(el=>el.open),true,'P.'+p+' question reveals answer');
    assert.ok((await answer.locator('p').innerText()).length>=20,'P.'+p+' answer is not trivial');
    if([27,28,29,31,32,34,36,38,39,40].includes(p)){
      await page.screenshot({path:outDir+'/upper-semiconductor-'+p+'.png',fullPage:true});
    }
  }
  assert.equal(titles.size,14,'Unique original page title per semiconductor slide');
  await navigate(page,'#slide/41');
  assert.equal(await page.locator('[data-guide-page="41"]').count(),1,'P41 GTO guide now belongs to next verified batch');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Miller');
  assert.ok(await page.locator('#search-results a[href="#slide/39"]').count()>0,
    'P39 Miller charge is discoverable in search');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=27;p<=40;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,
        'P.'+p+' width '+width+'px overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P41-48 GTO IGBT MCT switch-loss and family guides',async()=>{
  const mapping={
    41:'legacy',42:'legacy',43:'igbt',44:'legacy',
    45:'legacy',46:'legacy',47:'switchloss',48:'igbt'
  };
  const titles=new Set();
  for(let p=41;p<=48;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique original teaching guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' unique title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' circuit and energy flow stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' equations');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric worked steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' validity boundaries');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mapping[p]),'P.'+p+' linked original lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local source reader');
    for(const eq of await guide.locator('.guide-equation').all()){
      const ready=await eq.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' math rendered or fallback text available');
    }
    const check=guide.locator('details.guide-check');
    assert.equal(await check.evaluate(n=>n.open),false,'P.'+p+' answer initially hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(n=>n.open),true,'P.'+p+' answer revealed');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' full answer');
    if([41,42,43,44,46,47,48].includes(p))
      await page.screenshot({path:outDir+'/upper-device-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,8,'distinct original explanatory titles');
  await navigate(page,'#slide/49');
  assert.equal(await page.locator('[data-guide-page="49"]').count(),1,'P49 is now covered by WBG original guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Snubber');
  assert.ok(await page.locator('#search-results a[href="#slide/42"]').count()>0,
    'GTO snubber page should be searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=41;p<=48;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px horizontal overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P49-58 WBG SiC GaN device and topology original deep guides',async()=>{
  const titles=new Set();
  for(let p=49;p<=58;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique source-grounded deep guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' substantive WBG title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physics/driver energy stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded formulas');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric examples');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' limitations');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/wbg'),'P.'+p+' existing SiC/GaN lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF viewer');
    for(const row of await guide.locator('.guide-equation').all()){
      const ready=await row.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await row.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' readable KaTeX or fallback');
    }
    const check=guide.locator('details.guide-check');
    assert.equal(await check.evaluate(el=>el.open),false,'P.'+p+' quiz hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(el=>el.open),true,'P.'+p+' reveals answer');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' proper answer');
    if([49,50,51,53,54,55,56,58].includes(p))
      await page.screenshot({path:outDir+'/upper-wbg-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,10,'All ten WBG page titles are distinct');
  await navigate(page,'#slide/59');
  assert.equal(await page.locator('[data-guide-page="59"]').count(),1,'P59 power/control guide is now covered');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Baliga');
  assert.ok(await page.locator('#search-results a[href="#slide/50"]').count()>0,
    'P50 Baliga material limits should be searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=49;p<=58;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P59-62 power system, linear, SMPS and PWM original deep guides',async()=>{
  const mapping={59:'blocks',60:'linear',61:'linear',62:'pwm'};
  const titles=new Set();
  for(let p=59;p<=62;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' exactly one source-grounded guide');
    const title=await guide.locator('h2').innerText();
    titles.add(title);
    assert.ok(title.length>=18,'P.'+p+' substantive original title');
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded formulas');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' worked steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' assumptions');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mapping[p]),'P.'+p+' source-lesson link');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF');
    for(const row of await guide.locator('.guide-equation').all()){
      const ready=await row.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await row.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' KaTeX or readable text fallback');
    }
    const check=guide.locator('details.guide-check');
    assert.equal(await check.evaluate(el=>el.open),false,'P.'+p+' quiz initially hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(el=>el.open),true,'P.'+p+' quiz answer revealed');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' answer explanatory');
    await page.screenshot({path:outDir+'/upper-architecture-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,4,'Four distinct page teaching titles');
  await navigate(page,'#slide/63');
  assert.equal(await page.locator('[data-guide-page="63"]').count(),1,'P63 now has its source-specific half-wave guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('串聯調節');
  assert.ok(await page.locator('#search-results a[href="#slide/60"]').count()>0,
    'P60 linear pass-regulator details are searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=59;p<=62;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P63-70 half-wave, bridge and harmonic original teaching guides',async()=>{
  const mapping={63:'half',64:'half',65:'half',66:'bridge',67:'bridge',68:'bridge',69:'bridge',70:'bridge'};
  const titles=new Set();
  for(let p=63;p<=70;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique original rectifier guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' detailed title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical diode loops');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded wave equations');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric example');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' model conditions');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mapping[p]),'P.'+p+' original lesson link');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local source PDF');
    for(const eq of await guide.locator('.guide-equation').all()){
      const ready=await eq.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' readable formula/KaTeX fallback');
    }
    const check=guide.locator('details.guide-check');
    assert.equal(await check.evaluate(n=>n.open),false,'P.'+p+' answer initially hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(n=>n.open),true,'P.'+p+' answer reveals');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' answer adequate');
    if([63,64,65,66,68,69,70].includes(p))
      await page.screenshot({path:outDir+'/upper-rectifier-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,8,'Eight original rectifier pages with unique titles');
  await navigate(page,'#slide/71');
  assert.equal(await page.locator('[data-guide-page="71"]').count(),1,'P71 now has its source-inductance overlap guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('恆定 DC 電流');
  assert.ok(await page.locator('#search-results a[href="#slide/69"]').count()>0,
    'P69 fixed Id line current must be searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=63;p<=70;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const w=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(w.sw<=w.vw+2,'P.'+p+' '+width+'px horizontal overflow '+JSON.stringify(w));
    }
    await mobile.close();
  }
});


await run('upper P71-72 commutation source-Ls and simultaneous diode-pair original guides',async()=>{
  const titles=new Set();
  for(const p of [71,72]){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' exactly one source-guided overlap explanation');
    const title=await guide.locator('h2').innerText();
    titles.add(title);assert.ok(title.length>=18,'P.'+p+' source-specific title');
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' diode paths and physical stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' source inductance / current equations');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numerical steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' validity boundaries');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/overlap'),'P.'+p+' existing overlap lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF preserved');
    for(const row of await guide.locator('.guide-equation').all()){
      const rendered=await row.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(rendered||await row.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' KaTeX or readable fallback');
    }
    const answer=guide.locator('details.guide-check');
    assert.equal(await answer.evaluate(n=>n.open),false,'P.'+p+' answer initially hidden');
    await answer.locator('summary').click();
    assert.equal(await answer.evaluate(n=>n.open),true,'P.'+p+' answer revealed');
    assert.ok((await answer.locator('p').innerText()).length>=20,'P.'+p+' substantive answer');
    await page.screenshot({path:outDir+'/upper-overlap-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,2,'distinct source page titles');
  await navigate(page,'#slide/73');
  assert.equal(await page.locator('[data-guide-page="73"]').count(),1,'P73 source-Ls held DC voltage guide now covered');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('換向重疊');
  assert.ok(await page.locator('#search-results a[href="#slide/71"]').count()>0,
    'P71 source overlap explanation searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(const p of [71,72]){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px mobile overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P73-76 fixed Vd current pulses and THD/DPF/PF/CF original deep guides',async()=>{
  const titles=new Set();
  for(let p=73;p<=76;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique original fixed-Vdc rectifier guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' substantive title');titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' current and voltage stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded math');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' worked numerical steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' limitations');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/capacitor'),'P.'+p+' existing rectifier capacitor lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' local source PDF preserved');
    for(const eq of await guide.locator('.guide-equation').all()){
      const ready=await eq.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(ready||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' readable KaTeX or equation fallback');
    }
    const check=guide.locator('details.guide-check');
    assert.equal(await check.evaluate(el=>el.open),false,'P.'+p+' quiz initially hidden');
    await check.locator('summary').click();
    assert.equal(await check.evaluate(el=>el.open),true,'P.'+p+' quiz reveals');
    assert.ok((await check.locator('p').innerText()).length>=20,'P.'+p+' answer explains conditions');
    await page.screenshot({path:outDir+'/upper-capacitor-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,4,'P73–76 must have distinct page titles');
  await navigate(page,'#slide/77');
  assert.equal(await page.locator('[data-guide-page="77"]').count(),1,'P77 practical capacitor rectifier is now covered');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Crest Factor');
  assert.ok(await page.locator('#search-results a[href="#slide/76"]').count()>0,
    'P76 crest-factor guide searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=73;p<=76;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px mobile overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P77-82 practical capacitor rectifier, PCC and doubler original guides',async()=>{
  const mappings={77:'capacitor',78:'capacitor',79:'capacitor',80:'notching',81:'notching',82:'notching'};
  const titles=new Set();
  for(let p=77;p<=82;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique original source page guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' substantive title');titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical energy/signal stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' equations');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric examples');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' safety and model restrictions');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mappings[p]),'P.'+p+' correct original lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' local original PDF retained');
    for(const row of await guide.locator('.guide-equation').all()){
      const ready=await row.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(ready||await row.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' readable math or text fallback');
    }
    const answer=guide.locator('details.guide-check');
    assert.equal(await answer.evaluate(n=>n.open),false,'P.'+p+' quiz initially hidden');
    await answer.locator('summary').click();
    assert.equal(await answer.evaluate(n=>n.open),true,'P.'+p+' answer reveals');
    assert.ok((await answer.locator('p').innerText()).length>=20,'P.'+p+' nontrivial answer');
    await page.screenshot({path:outDir+'/upper-practical-rectifier-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,6,'distinct source page titles');
  await navigate(page,'#slide/83');
  assert.equal(await page.locator('[data-guide-page="83"]').count(),1,'P83 neutral current now has an original guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('PCC');
  assert.ok(await page.locator('#search-results a[href="#slide/80"]').count()>0,
    'P80 shared-line voltage-distortion guide searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=77;p<=82;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px mobile overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P83-88 three-phase neutral harmonics and six-pulse diode bridge original guides',async()=>{
  const mapping={83:'neutral',84:'neutral',85:'neutral',86:'sixpulse',87:'sixpulse',88:'sixpulse'};
  const titles=new Set();
  for(let p=83;p<=88;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' unique original source guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' distinct substantive title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,
      'P.'+p+' physical current or diode conduction stages');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded engineering equations');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric worked steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' model restrictions');
    const href=await guide.locator('.guide-link').getAttribute('href');
    assert.ok(href.endsWith('/'+mapping[p]),'P.'+p+' correct existing topic-lesson link');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' local original lecture PDF');
    for(const eq of await guide.locator('.guide-equation').all()){
      const ready=await eq.evaluate(el=>el.classList.contains('guide-ready'));
      assert.ok(ready||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' KaTeX or readable fallback');
    }
    const quiz=guide.locator('details.guide-check');
    assert.equal(await quiz.evaluate(el=>el.open),false,'P.'+p+' answer starts hidden');
    await quiz.locator('summary').click();
    assert.equal(await quiz.evaluate(el=>el.open),true,'P.'+p+' answer can be revealed');
    assert.ok((await quiz.locator('p').innerText()).length>=20,'P.'+p+' meaningful answer');
    await page.screenshot({path:outDir+'/upper-threephase-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,6,'Every three-phase source slide has a unique title');
  await navigate(page,'#slide/89');
  assert.equal(await page.locator('[data-guide-page="89"]').count(),1,'P89 now has characteristic harmonics guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Triplen');
  assert.ok(await page.locator('#search-results a[href="#slide/83"]').count()>0,
    'P83 triplen neutral explanation must appear in search');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=83;p<=88;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const dims=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(dims.sw<=dims.vw+2,'P.'+p+' '+width+'px horizontal overflow '+JSON.stringify(dims));
    }
    await mobile.close();
  }
});


await run('upper P89-92 six-pulse characteristic harmonics and source Ls commutation',async()=>{
  const mapping={89:'harmonics',90:'commutation',91:'commutation',92:'commutation'};
  const titles=new Set();
  for(let p=89;p<=92;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' one original guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' unique specific title');titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' staged current paths');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded formulas');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' worked numbers');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' operating boundaries');
    assert.ok((await guide.locator('.guide-link').getAttribute('href')).endsWith('/'+mapping[p]),
      'P.'+p+' existing matching lesson link');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' local original PDF');
    for(const eq of await guide.locator('.guide-equation').all()){
      const rendered=await eq.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(rendered||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' math KaTeX or readable fallback');
    }
    const quiz=guide.locator('details.guide-check');
    assert.equal(await quiz.evaluate(n=>n.open),false,'P.'+p+' quiz hidden initially');
    await quiz.locator('summary').click();
    assert.equal(await quiz.evaluate(n=>n.open),true,'P.'+p+' quiz opens');
    assert.ok((await quiz.locator('p').innerText()).length>=20,'P.'+p+' adequate answer');
    await page.screenshot({path:outDir+'/upper-threephase-overlap-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,4,'P89–92 distinct original titles');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('6n');
  assert.ok(await page.locator('#search-results a[href="#slide/89"]').count()>0,
    'P89 characteristic harmonic formula searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=89;p<=92;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const size=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(size.sw<=size.vw+2,'P.'+p+' '+width+'px horizontal overflow '+JSON.stringify(size));
    }
    await mobile.close();
  }
});


await run('upper P93-96 three-phase fixed DC cap and source-L input guides',async()=>{
  const titles=new Set();
  for(let p=93;p<=96;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' one original deep guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' source-linked title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical model steps');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' formula and assumptions');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric worked steps');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' model bounds');
    assert.ok((await guide.locator('.guide-link').getAttribute('href')).endsWith('/bus'),
      'P.'+p+' mapped to existing bus lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF reader');
    for(const eq of await guide.locator('.guide-equation').all()){
      const rendered=await eq.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(rendered||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' math KaTeX or readable fallback');
    }
    const quiz=guide.locator('details.guide-check');
    assert.equal(await quiz.evaluate(n=>n.open),false,'P.'+p+' quiz initially hidden');
    await quiz.locator('summary').click();
    assert.equal(await quiz.evaluate(n=>n.open),true,'P.'+p+' quiz reveals answer');
    assert.ok((await quiz.locator('p').innerText()).length>=20,'P.'+p+' adequate quiz explanation');
    await page.screenshot({path:outDir+'/upper-threephase-cap-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,4,'P93–96 distinct original titles');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('峰值因數');
  assert.ok(await page.locator('#search-results a[href="#slide/95"]').count()>0,
    'P95 crest factor source guide searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=93;p<=96;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const size=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(size.sw<=size.vw+2,'P.'+p+' '+width+'px horizontal overflow '+JSON.stringify(size));
    }
    await mobile.close();
  }
});


await run('upper P97-100 OP feedback, differences, integration and hysteresis guides',async()=>{
  const mapping={97:'op',98:'op',99:'diff',100:'filter'},titles=new Set();
  for(let p=97;p<=100;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' one source-specific OP guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' descriptive title');titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical steps');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' formula and bounds');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numeric examples');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' OP model limitations');
    assert.ok((await guide.locator('.guide-link').getAttribute('href')).endsWith('/'+mapping[p]),
      'P.'+p+' exact existing lesson link');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF reader');
    for(const eq of await guide.locator('.guide-equation').all()){
      const rendered=await eq.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(rendered||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' KaTeX or readable fallback');
    }
    const quiz=guide.locator('details.guide-check');
    assert.equal(await quiz.evaluate(n=>n.open),false,'P.'+p+' quiz hidden');
    await quiz.locator('summary').click();
    assert.equal(await quiz.evaluate(n=>n.open),true,'P.'+p+' quiz toggles');
    assert.ok((await quiz.locator('p').innerText()).length>=20,'P.'+p+' quiz feedback');
    await page.screenshot({path:outDir+'/upper-analog-op-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,4,'P97–100 distinct source slide titles');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('磁滯比較器');
  assert.ok(await page.locator('#search-results a[href="#slide/100"]').count()>0,
    'P100 hysteresis guide can be found through search');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=97;p<=100;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const sz=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(sz.sw<=sz.vw+2,'P.'+p+' '+width+'px mobile overflow '+JSON.stringify(sz));
    }
    await mobile.close();
  }
});


await run('upper P101-106 RC filters, Sallen-Key, bounded differentiation, PI and ADC source guides',async()=>{
  const mapping={101:'filter',102:'filter',103:'filter',104:'differentiator',105:'pi',106:'adc'};
  const titles=new Set();
  for(let p=101;p<=106;p++){
    await navigate(page,'#slide/'+p);
    const guide=page.locator('[data-guide-page="'+p+'"]');
    assert.equal(await guide.count(),1,'P.'+p+' one source-specific deep guide');
    const title=await guide.locator('h2').innerText();
    assert.ok(title.length>=18,'P.'+p+' descriptive title');
    titles.add(title);
    assert.ok(await guide.locator('.guide-steps li').count()>=3,'P.'+p+' physical steps');
    assert.ok(await guide.locator('.guide-equation').count()>=2,'P.'+p+' bounded formulas');
    assert.ok(await guide.locator('.guide-worked li').count()>=3,'P.'+p+' numerically verified example');
    assert.ok(await guide.locator('.guide-assumptions li').count()>=2,'P.'+p+' model limits');
    assert.ok((await guide.locator('.guide-link').getAttribute('href')).endsWith('/'+mapping[p]),
      'P.'+p+' real matching lesson');
    assert.equal(await page.locator('#source-pdf-file').count(),1,'P.'+p+' original local PDF reader');
    for(const eq of await guide.locator('.guide-equation').all()){
      const rendered=await eq.evaluate(n=>n.classList.contains('guide-ready'));
      assert.ok(rendered||await eq.locator('.guide-math-fallback').isVisible(),
        'P.'+p+' math KaTeX or readable fallback');
    }
    const quiz=guide.locator('details.guide-check');
    assert.equal(await quiz.evaluate(n=>n.open),false,'P.'+p+' quiz closed at start');
    await quiz.locator('summary').click();
    assert.equal(await quiz.evaluate(n=>n.open),true,'P.'+p+' quiz toggle');
    assert.ok((await quiz.locator('p').innerText()).length>=20,'P.'+p+' substantive answer');
    await page.screenshot({path:outDir+'/upper-analog-control-'+p+'.png',fullPage:true});
  }
  assert.equal(titles.size,6,'P101-106 distinct original guide titles');
  await navigate(page,'#slide/107');
  assert.equal(await page.locator('.page-guide').count(),0,'P107 closing slide has no new guide');
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('Sallen-Key');
  assert.ok(await page.locator('#search-results a[href="#slide/102"]').count()>0,
    'P102 source filter searchable');
  await page.keyboard.press('Escape');
  for(const width of [320,390]){
    const mobile=await browser.newPage({viewport:{width,height:720}});
    for(let p=101;p<=106;p++){
      await mobile.goto(BASE+'/#slide/'+p);
      await mobile.locator('[data-guide-page="'+p+'"]').waitFor({timeout:20000});
      const sz=await mobile.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));
      assert.ok(sz.sw<=sz.vw+2,'P.'+p+' '+width+'px mobile overflow '+JSON.stringify(sz));
    }
    await mobile.close();
  }
});

async function makeSourceFixture(count,validTitle=true,variant='A'){
  const file=await PDFDocument.create(),font=await file.embedFont(StandardFonts.Helvetica);
  const anchors={1:'Power Electronics - Beginner Course',2:'THD Fourier Principles',
    12:'Ampere Law',24:'Transformer Equivalent Circuit',27:'Power Semiconductor Device',
    59:'Power Electronics System',97:'OP Amplifier Circuit',106:'ADC Current Sensing',
    107:'Thank you for your attention'};
  for(let p=1;p<=count;p++){
    const slide=file.addPage([720,540]);
    let heading=anchors[p]||('Original Lecture Slide '+p);
    if(!validTitle && p===106)heading='Unrelated Content Page';
    slide.drawText(heading,{x:70,y:450,size:26,font});
    slide.drawText('Page '+p+' Variant '+variant,{x:70,y:350,size:16,font});
  }
  return Buffer.from(await file.save());
}
async function waitSourceReady(page,p){
  await page.waitForFunction((pg)=>{
    const c=document.querySelector('#source-pdf-canvas');
    const status=document.querySelector('#source-pdf-feedback');
    return c && c.width>150 && c.height>150 &&
      status && status.textContent.startsWith('已驗證講義：第 '+pg+'／107 頁');
  },p,{timeout:30000});
}
await run('實際 PDF 頁數與內容驗證，以及 canvas 逐頁呈現',async()=>{
  await navigate(page,'#slide/24');
  assertCheck('第24頁不收錄講義原文，提示載入本機 PDF',await page.locator('.slide-transcript').count()===0 && await page.locator('.content-note').first().innerText().then(t=>t.includes('不收錄講義原文')));
  assertCheck('PDF 檔案選擇器',await page.locator('#source-pdf-file').count()===1);

  const badCount=await makeSourceFixture(106,true);
  await page.locator('#source-pdf-file').setInputFiles({name:'wrong-count.pdf',mimeType:'application/pdf',buffer:badCount});
  await page.waitForFunction(()=>document.querySelector('#source-pdf-feedback')?.textContent?.includes('頁數不符'),null,{timeout:30000});
  assertCheck('拒絕106頁 PDF',await page.locator('#source-pdf-canvas').count()===0);

  const badIdentity=await makeSourceFixture(107,false);
  await page.locator('#source-pdf-file').setInputFiles({name:'unrelated-107.pdf',mimeType:'application/pdf',buffer:badIdentity});
  await page.waitForFunction(()=>document.querySelector('#source-pdf-feedback')?.textContent?.includes('內容識別不符'),null,{timeout:30000});
  assertCheck('拒絕無關的107頁 PDF',await page.locator('#source-pdf-canvas').count()===0);

  const valid=await makeSourceFixture(107,true);
  await page.locator('#source-pdf-file').setInputFiles({name:'ee-source-107.pdf',mimeType:'application/pdf',buffer:valid});
  await waitSourceReady(page,24);
  const localPdfAssets=await page.evaluate(async()=>Promise.all([
    './vendor/pdfjs/pdf.min.mjs','./vendor/pdfjs/pdf.worker.min.mjs'
  ].map(async url=>(await fetch(url)).ok)));
  assertCheck('PDF.js module and worker are hosted locally',localPdfAssets.every(Boolean));
  const pixels24=await page.locator('#source-pdf-canvas').evaluate(c=>c.toDataURL());
  assertCheck('第24頁確實已渲染圖像',pixels24.length>1000);
  await page.screenshot({path:outDir+'/source-p24-desktop.png',fullPage:true});

  await navigate(page,'#slide/25');
  await waitSourceReady(page,25);
  const pixels25=await page.locator('#source-pdf-canvas').evaluate(c=>c.toDataURL());
  assertCheck('第24、25頁像素不同',pixels24!==pixels25);
  await page.reload();
  await waitSourceReady(page,25);
  assertCheck('重整後可從 IndexedDB 恢復有效 PDF',await page.locator('#source-pdf-feedback').innerText().then(t=>t.includes('已驗證講義')));
  // Rapid import/replace/clear must not allow an older asynchronous cache write to revive the file.
  const alternative=await makeSourceFixture(107,true,'B');
  await page.locator('#source-pdf-file').setInputFiles({name:'source-a.pdf',mimeType:'application/pdf',buffer:valid});
  await page.locator('#source-pdf-file').setInputFiles({name:'source-b.pdf',mimeType:'application/pdf',buffer:alternative});
  await page.waitForFunction(()=>document.querySelector('#source-pdf-feedback')?.textContent?.includes('source-b.pdf'),null,{timeout:30000});
  await page.locator('#source-pdf-remove').click();
  await page.waitForTimeout(300);
  assertCheck('清除後返回未載入狀態',await page.locator('.source-pdf-placeholder').count()===1);
  await page.reload();
  await page.waitForTimeout(500);
  assertCheck('清除後不會重新恢復 PDF',await page.locator('.source-pdf-placeholder').count()===1);
  const cached=await page.evaluate(async()=>{
    const db=await new Promise((ok,fail)=>{const r=indexedDB.open('eehandouts-source-pdf');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
    const tx=db.transaction('source','readonly'),req=tx.objectStore('source').get('upper-volume-r2');
    const data=await new Promise((ok,fail)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)});
    db.close();return Boolean(data);
  });
  assertCheck('清除後 IndexedDB 無殘留 PDF',!cached);
});
await run('沒有文字的投影片顯示正確提示',async()=>{
  // slide-text.js was removed: every page, including the former image-only
  // pages, now shows the "load your own PDF" note and never a transcript.
  for(const p of [23,52,84,92]){
    await navigate(page,'#slide/'+p);
    assertCheck('第 '+p+' 頁不顯示講義原文',await page.locator('.slide-transcript').count()===0);
    assertCheck('第 '+p+' 頁提示載入本機 PDF',await page.locator('.content-note').first().innerText().then(t=>t.includes('不收錄講義原文')));
  }
});
await run('全部 7 個互動實驗',async()=>{
  for(const id of ['ac','magnetics','architecture','devices','rect1','rect3','analog']){
    await navigate(page,'#chapter/'+id);
    assertCheck(id+' 四項輸出',await page.locator('#lab-outputs .output-card').count()===4);
    assertCheck(id+' SVG 圖',await page.locator('#lab-chart svg').count()===1);
  }
});
await run('磁路圖與線性磁阻公式一致',async()=>{
  await navigate(page,'#chapter/magnetics');
  const chart=page.locator('#lab-chart');
  assertCheck('不是假造的 B-H 曲線',await chart.innerText().then(x=>x.includes('B(I)')));
  assertCheck('圖明確標註門檻不是材料飽和點',await chart.innerText().then(x=>x.includes('非材料飽和點')));
  await setRange(page,'current',0.5);
  const initialB=await page.locator('#lab-outputs').innerText();
  await setRange(page,'turns',100);
  const laterB=await page.locator('#lab-outputs').innerText();
  assertCheck('增加匝數會改變工作點磁通密度',initialB!==laterB);
  const check=await page.evaluate(()=>{
    const val=name=>Number(document.querySelector('[data-lab-input="'+name+'"]').value);
    const mu0=4*Math.PI*1e-7, A=1e-4;
    const N=val('turns'), I=val('current'), g=val('gap')/1000;
    const R=.1/(mu0*2000*A)+g/(mu0*A);
    const expectedB=N*I/(R*A);
    const cards=[...document.querySelectorAll('#lab-outputs .output-card')];
    const displayed=cards.find(x=>x.textContent.includes('磁通密度 B'));
    return {expectedB,displayedB:Number(displayed.querySelector('strong').textContent.split(' ')[0])};
  });
  assertCheck('磁通密度與線性磁阻算式相符',Math.abs(check.expectedB-check.displayedB)<.002);
});
await run('PCC 時域與頻域符號分開',async()=>{
  await navigate(page,'#lesson/rect1/notching');
  // The human-readable source formula stays searchable; the screen now shows its
  // two separately labeled, correctly typeset TeX expressions.
  const formula=await page.evaluate(()=>window.EE_DATA.chapters.find(c=>c.id==='rect1').lessons.find(l=>l.id==='notching').formula);
  assertCheck('PCC 時域公式包含 Ldi/dt',formula.includes('Ls·di/dt'));
  assertCheck('PCC 頻域公式有諧波阻抗 Z',formula.includes('Z̲h'));
  assertCheck('PCC 時域與頻域各自數學排版',await page.locator('.equation-list.math-ready .equation-row .katex').count()===2);
});
await run('磁路與 ADC 超出物理模型時拒絕數值',async()=>{
  await navigate(page,'#chapter/magnetics');
  await setRange(page,'gap',0);
  await setRange(page,'turns',150);
  await setRange(page,'current',3);
  assertCheck('磁路顯示範圍警告',await page.locator('#lab-validation').isVisible());
  assertCheck('不再輸出無效電感估值',(await page.locator('#lab-outputs').innerText()).includes('— 模型未驗證'));
  assertCheck('不再輸出 11.31 T 當有效 B',(await page.locator('#lab-outputs').innerText()).includes('— 超出教學門檻'));
  assertCheck('超界工作點無標記',(await page.locator('#lab-chart').innerText()).includes('工作點超出模型範圍'));
  await setRange(page,'gap',.3);
  await setRange(page,'turns',50);
  await setRange(page,'current',1);
  assertCheck('正常模型可復原',!(await page.locator('#lab-validation').isVisible()));
  assertCheck('正常模型仍算得 0.180 T',(await page.locator('#lab-outputs').innerText()).includes('0.180 T'));
  await navigate(page,'#chapter/analog');
  await setRange(page,'amps',-25);
  await setRange(page,'gain',16);
  await setRange(page,'offset',1.2);
  const out=await page.locator('#lab-outputs').innerText();
  assertCheck('ADC -0.8 V 超界有警告',await page.locator('#lab-validation').isVisible());
  assertCheck('ADC 超界不提供 Code',out.includes('— 無有效轉換碼'));
  assertCheck('ADC 超界不當作軟體保護',out.includes('不代表已限壓'));
  await setRange(page,'amps',10);
  await setRange(page,'gain',14);
  await setRange(page,'offset',1.5);
  assertCheck('ADC 合法範圍恢復 Code',(await page.locator('#lab-outputs').innerText()).includes('3003 / 4095'));
});
await run('ADC 全曲線只繪有效電壓區間、不虛構硬體限幅',async()=>{
  await navigate(page,'#chapter/analog');
  await setRange(page,'amps',10);
  await setRange(page,'gain',14);
  await setRange(page,'offset',1.5);
  const chart=page.locator('#lab-chart svg');
  const curve=await chart.locator('path[stroke="#32b497"]').getAttribute('d');
  assertCheck('有效電壓區間曲線存在',curve&&curve.startsWith('M'));
  const points=[...curve.matchAll(/[ML]([0-9.]+) ([0-9.]+)/g)].map(m=>[Number(m[1]),Number(m[2])]);
  assertCheck('有效區間從 x>左邊界開始',points[0][0]>22);
  assertCheck('有效區間在 x<右邊界結束',points.at(-1)[0]<342);
  assertCheck('沒有平頂限幅假象',points.every((p,i)=>i===0||p[1]<points[i-1][1]));
  assertCheck('超界區域有獨立著色',await chart.locator('rect').count()===2);
  await setRange(page,'amps',25);
  assertCheck('超界值不繪有效轉換曲線',await page.locator('#lab-chart').innerText().then(t=>t.includes('超界')));
});
await run('整流器：滑桿對齊、適用範圍與恢復',async()=>{
  await navigate(page,'#chapter/rect1');
  assertCheck('預設電容 470 μF',await page.locator('[data-lab-input="cap"]').inputValue()==='470');
  await setRange(page,'acv',110);
  await setRange(page,'cap',220);
  await setRange(page,'load',5);
  assertCheck('失效時顯示警告',await page.locator('#lab-validation').isVisible());
  assertCheck('失效時停止估算均值',await page.locator('#lab-outputs').innerText().then(s=>s.includes('模型失效')));
  assertCheck('失效時不顯示誤導的電容曲線',await page.locator('#lab-chart').innerText().then(s=>s.includes('不呈現失效模型波形')));
  await setRange(page,'acv',220);
  await setRange(page,'cap',470);
  await setRange(page,'load',2);
  assertCheck('有效範圍警告隱藏',!(await page.locator('#lab-validation').isVisible()));
  assertCheck('有效範圍有 DC 平均估算',await page.locator('#lab-outputs').innerText().then(s=>s.includes('289.9 V')));
  await page.screenshot({path:outDir+'/rectifier-desktop.png',fullPage:true});
});
await run('PWM：頻率調整與畫面週期一致',async()=>{
  await navigate(page,'#chapter/architecture');
  assertCheck('100kHz 對應 10 pulse/100us',await page.locator('#lab-chart').innerText().then(t=>t.includes('10 個 PWM 週期')));
  await setRange(page,'freq',200);
  assertCheck('200kHz 對應 20 pulse/100us',await page.locator('#lab-chart').innerText().then(t=>t.includes('20 個 PWM 週期')));
  assertCheck('200kHz 對應 5us',await page.locator('#lab-outputs').innerText().then(t=>t.includes('5.00 μs')));
});
await run('PF 與小測驗',async()=>{
  await navigate(page,'#chapter/ac');
  assertCheck('預設 PF 0.8',await page.locator('#lab-outputs').innerText().then(t=>t.includes('0.800')));
  await setRange(page,'theta',60);
  assertCheck('DPF 半值導致 PF 0.4',await page.locator('#lab-outputs').innerText().then(t=>t.includes('0.400')));
  await navigate(page,'#lesson/ac/power');
  await page.locator('#quick-check button[data-action="quick"][data-index="1"]').click();
  assertCheck('快問快答給出解析',await page.locator('#quick-check .quiz-feedback').count()===1);
  await page.locator('[data-action="complete"]').click();
  assertCheck('已標記完成',await page.locator('#side-progress-count').innerText().then(t=>t.includes('1 / 38')));
  await page.reload();
  assertCheck('完成進度儲存成功',await page.locator('#side-progress-count').innerText().then(t=>t.includes('1 / 38')));
  await navigate(page,'#quiz/ac');
  await page.locator('[data-action="quiz-answer"][data-index="1"]').click();
  await page.locator('[data-action="quiz-next"]').click();
  assertCheck('章末測驗換題',await page.locator('.quiz-meter').innerText().then(t=>t.includes('第 2 / 6')));
});
await run('搜尋、深色模式',async()=>{
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').fill('ESR');
  assertCheck('搜尋索引包含教材工程注意事項',await page.locator('.search-result[href="#lesson/rect1/capacitor"]').count()>=1);
  await page.locator('#search-input').fill('頁碼 25');
  assertCheck('搜尋提示頁碼25可找到正確頁',await page.locator('.search-result[href="#slide/25"]').count()>=1);
  await page.locator('#search-input').fill('107');
  assertCheck('搜尋包含第107頁',await page.locator('.search-result[href="#slide/107"]').count()>=1);
  await page.locator('.search-result[href="#slide/107"]').click();
  await page.waitForFunction(()=>document.querySelector('#main-content h1')?.textContent?.includes('第 107 頁'));
  assertCheck('搜尋開啟原講義第107頁',await page.locator('h1').first().innerText().then(t=>t.includes('第 107 頁')));
  await page.locator('#theme-toggle').click();
  assertCheck('深色模式生效',await page.locator('html').getAttribute('data-theme')==='dark');
  await page.screenshot({path:outDir+'/slide-dark-desktop.png',fullPage:true});
});
await run('特殊網址與搜尋視窗焦點限制',async()=>{
  await navigate(page,'#home');
  await page.locator('#search-trigger').click();
  await page.locator('#search-input').focus();
  await page.keyboard.press('Shift+Tab');
  assertCheck('Shift+Tab 不會離開搜尋對話框',await page.evaluate(()=>document.querySelector('#search-overlay').contains(document.activeElement)));
  await page.locator('#search-close').focus();
  await page.keyboard.press('Tab');
  assertCheck('Tab 最後回到對話框內',await page.evaluate(()=>document.querySelector('#search-overlay').contains(document.activeElement)));
  await page.keyboard.press('Escape');
  assertCheck('Escape 可關閉搜尋',!(await page.locator('#search-overlay').isVisible()));
  await page.goto(BASE+'/#%E0%A4%A');
  await page.locator('#main-content .hero').waitFor();
  assertCheck('錯誤 percent encoding 不使首頁崩潰',await page.locator('.subject-card').count()===7);
});
await run('手機 390px：目錄與水平溢位',async()=>{
  let ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
  let mobile=await ctx.newPage();
  await navigate(mobile,'#home');
  await mobile.screenshot({path:outDir+'/home-mobile.png',fullPage:true});
  assertCheck('首頁無水平溢位',await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
  await mobile.locator('#menu-toggle').click();
  assertCheck('手機目錄展開',await mobile.evaluate(()=>document.body.classList.contains('menu-open')));
  await mobile.locator('#chapter-nav a[href="#chapter/rect1"]').click();
  await mobile.waitForFunction(()=>location.hash==='#chapter/rect1' && document.querySelector('#main-content h1')?.textContent?.includes('單相整流'));
  assertCheck('手機切章成功',await mobile.locator('#main-content h1').first().innerText().then(t=>t.includes('單相整流')));
  assertCheck('章節頁無水平溢位',await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
  await mobile.waitForFunction(()=>!document.body.classList.contains('menu-open'));
  await mobile.locator('#sidebar').evaluate(async(node)=>{await Promise.all(node.getAnimations().map(a=>a.finished.catch(()=>{})))});
  await mobile.screenshot({path:outDir+'/chapter-mobile.png',fullPage:true});
  await mobile.goto(BASE+'/#slide/24');
  assertCheck('原講義頁手機無水平溢位',await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
  await ctx.close();
});
await run('320px 與平板布局沒有橫向溢位',async()=>{
  for(const w of [320,768]){
    const ctx=await browser.newContext({viewport:{width:w,height:740}});
    const p=await ctx.newPage();
    for(const hash of ['#home','#chapter/magnetics','#chapter/analog','#slide/24']){
      await navigate(p,hash);
      const status=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
      assertCheck(w+'px '+hash+' 無水平溢位',status.scroll<=status.width+2);
    }
    await ctx.close();
  }
});
await run('沒有未捕捉的 JavaScript exception',async()=>assertCheck('pageerror count',pageErrors.length===0));
await desktop.close();await browser.close();
console.log('RESULT',JSON.stringify({passed:checks.length,failed:failures.length,failures},null,2));
if(failures.length)process.exitCode=1;
