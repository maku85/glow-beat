// Classic script loaded before app.js. Shared bindings are initialized before use.
// --- transport ---
let playing = null, cursor = 0;

// Current position in bars; edits restart playback, so the song length stays fixed while playing.
function position() {
  if (!playing) return cursor;
  const { start, from, a, len } = playing, t = (ctx.currentTime - start) / barSec();
  return t < len - from ? from + Math.max(0, t) : a + (t - (len - from)) % (len - a);
}

function play(from = cursor) {
  stop();
  const [a, len] = loopRange ?? [0, songBars(state.clips, lenOf)];
  if (!len) return;
  if (from >= len || from < a) from = a;
  ctx.resume();
  playing = { start: ctx.currentTime + 0.05, from, a, len, sources: [] };
  schedule(from, playing.start);
  $('#play').textContent = '❚❚ Pause';
}

// Queue one pass of the song; the next pass is queued 1.5 s early so the loop is sample-accurate.
function schedule(from, when) {
  const p = playing, bs = barSec();
  const end = when + (p.len - from) * bs, loop = !!loopRange || $('#loop').checked; // a section always repeats
  for (const c of state.clips) {
    if (c.bar + lenOf(c) <= from || c.bar >= p.len) continue;
    const src = ctx.createBufferSource(), rate = rateOf(c);
    src.buffer = buffers[c.sampleId]; src.playbackRate.value = rate; src.connect(mixer.tracks[c.track].vol);
    src.start(when + Math.max(0, c.bar - from) * bs, Math.max(0, from - c.bar) * bs * rate);
    src.stop(Math.min(end, when + (c.bar + lenOf(c) - from) * bs)); // a slowed sound is longer than its block
    p.sources.push(src);
  }
  scheduleDuck(mixer, from, p.len, when, bs);
  scheduleFilter(mixer, from, p.len, when, bs);
  p.timer = setTimeout(() => loop ? schedule(p.a, end) : stop(p.a), (end - ctx.currentTime - (loop ? 1.5 : 0)) * 1000);
}

function stop(at) {
  if (playing) {
    clearTimeout(playing.timer); playing.sources.forEach(s => s.stop()); playing = null;
    mixer.tracks.forEach(t => { t.duck.gain.cancelScheduledValues(0); t.duck.gain.value = 1; t.filt.frequency.cancelScheduledValues(0); t.filt.frequency.value = cutHz(ctx, 1); });
  }
  if (at !== undefined) cursor = at;
  $('#play').textContent = '▶ Play';
}

const togglePlay = () => playing ? stop(position()) : play();
const seek = bar => playing ? play(bar) : (cursor = bar);

