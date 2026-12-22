const { chromium } = require('playwright-core');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ acceptDownloads:true, viewport:{ width:1400,height:800 } });
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('file://'+path.resolve(__dirname,'../index.html'));
    await page.waitForSelector('body:not(.loading)');
    const plans=[];
    for (const seed of [1,2]) {
      const plan=await page.evaluate(async seed=>{
        const g=generateSong(seed,'Melodic EDM',id=>byId[id]?.bars);
        await loadDemo(g);
        return g.sections;
      },seed);
      plans.push(plan);
      assert(await page.evaluate(()=>state.melodies.some(m=>m.variation==='B')));
      const start=await page.evaluate(()=>state.clips.find(c=>c.track===4).bar);
      await page.evaluate(b=>play(b),start);
      await page.waitForFunction(()=>parseFloat(document.querySelector('#meter i').style.height)>1);
      await page.evaluate(()=>stop(0));
      const promise=page.waitForEvent('download');await page.evaluate(()=>exportWav());
      const download=await promise;
      const out=path.resolve(__dirname,'out');fs.mkdirSync(out,{recursive:true});
      const file=path.join(out,`melodic-variety-${seed}.wav`);await download.saveAs(file);
      const data=fs.readFileSync(file);let peak=0,clipped=0;
      for(let i=44;i<data.length;i+=2){const n=Math.abs(data.readInt16LE(i));peak=Math.max(peak,n);if(n>=32767)clipped++;}
      assert(peak>1000&&clipped/((data.length-44)/2)<.001,'Export levels');
    }
    assert.notStrictEqual(plans[0].map(s=>s.kind+s.bars).join(),plans[1].map(s=>s.kind+s.bars).join());
    fs.writeFileSync(path.resolve(__dirname,'out/generator-comparison.json'),JSON.stringify(plans,null,2));
    await page.reload();await page.waitForSelector('body:not(.loading)');
    assert(await page.locator('.clip').count()>0);
    assert.deepStrictEqual(errors,[]);
    console.log('ok: two different Melodic EDM arrangements, editable B variants, playback, export levels and reload');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
