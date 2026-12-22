const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');
// Pure generator checks, independent of browser, sample decoder and audio rendering.
const root = path.resolve(__dirname, '..');
const scope = { console }; scope.window = scope;
vm.createContext(scope);
for (const file of ['core.js','sounds.js','js/song-structure.js','generate.js']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),scope);
const report = vm.runInContext(`(() => {
  const library = Object.fromEntries(SOUNDS.map(s => [s.id,s.bars]));
  const reports = [];
  for (const style of GENERATOR_STYLES) {
    const structures = new Set(), arrangements = new Set(), transitions = new Set(), variations = new Set();
    let breakBars=0, grooveBars=0, vocalSongs=0;
    for (let seed=1;seed<=100;seed++) {
      const song = generateSong(seed,style,id=>library[id]);
      if (JSON.stringify(song)!==JSON.stringify(generateSong(seed,style,id=>library[id]))) throw Error('Non-deterministic seed');
      const length = song.sections.reduce((sum,s)=>sum+s.bars,0);
      if (![48,64].includes(length)) throw Error('Length');
      let at=0;
      for (const s of song.sections) {
        if (s.start!==at || s.bars%4 || s.bars<4) throw Error('Section boundary');
        at+=s.bars; transitions.add(s.transition);
        if(s.kind==='break') breakBars+=s.bars;
        if(s.kind==='groove') grooveBars+=s.bars;
      }
      structures.add(song.sections.map(s=>s.kind+s.bars).join('/'));
      const melodies=Object.fromEntries(song.melodies.map(m=>['Mel:'+m.id,m]));
      const occupied=Array.from({length:8},()=>new Set());
      for(const [track,parts] of song.song.entries()) for(const [id,bars] of parts) {
        const len=melodies[id]?.bars??library[id];
        if(!len) throw Error('Missing sample '+id);
        for(const bar of bars) for(let b=bar;b<bar+len;b++) {
          if(b<0||b>=length||occupied[track].has(b)) throw Error('Overlap/out of bounds');
          occupied[track].add(b);
        }
      }
      if(Math.max(...occupied.flatMap(s=>[...s]))!==length-1) throw Error('Song ends early');
      arrangements.add(Array.from({length:length/4},(_,i)=>occupied.map(s=>+s.has(i*4)).join('')).join('/'));
      if(occupied[7].size) vocalSongs++;
      for(const m of song.melodies) {
        if(!song.song.some(parts=>parts.some(([id])=>id==='Mel:'+m.id))) throw Error('Unused melody');
        if(m.variation) variations.add(m.variation);
        for(const n of m.notes) {
          if(n.midi<45||n.midi>81||n.step<0||n.len<1||n.step+n.len>64) throw Error('Note bounds');
          const pcs=[0,2,4].map(i=>[9,11,0,2,4,5,7][(PROGRESSIONS[song.tracks.prog][Math.floor(n.step/16)%4]+i)%7]);
          if(![9,11,0,2,4,5,7].includes(n.midi%12)||n.step%16===0&&!pcs.includes(n.midi%12)) throw Error('Harmony');
          if(m.notes.some(o=>o!==n&&o.midi===n.midi&&o.step<n.step+n.len&&n.step<o.step+o.len)) throw Error('Note overlap');
        }
      }
      const drops=song.sections.filter(s=>s.kind==='drop');
      if(drops.some((s,i)=>i&&s.recipe===drops[i-1].recipe)) throw Error('Repeated drop recipe');
      for(const pts of [song.tracks.fx[2].cut,song.tracks.fx[3].cut])
        if(pts.some((p,i)=>p[0]<0||p[0]>length||p[1]<0||p[1]>1||i&&p[0]<=pts[i-1][0])) throw Error('Automation');
    }
    reports.push({style,structures:structures.size,arrangements:arrangements.size,transitions:[...transitions].sort(),variations:[...variations].sort(),breakBars,grooveBars,vocalSongs});
  }
  return reports;
})()`,scope);
for(const r of report) {
  assert(r.structures>=20,JSON.stringify(r));
  assert(r.arrangements>=60,JSON.stringify(r));
  assert(r.transitions.length>=5,JSON.stringify(r));
  assert.deepStrictEqual(Array.from(r.variations),['A′','B']);
}
const trance=report.find(r=>r.style==='Trance'),house=report.find(r=>r.style==='House');
assert(trance.breakBars>house.breakBars);
assert(house.grooveBars>0);
assert.strictEqual(report.find(r=>r.style==='Melodic EDM').vocalSongs,0);
// Slow, multi-bar vocals must not extend a 48-bar plan beyond its final section.
vm.runInContext(`(() => {
  const library=Object.fromEntries(SOUNDS.map(s=>[s.id,s.bars]));
  const duration=id=>id.startsWith('Vocal:Stutter ') ? 4 : id.startsWith('Vocal:') ? 3 : library[id];
  for(const style of GENERATOR_STYLES) for(let seed=1;seed<=30;seed++) {
    const g=generateSong(seed,style,duration),end=g.sections.at(-1).start+g.sections.at(-1).bars;
    for(const parts of g.song) for(const [id,bars] of parts) for(const bar of bars)
      if(bar+(id.startsWith('Mel:')?4:duration(id))>end)throw Error('Vocal exceeds plan');
  }
})()`,scope);
console.log(JSON.stringify(report,null,2));
console.log('ok: 500 songs, structural and arrangement diversity, variants, harmony, boundaries and genre profiles');
