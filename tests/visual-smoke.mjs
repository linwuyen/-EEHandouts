/* Browser regression for visual learning: circuit animation + derivation player,
 * knowledge map, progress dashboard, lesson embeds, reduced motion and mobile layout. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';

const BASE=process.env.PLAYWRIGHT_BASE_URL||'http://127.0.0.1:4173';
const outDir='tests/screenshots';
await fs.mkdir(outDir,{recursive:true});
const browser=await chromium.launch({headless:true});
const failures=[];
async function run(label,fn){try{await fn();console.log('PASS',label)}catch(err){failures.push(label);console.error('FAIL',label,err.stack)}}
async function go(page,route){await page.goto(BASE+'/'+route);await page.locator('#main-content h1').first().waitFor({timeout:20000})}
const phase=page=>page.locator('.cv').getAttribute('data-phase');

try{
  const ctx=await browser.newContext({viewport:{width:1360,height:900}});
  const page=await ctx.newPage();
  const errors=[];page.on('pageerror',err=>errors.push(err.message));

  await run('電路動畫：自動播放、區間跳轉、元件與電流路徑同步',async()=>{
    await go(page,'index.html#visual/buck');
    assert.equal(await page.locator('.cv-part').count(),6);
    const t0=await page.locator('[data-out="t"]').textContent();
    await page.waitForTimeout(900);
    assert.notEqual(await page.locator('[data-out="t"]').textContent(),t0,'time advances while playing');
    await page.locator('[data-cv="play"]').click();
    assert.match(await page.locator('[data-cv="play"]').textContent(),/播放/);
    await page.locator('[data-cv="t"]').fill('100');            // t = 0.2 Ts, inside ON (D = 0.4)
    assert.equal(await phase(page),'on');
    assert.equal(await page.locator('[data-part="S"].cv-on').count(),1);
    assert.equal(await page.locator('[data-flow="on"].active').count(),1);
    await page.locator('[data-cv="next"]').click();
    assert.equal(await phase(page),'off');
    assert.equal(await page.locator('[data-part="D"].cv-on').count(),1);
    assert.equal(await page.locator('[data-part="S"].cv-on').count(),0);
    assert.match(await page.locator('.cv-mode').textContent(),/^CCM/);
    assert.match(await page.locator('.cv-readouts').textContent(),/9\.60 V/,'24 V × 40% = 9.6 V');
  });

  await run('負載變輕進入 DCM，出現零電流區間與電容供電',async()=>{
    await page.locator('[data-cv="r"]').fill('100');
    assert.match(await page.locator('.cv-mode').textContent(),/^DCM/);
    assert.ok(await page.locator('.cv-int-zero').count()>=1);
    for(let i=0;i<3&&await phase(page)!=='zero';i++)await page.locator('[data-cv="next"]').click();
    assert.equal(await phase(page),'zero');
    assert.equal(await page.locator('[data-flow="cap"].active').count(),1);
    assert.match(await page.locator('.cv-readouts').textContent(),/0\.00 A/);
    assert.equal(await page.locator('.cv-dcm-note').isVisible(),true,'CCM-only derivation warns in DCM');
    assert.match(await page.locator('.cv-dcm-note').textContent(),/D₂/);
    await page.locator('[data-cv="reset"]').click();
    assert.match(await page.locator('.cv-mode').textContent(),/^CCM/);
    assert.equal(await page.locator('.cv-dcm-note').isVisible(),false);
  });

  await run('公式逐步推導：每一步標亮對應元件與區間',async()=>{
    assert.equal(await page.locator('.cv-steps li').count(),1);
    assert.equal(await page.locator('.cv-part.cv-hl').count(),2,'step 1 highlights S and L');
    await page.locator('[data-cv="dnext"]').click();
    assert.equal(await page.locator('.cv').getAttribute('data-focus'),'off');
    assert.equal(await phase(page),'off','cursor parks in the interval being derived');
    assert.equal(await page.locator('[data-part="D"].cv-hl').count(),1);
    await page.locator('[data-cv="dnext"]').click();await page.locator('[data-cv="dnext"]').click();
    assert.match(await page.locator('.cv-steps li.current').textContent(),/Vo = D·Vin|V_o=D/);
    await page.selectOption('[data-cv="deriv"]','buck-boundary');
    assert.match(await page.locator('.cv-steps li').first().textContent(),/平均電流/);
    await page.screenshot({path:outDir+'/visual-buck.png'});
  });

  await run('Boost 進入 DCM 時，推導改用實際放電區間 D₂ 且數值與模型一致',async()=>{
    await go(page,'index.html#visual/boost');
    await page.locator('[data-cv="r"]').fill('100');
    assert.match(await page.locator('.cv-mode').textContent(),/^DCM/);
    const note=await page.locator('.cv-dcm-note').textContent();
    const vo=(await page.locator('.cv-readouts div').first().textContent()).match(/([\d.]+) V/)[1];
    assert.match(note,new RegExp('Vo = '+vo.replace('.','\\.')+' V'),'DCM result equals model Vo '+vo);
    assert.match(note,/CCM 公式會算出 24\.00 V/);
  });

  await run('四種拓撲都能切換並畫出完整電路',async()=>{
    await go(page,'index.html#visual/buck');
    for(const [t,parts] of [['boost',6],['buckboost',6],['flyback',7]]){
      await page.locator('a[href="#visual/'+t+'"]').first().click();
      await page.waitForFunction(x=>document.querySelector('.cv')?.dataset.topo===x,t);
      assert.equal(await page.locator('.cv-part').count(),parts,t);
      assert.match(await page.locator('.cv-mode').textContent(),/^CCM/);
    }
  });

  await run('課節內嵌動畫只出現在相關課節',async()=>{
    await go(page,'middle.html#lesson/mid-modes/mid-ccm-dcm');
    await page.locator('#circuit-visual-host .cv').waitFor();
    assert.match(await page.locator('#circuit-visual .cv-steps li').first().textContent(),/平均電流/,'boundary derivation opens first');
    await go(page,'middle.html#lesson/mid-flyback/mid-flyback-ccm');
    assert.equal(await page.locator('#circuit-visual .cv').getAttribute('data-topo'),'flyback');
    await go(page,'index.html#lesson/architecture/pwm');
    assert.equal(await page.locator('#circuit-visual .cv').getAttribute('data-topo'),'buck');
    await go(page,'index.html#lesson/ac/power');
    assert.equal(await page.locator('#circuit-visual').count(),0);
  });

  await run('知識地圖：節點、先修箭頭、聚焦標出前後關係、點擊進課節',async()=>{
    await go(page,'index.html#map');
    assert.equal(await page.locator('.km-node').count(),38);
    assert.ok(await page.locator('.km-cross').count()>=10);
    await page.locator('.km-node[data-id="pwm"]').hover();
    assert.equal(await page.locator('svg.km.km-focus').count(),1);
    assert.equal(await page.locator('.km-node[data-id="inductor"].km-hit').count(),1,'ancestor via cross edge');
    assert.equal(await page.locator('.km-node[data-id="switchloss"].km-hit').count(),1,'descendant');
    assert.equal(await page.locator('.km-node[data-id="power"].km-hit').count(),1,'ancestor through linear');
    assert.equal(await page.locator('.km-node[data-id="op"].km-hit').count(),0,'unrelated node dims');
    assert.equal(await page.locator('#viz-tip').isVisible(),true,'tooltip on hover');
    await page.locator('.km-node[data-id="pwm"]').click();
    await page.waitForURL(/#lesson\/architecture\/pwm$/);
    await go(page,'middle.html#map');
    assert.equal(await page.locator('.km-node').count(),34);
    assert.equal(await page.locator('a[href^="./index.html#lesson/"]').count(),8,'upper-volume prerequisites listed');
  });

  await run('學習儀表板：熱力圖、到期預測、各章階段、最需要加強',async()=>{
    await go(page,'index.html#home');
    await page.evaluate(()=>{
      const L=window.EE_LEARN,DAY=L.DAY_MS,now=Date.now(),s=L.createStore(localStorage,'ee.done.learn');
      ['quiz:power','trap:power','quiz:rms','check:3'].forEach((id,i)=>{s.introduce([id],now-5*DAY);s.rate(id,'good',now-(4-i)*DAY)});
      s.rate('quiz:rms','again',now);s.rate('quiz:power','good',now);
    });
    await page.reload();await go(page,'index.html#progress');
    assert.match(await page.locator('.pd-kpis').textContent(),/連續學習\s*5 天/);
    const cells=await page.locator('.pd-cell').count();
    assert.ok(cells>=78&&cells<=84,'12 weeks up to today: '+cells);
    assert.ok(await page.locator('.pd-cell:not(.m0)').count()>=5);
    assert.equal(await page.locator('.pd-forecast g').count(),14);
    assert.equal(await page.locator('.pd-row:not(.pd-row-head)').count(),7);
    assert.match(await page.locator('.pd-row').nth(1).textContent(),/4／\d+/);
    assert.match(await page.locator('.pd-card').last().textContent(),/RMS|瞬時/,'lapsed card listed');
    await page.locator('.pd-cell:not(.m0)').first().hover();
    assert.match(await page.locator('#viz-tip').textContent(),/次自評/);
    await page.screenshot({path:outDir+'/visual-progress.png',fullPage:true});
  });

  await run('側欄與首頁有三個視覺化入口',async()=>{
    await go(page,'index.html#home');
    for(const h of ['#map','#progress','#visual/buck'])assert.ok(await page.locator('#learn-nav a[href="'+h+'"]').count()===1,h);
    assert.equal(await page.locator('.learn-panel').count(),7);
  });

  await run('減少動態效果時動畫預設暫停',async()=>{
    const p=await browser.newPage({reducedMotion:'reduce'});
    await go(p,'index.html#visual/boost');
    assert.match(await p.locator('[data-cv="play"]').textContent(),/播放/);
    const t0=await p.locator('[data-out="t"]').textContent();await p.waitForTimeout(600);
    assert.equal(await p.locator('[data-out="t"]').textContent(),t0);
    await p.close();
  });

  await run('手機 390px 不橫向溢位（地圖在自己的捲動區內）',async()=>{
    const m=await browser.newPage({viewport:{width:390,height:844}});
    for(const r of ['index.html#visual/flyback','index.html#map','index.html#progress','middle.html#lesson/mid-boost/mid-boost-ccm']){
      await go(m,r);
      assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,r);
    }
    await m.close();
  });

  assert.deepEqual(errors,[],'page errors: '+errors.join(' | '));
}finally{await browser.close()}
if(failures.length){console.error('visual-smoke failures:',failures);process.exit(1)}
console.log('visual-smoke: all checks passed');
