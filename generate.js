// Song generator: a random song, with melodies written for it, that follows the rules of the lessons. Chance only picks among sounds that suit
// each role; the structure, the transitions and the effects follow the shape of a dance track. Every built-in loop
// follows the project's chords, so any pick fits together. Pure: generateSong(seed, style, barsOf) -> the same
// { title, bpm, song, tracks, melodies } shape as DEMOS, where barsOf(id) is a sound's length in bars, undefined if missing.
(function () {
  // mulberry32: a small seeded generator, so a seed always gives the same song
  const rng = seed => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  // Pools per role. Each has built-in sounds, so a role is never empty without the Surge sounds (sounds/).
  // inst: the instruments a written melody may use, a built-in one first. Left out: those much louder than the
  // loops by RMS (Square Lead, Trancy, Bass Saw, Sub Bass, FM Bass 1; Organ and House Organ as chords, bells as arps).
  const STYLES = {
    Trance: {
      inst: { lead: ['Supersaw', 'Classic Lead 1'], bass: ['Pluck Bass', 'Rubber Bass'], theme: ['FM Bells', 'Keys', 'Bell 1', 'Nice Pluck 1'], chords: ['Stab', 'Pluck', 'Supersaw'], arp: ['Pluck', 'Nice Pluck 1'] },
      bpm: [138, 140], kick: ['Drum:Kick 4/4', 'Drum:Tech Kick', 'Drum:Kick 909'], beat: ['Drum:Beat Trance', 'Drum:Tech Beat'],
      hats: ['Drum:Hat 16th', 'Drum:Hat 8th', 'Drum:Shaker 16th'], bass: ['Bass:Rubber Offbeat', 'Bass:Bass Offbeat', 'Bass:Rolling Bass', 'Bass:Italo Octave Bass'],
      chords: ['Synth:Supersaw Chords', 'Synth:Gated Pad', 'Synth:Trance Gate', 'Synth:DX Chords'], pad: ['Synth:Pad', 'Synth:Strings', 'Synth:Shimmer Pad', 'Synth:Choir Pad'],
      lead: ['Lead:Supersaw', 'Lead:Classic Riff', 'Lead:Trance Pluck', 'Lead:Melody', 'Lead:Hook'], riff: ['Synth:Trance Arp', 'Synth:Arp', 'Synth:Pluck'],
      theme: ['Synth:FM Bells', 'Synth:Keys', 'Synth:Vox Chop Aah'],
    },
    House: {
      inst: { lead: ['Pluck', 'DX EP', 'Nice Pluck 1', 'House Organ'], bass: ['Organ', 'Pluck Bass'], theme: ['E-Piano', 'Keys', 'DX EP'], chords: ['E-Piano', 'Keys', 'DX EP'], arp: ['Pluck', 'Keys', 'Nice Pluck 1'] },
      bpm: [120, 128], kick: ['Drum:Kick 909', 'Drum:Kick 4/4'], beat: ['Drum:Beat House', 'Drum:Punch Groove'], hats: ['Drum:Open Hat', 'Drum:Shaker 16th', 'Drum:Ride'],
      bass: ['Bass:Bass Groove', 'Bass:Organ Bass', 'Bass:FM Roll', 'Bass:Donk'], chords: ['Synth:House Organ Stab', 'Synth:Deep Organ Stabs', 'Synth:Piano House', 'Synth:Stab'],
      pad: ['Synth:Pad', 'Synth:Strings', 'Synth:Vox Chop Ooh'], lead: ['Lead:Hook', 'Lead:Chiptune', 'Lead:Scream Hook'], riff: ['Synth:Vox Chop Aah', 'Synth:Pluck', 'Synth:Keys'],
      theme: ['Synth:Keys', 'Synth:FM Bells'],
    },
    'Melodic EDM': {
      inst: { lead: ['Pluck', 'Supersaw'], bass: ['Pluck Bass'], theme: ['E-Piano'], chords: ['Supersaw', 'Keys'], arp: ['Pluck'] },
      bpm: [90, 100], kick: ['Drum:Kick 4/4', 'Drum:Kick 909'], beat: ['Drum:Melodic Beat'],
      hats: ['Drum:Hat 8th', 'Drum:Shaker 16th'], bass: ['Bass:Pluck Bass', 'Bass:Bass Root'],
      chords: ['Synth:Supersaw Chords'], pad: ['Synth:Pad', 'Synth:Strings', 'Synth:Choir Pad'],
      lead: ['Lead:Melody'], riff: ['Synth:Pluck'], theme: ['Synth:Keys'],
    },
    'Stutter House': {
      inst: { lead: ['Keys', 'Pluck'], bass: ['Pluck Bass', 'Organ'], theme: ['E-Piano', 'Keys'], chords: ['Stutter Keys'], arp: ['Pluck'] },
      bpm: [124, 128], kick: ['Drum:Kick 909', 'Drum:Kick 4/4'], beat: ['Drum:Beat House'],
      hats: ['Drum:Shaker 16th', 'Drum:Hat 8th', 'Drum:Open Hat'], bass: ['Bass:Pluck Bass', 'Bass:Organ Bass'],
      chords: ['Synth:Piano House'], pad: ['Synth:Pad', 'Synth:Choir Pad'],
      lead: ['Synth:Keys'], riff: ['Synth:Vox Chop Ooh', 'Synth:Vox Chop Aah'], theme: ['Synth:Keys'],
    },
    Acid: {
      inst: { lead: ['Hoover', 'Scream Lead'], bass: ['Acid 303', 'Acidofil'], theme: ['FM Bells', 'Bell 1'], chords: ['Stab', 'Keys'], arp: ['Pluck', 'Nice Pluck 1'] },
      bpm: [128], kick: ['Drum:Tech Kick', 'Drum:Kick Rumble', 'Drum:Kick 4/4'], beat: ['Drum:Punch Groove', 'Drum:Tech Beat', 'Drum:Beat House'], hats: ['Drum:Hat 16th', 'Drum:Open Hat'],
      bass: ['Bass:Acid Line', 'Bass:Acidofil Line', 'Bass:Reese', 'Bass:Wobble'], chords: ['Synth:Deep Organ Stabs', 'Synth:Stab', 'Synth:Strings'], pad: ['Synth:Strings', 'Synth:Pad'],
      lead: ['Lead:Scream Hook', 'Lead:Hoover', 'Lead:Hook'], riff: ['Synth:Trance Arp', 'Synth:Arp'], theme: ['Synth:FM Bells'],
    },
  };
  const studioPalette = {
    Trance: { lead: ['Surge Air Lead'], bass: ['Surge Round Sub'], theme: ['Surge Glass Bell'], chords: ['Surge Warm Pad'], arp: ['Surge Saw Pluck'] },
    House: { lead: ['Surge Soft EP'], bass: ['Surge FM Body'], theme: ['Surge Soft EP'], chords: ['Surge Soft EP'], arp: ['Surge Glass Bell'] },
    Acid: { lead: ['Surge Air Lead'], bass: ['Surge Acid Voice'], theme: ['Surge Glass Bell'], chords: ['Surge Soft EP'], arp: ['Surge Saw Pluck'] },
    'Stutter House': { lead: ['Surge Glass Bell'], bass: ['Surge Round Sub'], theme: ['Surge Soft EP'], chords: ['Stutter Keys'], arp: ['Surge Saw Pluck'] },
    'Melodic EDM': { lead: ['Surge Glass Bell', 'Surge Air Lead'], bass: ['Surge Round Sub'], theme: ['Surge Soft EP'], chords: ['Surge Warm Pad'], arp: ['Surge Saw Pluck'] },
  };
  for (const [style, parts] of Object.entries(studioPalette)) for (const [part, names] of Object.entries(parts))
    STYLES[style].inst[part] = [...new Set([...STYLES[style].inst[part], ...names])];
  for (const style of Object.values(STYLES)) style.pad.push('Synth:Studio Warm Chords');
  STYLES.Trance.riff.push('Synth:Studio Trance Pluck');
  STYLES.House.beat.push('Drum:Studio House Beat'); STYLES.House.bass.push('Bass:Studio FM Groove');
  STYLES.Acid.bass.push('Bass:Studio Acid Pulse');
  STYLES['Stutter House'].beat.push('Drum:Studio House Beat');
  STYLES['Melodic EDM'].beat.push('Drum:Studio Melodic Beat');
  // Structures, 48 or 64 bars (the grid holds 64): [section, bars]. An intro or break straight into a drop
  // gets the build-up's riser and snare roll itself.
  /** @type {[string, number][][]} */
  const FORMS = [
    [['intro', 8], ['build', 8], ['drop', 16], ['break', 8], ['build', 8], ['drop', 16]],
    [['intro', 8], ['build', 8], ['drop', 16], ['break', 16], ['drop', 16]],
    [['intro', 16], ['build', 8], ['drop', 16], ['break', 8], ['drop', 16]],
    [['intro', 8], ['build', 8], ['drop', 16], ['break', 8], ['build', 8], ['drop', 8], ['outro', 8]],
    [['intro', 8], ['build', 8], ['drop', 8], ['break', 8], ['drop', 16]],
    [['intro', 8], ['drop', 8], ['break', 8], ['build', 8], ['drop', 16]],
  ];
  const FILLS = ['Drum:Tom Fill', 'Drum:Synth Tom Fill', 'Drum:Studio Tom Fill'];
  const SHOUTS = ['Vocal:Yeah', 'Vocal:Hey', 'Vocal:Come on', "Vocal:Let's go", 'Vocal:Everybody', 'Vocal:Put your hands up', 'Vocal:Drop the beat', 'Vocal:Party people'];
  const KICK = 0, HATS = 1, BASS = 2, CHORDS = 3, LEAD = 4, RIFF = 5, FX = 6, VOX = 7;


  // Written melodies, over Am F C G in A minor (one chord per bar) like every sound, then moved onto the song's chords.
  const TONES = [[9, 0, 4], [5, 9, 0], [0, 4, 7], [7, 11, 2]]; // pitch classes of each bar's chord
  const SCALE = [0, 2, 3, 5, 7, 8, 10].map(o => (9 + o) % 12);
  const within = (pcs, lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter(m => pcs.includes(m % 12));
  const near = (list, m) => [...list].sort((a, b) => Math.abs(a - m) - Math.abs(b - m));
  const snap = (m, bar) => near(within(TONES[bar], 60, 88), m)[0];
  // A hook: bars 1-2 call, bars 3-4 answer with the same rhythm and contour, landing on a long note of the last chord.
  const RHYTHMS = [[0, 3, 6, 8, 10, 12], [0, 2, 4, 6, 8, 10, 12, 14], [0, 3, 6, 10, 12], [0, 4, 6, 8, 11, 14], [2, 4, 6, 10, 12, 14], [0, 3, 6, 8, 12]];
  function hook(r) {
    const scale = within(SCALE, 67, 86), rhythm = RHYTHMS[Math.floor(r() * RHYTHMS.length)];
    let prev = 76;
    const bar = b => rhythm.map((step, i) => {
      if (step % 4 === 0) prev = near(within(TONES[b], 67, 86), prev)[Math.floor(r() * 2)]; // on the beat: one of the two nearest chord tones
      else prev = scale[Math.min(scale.length - 1, Math.max(0, scale.indexOf(prev) + [-2, -1, 1, 2][Math.floor(r() * 4)]))]; // off the beat: a step or two
      return { midi: prev, step: b * 16 + step, len: Math.min(4, (rhythm[i + 1] ?? 16) - step) };
    });
    const call = [...bar(0), ...bar(1)];
    const answer = call.filter(n => n.step + n.len <= 24).map(n => ({ ...n, step: n.step + 32, midi: n.step % 4 ? n.midi : snap(n.midi, (n.step >> 4) + 2) }));
    return [...call, ...answer, { midi: snap(answer.at(-1)?.midi ?? 74, 3), step: 56, len: 8 }];
  }
  // A repeated five-note contour, with a higher answer and a sustained resolution.
  function melodicHook(r) {
    const rhythm = [0, 4, 8, 11, 14], shape = r() < 0.5 ? [4, 2, 0, 2, 4] : [0, 2, 4, 3, 2];
    const scale = within(SCALE, 67, 84);
    const notes = TONES.flatMap((tones, b) => rhythm.map((step, i) => {
      const target = scale[Math.min(scale.length - 1, shape[i] + (b >= 2 ? 2 : 0))];
      return { midi: near(within(step % 4 === 0 ? tones : SCALE, 67, 84), target)[0], step: b * 16 + step, len: (rhythm[i + 1] ?? 16) - step };
    }));
    return notes.filter(n => n.step < 56).concat({ midi: snap(notes.at(-1).midi, 3), step: 56, len: 8 });
  }
  // Sparse chord-tone motif leaves the repeating vocal and gated chords in front.
  function stutterHook(r) {
    const pattern = r() < 0.5 ? [0, 6, 12] : [0, 8, 14];
    return TONES.flatMap((tones, b) => pattern.map((step, i) => ({
      midi: near(within([tones[i % 3]], 64, 79), 72)[0], step: b * 16 + step, len: 2,
    })));
  }
  // A bass line: one pattern repeated on each bar's root. '1' root, 'o' octave up, '5' fifth, '-' holds, '.' rest.
  const BASSES = { 'Melodic EDM': ['1-----..1---..o.', '1---..1.1-----..', '1-------1-------'], 'Stutter House': ['1---....1--...1.', '1--...1.1---....', '1-----..1--...1.'], Trance: ['..1-..1-..1-..1-', '.111.111.111.111', '..1-..o-..1-..o-'], House: ['1..1..o-..1.1-o.', '1-.o..1-.o..1..o', '..1-..1-..1-..1-'] };
  function bassLine(r, style) {
    const p = BASSES[style]?.[Math.floor(r() * 3)] ?? Array.from({ length: 16 }, (_, i) => i ? '1o5.-'[Math.floor(r() * 5)] : '1').join(''); // acid: a random 16th line
    const roots = style === 'Acid' ? [45, 53, 48, 55] : [45, 41, 48, 43], notes = []; // acid stays high, where its filter squelches
    roots.forEach((root, b) => [...p].forEach((k, i) => {
      const last = notes.at(-1);
      if (k === '-') { if (last && last.step + last.len === b * 16 + i) last.len++; }
      else if (k !== '.') notes.push({ midi: root + { 1: 0, o: 12, 5: 7 }[k], step: b * 16 + i, len: 1 });
    }));
    return notes;
  }
  // Chords: the bar's triad an octave up, on a rhythm. 'x' strikes, '-' holds, '.' rest.
  const STRUMS = { 'Melodic EDM': ['x-------x-------', 'x---------------'], 'Stutter House': ['xxx.x.x.xxx.x.x.', 'x.xx..x.x.xx.xx.'], Trance: ['x-x-x-x-x-x-x-x-', 'x--x--x-x--x--x-', '..x-..x-..x-..x-'], House: ['..x-..x-..x-..x-', 'x-.x..x-.x..x...', '.x..x..x..x.x...'], Acid: ['..x-..x-..x-..x-', 'x..x..x...x..x..'] };
  const CHORD0 = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]]; // Am F C G as the loops voice them
  const rhythm = p => [...p].flatMap((k, i) => k === 'x' ? [[i, 1 + (p.slice(i + 1).match(/^-*/)?.[0].length ?? 0)]] : []); // [step, len]
  const chordPart = (r, style) => {
    const strum = rhythm(STRUMS[style][Math.floor(r() * STRUMS[style].length)]);
    return CHORD0.flatMap((ch, b) => strum.flatMap(([i, len]) => ch.map(m => ({ midi: m + 12, step: b * 16 + i, len }))));
  };
  // An arpeggio over the bar's chord: 16ths or 8ths, up, down or bouncing, with the octave on top.
  const ARPS = [[0, 1, 2, 3], [3, 2, 1, 0], [0, 2, 1, 2], [0, 1, 2, 1], [0, 1, 3, 2]];
  const arp = r => {
    const order = ARPS[Math.floor(r() * ARPS.length)], len = r() < 0.6 ? 1 : 2;
    return CHORD0.flatMap((ch, b) => Array.from({ length: 16 / len }, (_, k) => ({ midi: [...ch, ch[0] + 12][order[k % 4]] + 12, step: b * 16 + k * len, len })));
  };
  // A break theme: chord tones every half or whole bar, each bar starting higher and falling.
  function theme(r) {
    const every = r() < 0.5 ? 8 : 16, notes = [];
    let prev = 76;
    for (let s = 0; s < 64; s += every) {
      prev = near(within(TONES[s >> 4], 64, 84), prev + (s % 16 ? -3 : 4))[Math.floor(r() * 2)];
      notes.push({ midi: prev, step: s, len: every });
    }
    return notes;
  }

  window.GENERATOR_STYLES = Object.keys(STYLES);
  window.generateSong = (seed, style, barsOf) => {
    const r = rng(seed), S = STYLES[style] ?? STYLES.Trance, lib = barsOf, stutter = style === 'Stutter House', melodic = style === 'Melodic EDM';
    barsOf = id => id.startsWith('Mel:g') ? 4 : lib(id); // the melodies written below
    const pick = pool => { const ok = pool.filter(id => barsOf(id)); return ok[Math.floor(r() * ok.length)]; };
    const two = pool => { const a = pick(pool), rest = pool.filter(id => id !== a); return [a, pick(rest) ?? a]; }; // drop 2 changes the bass
    const sound = {
      kick: pick(S.kick), beat: pick(S.beat), hats: two(S.hats), fill: pick(FILLS), bass: two(S.bass), chords: pick(S.chords), pad: pick(S.pad),
      lead: pick(S.lead), riff: pick(S.riff), theme: pick(S.theme), shouts: melodic ? [] : SHOUTS.filter(id => barsOf(id)),
    };
    const key = Math.floor(r() * 12) - 5, prog = Math.floor(r() * 4), melodies = [];
    const write = (part, insts, notes) => {
      const ok = insts.filter(i => INSTRUMENTS.includes(i)), id = 'g' + (melodies.length + 1);
      melodies.push({ id, name: `${style} #${seed} · ${part}`, inst: ok[Math.floor(r() * ok.length)], bars: 4, notes: fitNotes(notes, 0, prog).map(n => stutter || melodic ? { ...n, midi: n.midi < 45 ? n.midi + 12 : n.midi > 81 ? n.midi - 12 : n.midi } : n), ...(prog ? { prog } : {}), gen: true });
      return 'Mel:' + id;
    };
    const mainHook = melodic ? melodicHook(r) : null;
    if (r() < 0.6 || stutter || melodic) sound.lead = write('Hook', S.inst.lead, melodic ? mainHook : stutter ? stutterHook(r) : hook(r));
    if (r() < 0.4 || stutter || melodic) sound.bass[0] = write('Bass', S.inst.bass, bassLine(r, style)); // the second drop keeps its other bass
    if (r() < 0.5 || melodic) sound.theme = write('Theme', S.inst.theme, melodic ? mainHook.filter(n => n.step % 8 === 0).map(n => ({ ...n, len: 8 })) : theme(r));
    if (r() < 0.4 || stutter || melodic) sound.chords = write('Chords', S.inst.chords, chordPart(r, style));
    if (r() < 0.4) sound.riff = write('Arp', S.inst.arp, arp(r));
    // One clip at a time, never over another: what comes first wins, so the order below is the priority.
    const used = Array.from({ length: 8 }, () => Array(64).fill(false)), clips = [];
    const put = (id, track, bar) => {
      if (!id || !barsOf(id)) return false;
      const len = Math.max(barsOf(id), id.startsWith('Vocal:') ? 2 : 1); // vocals get longer at slower tempos
      if (bar < 0 || bar + barsOf(id) > 64 || used[track].slice(bar, bar + len).some(Boolean)) return false;
      used[track].fill(true, bar, Math.min(64, bar + len));
      clips.push([id, track, bar]);
      return true;
    };
    const fill = (id, track, from, to) => { if (id) for (let b = from; b + barsOf(id) <= to; b += barsOf(id)) put(id, track, b); };
    const shout = bar => sound.shouts.length && put(sound.shouts[Math.floor(r() * sound.shouts.length)], VOX, bar);

    const vocalLoop = stutter ? (pick(['Vocal:Stutter Everybody', 'Vocal:Stutter Listen']) ?? pick(['Synth:Vox Chop Ooh', 'Synth:Vox Chop Aah'])) : null;
    const forms = stutter || melodic ? [FORMS[0], FORMS[4]] : FORMS;
    const form = forms[Math.floor(r() * forms.length)], bassCut = [], chordCut = [];
    let at = 0, drops = 0, builds = 0;
    form.forEach(([kind, len], i) => {
      const s = at, e = at + len, next = form[i + 1]?.[0];
      at = e;
      if (kind === 'intro') {
        if (next === 'drop') { put(stutter ? 'FX:Noise Sweep Up' : 'FX:Riser 8', FX, e - (stutter ? 1 : 8)); !stutter && put('Drum:Snare Roll', HATS, e - 4); }
        fill(sound.kick, KICK, s, e);
        fill(sound.hats[0], HATS, s + len / 2, e);
        if (r() < 0.5) fill(sound.pad, CHORDS, s, e);
        if (melodic) fill(sound.theme, LEAD, s + len / 2, e);
        else if (stutter) put(vocalLoop, VOX, s + len / 2); else put('Vocal:Listen', VOX, s);
      } else if (kind === 'build') {
        !stutter && put('Drum:Snare Roll', HATS, e - 4);
        fill(builds ? sound.kick : sound.beat, KICK, s, e); // the second build-up starts thinner: kick only
        fill(sound.hats[0], HATS, s, e - 4);
        fill(sound.bass[0], BASS, s, e);
        if (r() < 0.6) fill(sound.riff, RIFF, s + len / 2, e);
        put(stutter ? 'FX:Noise Sweep Up' : 'FX:Riser 8', FX, e - (stutter ? 1 : 8));
        if (stutter) fill(vocalLoop, VOX, s, e); else shout(e - 2);
        if (bassCut.length) bassCut.push([s - 1, 1]);
        bassCut.push([s, 0.25], [e, 1]); // the bass opens up towards the drop
        builds++;
      } else if (kind === 'drop') {
        fill(sound.beat, KICK, s, e);
        for (let b = s + 7; b < e - 1; b += 8) put(sound.fill, HATS, b); // a fill closing each 8-bar phrase inside the drop
        fill(sound.hats[0], HATS, s, s + len / 2);
        fill(sound.hats[1], HATS, s + len / 2, e); // halfway the hats change
        fill(sound.bass[drops ? 1 : 0], BASS, s, e);
        fill(sound.chords, CHORDS, s, e);
        fill(sound.lead, LEAD, stutter ? s + len / 2 : s, e);
        if (!melodic || drops) fill(sound.riff, RIFF, melodic ? s + len / 2 : drops ? s : s + len / 2, e); // the first drop adds the riff halfway
        put('FX:Crash', FX, s); put('FX:Impact', FX, s + 8);
        if (stutter) fill(vocalLoop, VOX, s, e); else shout(s + 4); // the build-up already shouted into the drop
        drops++;
      } else if (kind === 'outro') { // the intro backwards: the beat thins out to the kick
        put('FX:Downlifter', FX, s);
        fill(sound.kick, KICK, s, e);
        fill(sound.hats[0], HATS, s, s + len / 2);
        fill(sound.pad, CHORDS, s, e);
        chordCut.push([s - 1, 1], [e, 0.3]);
      } else { // break: no drums, a pad and a theme, the filter closed on the chords
        if (next === 'drop') { put(stutter ? 'FX:Noise Sweep Up' : 'FX:Riser 8', FX, e - (stutter ? 1 : 8)); !stutter && put('Drum:Snare Roll', HATS, e - 4); }
        put('FX:Downlifter', FX, s);
        fill(sound.pad, CHORDS, s, e);
        if (r() < 0.7 || sound.theme.startsWith('Mel:')) fill(sound.theme, LEAD, s, e); // a written theme is always heard
        if (stutter) put(vocalLoop, VOX, s + len / 2); else if (!melodic) put('Vocal:Listen', VOX, s) || shout(s);
        chordCut.push([s - 1, 1], [s, 0.4], [e - 1, 0.4], [e, 1]);
      }
    });
    const fx = [{}, { rev: 0.1 }, { sc: true, cut: bassCut }, { rev: 0.35, sc: true, cut: chordCut }, { rev: 0.3, del: 0.35 },
      { rev: 0.2, del: 0.25, sc: true }, { rev: 0.35 }, { rev: 0.3, del: 0.2, robot: r() < 0.25 ? 0.6 : 0 }];
    if (stutter) { fx[3].rev = 0.15; fx[4].rev = 0.15; fx[4].del = 0.1; fx[5].rev = 0.1; fx[5].del = 0.1; }
    if (melodic) { fx[4].rev = 0.25; fx[4].del = 0.2; fx[3].rev = 0.3; }
    const song = Array.from({ length: 8 }, (_, t) => [...Map.groupBy(clips.filter(c => c[1] === t), c => c[0])].map(([id, cs]) => [id, cs.map(c => c[2])]));
    return {
      title: `${style} #${seed}`, bpm: S.bpm[Math.floor(r() * S.bpm.length)], song, melodies,
      tracks: { names: ['Kick', 'Hats', 'Bass', 'Chords', 'Lead', 'Riff', 'FX', 'Vocals'], fx, key, prog,
        vol: melodic ? [0.7, 0.5, 0.6, 0.45, 0.6, 0.3, 0.45, 0.5] : stutter ? [0.7, 0.5, 0.65, 0.65, 0.4, 0.35, 0.45, 0.65] : [0.8, 0.8, 0.8, 0.8, sound.lead.startsWith('Mel:') ? 0.6 : 0.8, 0.8, 0.8, 0.8] }, // a written hook plays louder than the lead loops
    };
  };
})();
