// Project file validation. Uses the shared track limits and harmony definitions.
// A file or link comes from anyone: rebuild every field from what is valid, drop the rest.
function readProject(d) {
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  const num = (x, lo, hi) => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo;
  const text = (x, def) => typeof x === 'string' && x.trim() ? x.trim().slice(0, 40) : def;
  const cut = pts => { const bars = new Set(); return (Array.isArray(pts) ? pts : []) // one point per bar, sorted
    .filter(p => Array.isArray(p) && int(p[0], 0, BARS) && Number.isFinite(p[1]) && !bars.has(p[0]) && bars.add(p[0]))
    .map(p => [p[0], num(p[1], 0, 1)]).sort((a, b) => a[0] - b[0]); };
  if (d?.glowbeat !== 1 || !Array.isArray(d.clips) || !Array.isArray(d.fx)) throw new Error('not a Glowbeat project');
  const n = Math.min(Math.max(d.fx.length, MIN_TRACKS), MAX_TRACKS), at = (a, i) => Array.isArray(a) ? a[i] : undefined;
  return {
    title: text(d.title, 'Shared project'),
    bpm: int(d.bpm, 60, 200) ? d.bpm : 120,
    key: int(d.key, -5, 6) ? d.key : 0,
    prog: int(d.prog, 0, PROGRESSIONS.length - 1) ? d.prog : 0,
    fx: Array.from({ length: n }, (_, i) => { const f = d.fx[i] ?? {}; return { rev: num(f.rev, 0, 1), del: num(f.del, 0, 1), sc: f.sc === true, robot: num(f.robot, 0, 1), cut: cut(f.cut) }; }),
    names: Array.from({ length: n }, (_, i) => text(at(d.names, i), `Track ${i + 1}`)),
    vol: Array.from({ length: n }, (_, i) => Number.isFinite(at(d.vol, i)) ? num(at(d.vol, i), 0, 1) : 0.8),
    mute: Array.from({ length: n }, (_, i) => at(d.mute, i) === true),
    clips: d.clips.filter(c => typeof c?.sampleId === 'string' && c.sampleId.length < 300 && int(c.track, 0, n - 1) && int(c.bar, 0, BARS - 1))
      .map(c => ({ sampleId: c.sampleId, track: c.track, bar: c.bar, ...(int(c.pitch, -12, 12) && c.pitch ? { pitch: c.pitch } : {}) })),
    melodies: (Array.isArray(d.melodies) ? d.melodies : []).filter(m => int(m?.id, 1, Number.MAX_SAFE_INTEGER) && [1, 2, 4, 8].includes(m.bars) && Array.isArray(m.notes)).map(m => ({
      id: m.id, name: text(m.name, 'Melody'), inst: text(m.inst, 'Supersaw'), bars: m.bars, ...(int(m.prog, 1, PROGRESSIONS.length - 1) ? { prog: m.prog } : {}),
      notes: m.notes.filter(x => int(x?.midi, 0, 127) && int(x.step, 0, m.bars * 16 - 1) && int(x.len, 1, m.bars * 16)).map(x => ({ midi: x.midi, step: x.step, len: x.len })),
    })),
  };
}
