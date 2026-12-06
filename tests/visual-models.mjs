/* Node regression for visual-circuits.js models, schematics and derivations.
 * Expected values are computed independently by numerically integrating the model's own
 * waveforms: inductor volt-second balance and output charge balance (Io = Vo/R). */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

await import('../visual-circuits.js');
const V=globalThis.EE_VISUAL_MODEL;
const N=20000;
function integrate(s,fn){let sum=0;for(let k=0;k<N;k++)sum+=fn(s,(k+0.5)/N);return sum/N;}
const close=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),msg+': '+a+' vs '+b);

const cases=[];
for(const topo of Object.keys(V.TOPOLOGIES)){
  const T=V.TOPOLOGIES[topo];
  for(const d of [0.1,0.3,0.5,0.7,0.85])for(const r of [T.rRange[0],T.defaults.r,T.rRange[1]])for(const l of [10e-6,T.defaults.l,400e-6])
    cases.push([topo,{d,r,l}]);
}
let ccm=0,dcm=0;
for(const [topo,p] of cases){
  const s=V.solve(topo,p),tag=topo+' '+JSON.stringify(p)+' '+s.mode;
  s.ccm?ccm++:dcm++;
  // 1. Volt-second balance on the inductor.
  close(integrate(s,V.inductorVoltageAt)*s.ts,0,1e-3*Math.max(Math.abs(s.vOn),1)*s.ts,'volt-second '+tag);
  // 2. Charge balance at the output: average current into C∥R equals Vo/R.
  close(integrate(s,V.outputCurrentAt),s.vo/s.params.r,2e-3,'charge balance '+tag);
  // 3. Current continuity and non-negativity (asynchronous diode).
  assert.ok(s.iMin>=-1e-9,'iL never negative '+tag);
  close(V.currentAt(s,0),V.currentAt(s,1-1e-12),1e-6,'periodic '+tag);
  if(!s.ccm){assert.ok(s.d3>0,'DCM has a zero interval '+tag);assert.equal(V.phaseAt(s,s.d+s.d2+s.d3/2),'zero');}
  else assert.ok(s.d3<1e-9,'CCM has no zero interval '+tag);
  // 4. CCM gains match the textbook ideal results.
  const n=topo==='flyback'?s.params.n:1,g=s.vo/s.params.vin,dd=s.d;
  if(s.ccm){
    const want={buck:dd,boost:1/(1-dd),buckboost:dd/(1-dd),flyback:dd/(1-dd)/n}[topo];
    close(g,want,1e-9,'CCM gain '+tag);
  }
}
assert.ok(ccm>20&&dcm>20,'cases cover both modes: '+ccm+' CCM / '+dcm+' DCM');

// Boundary: Buck defaults switch to DCM when R exceeds 2Lfs/(1−D).
const b=V.TOPOLOGIES.buck.defaults,rb=2*b.l*b.fs/(1-b.d);
assert.equal(V.solve('buck',{r:rb*0.98}).mode,'CCM');
assert.equal(V.solve('buck',{r:rb*1.02}).mode,'DCM');
assert.equal(V.solve('buck',{r:rb}).mode,'BCM');
// Default operating points are the CCM examples the panels describe.
for(const t of Object.keys(V.TOPOLOGIES))assert.equal(V.solve(t,{}).mode,'CCM',t+' default is CCM');

// Schematics: every flow path is closed and runs along wires or parts; conduct lists name real parts.
for(const [topo,c] of Object.entries(V.CIRCUITS)){
  const ids=new Set(c.parts.map(p=>p.id));
  for(const [k,pts] of Object.entries(c.flows)){
    assert.deepEqual(pts[0],pts[pts.length-1],topo+' '+k+' flow loop closed');
    for(let i=1;i<pts.length;i++)assert.ok(pts[i][0]===pts[i-1][0]||pts[i][1]===pts[i-1][1],topo+' '+k+' segment is axis-aligned');
  }
  for(const ph of ['on','off','zero'])c.conduct[ph].forEach(id=>assert.ok(ids.has(id),topo+' conduct '+id));
}

// Derivations: parts exist, intervals valid, and the final formula equals the model's CCM gain.
for(const [id,der] of Object.entries(V.DERIVATIONS)){
  const ids=new Set(V.CIRCUITS[der.topo].parts.map(p=>p.id));
  assert.ok(der.steps.length>=4,id);
  der.steps.forEach((s,i)=>{
    assert.ok(s.text&&s.tex&&s.plain,id+' step '+i);
    s.parts.forEach(p=>assert.ok(ids.has(p),id+' step '+i+' part '+p));
    assert.ok([null,'on','off','period'].includes(s.interval),id+' interval');
  });
}
// CCM-only derivations carry a DCM form that reproduces the model's Vo with the actual D2.
let dcmChecked=0;
for(const [id,der] of Object.entries(V.DERIVATIONS)){
  if(!der.ccmOnly)continue;
  assert.ok(der.dcm&&der.dcm.tex&&der.dcm.plain,id+' has a DCM form');
  for(const [topo,p] of cases){
    if(topo!==der.topo)continue;
    const s=V.solve(topo,p);
    if(s.ccm)continue;
    close(der.dcm.vo(s),s.vo,1e-9,id+' DCM Vo '+JSON.stringify(p));dcmChecked++;
  }
}
assert.ok(dcmChecked>=30,'DCM derivation checks: '+dcmChecked);
assert.equal(V.DERIVATIONS['buck-boundary'].ccmOnly,undefined,'boundary derivation is valid in both modes');
assert.match(V.DERIVATIONS['buck-vs'].steps.at(-2).plain,/Vo = D·Vin/);
assert.match(V.DERIVATIONS['boost-vs'].steps.at(-1).plain,/Vo = Vin \/ \(1 − D\)/);

// Lesson embeds point at real lessons and derivations of the same topology.
const ctx={window:{}};
const {runInNewContext}=await import('node:vm');
runInNewContext(readFileSync('data.js','utf8'),ctx);const up=ctx.window.EE_DATA;
runInNewContext(readFileSync('middle-data.js','utf8'),ctx);const mid=ctx.window.EE_DATA;
const lessons=new Set([up,mid].flatMap(D=>D.chapters.flatMap(c=>c.lessons.map(l=>l.id))));
for(const [lesson,[topo,deriv]] of Object.entries(V.LESSONS)){
  assert.ok(lessons.has(lesson),'embed lesson exists: '+lesson);
  assert.equal(V.DERIVATIONS[deriv].topo,topo,'derivation topology for '+lesson);
}
console.log('PASS visual models:',JSON.stringify({cases:cases.length,ccm,dcm,derivations:Object.keys(V.DERIVATIONS).length,embeds:Object.keys(V.LESSONS).length}));
