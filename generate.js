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
    style = STYLES[style] ? style : 'Trance';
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
      melodies.push({ id, name: `${style} #${seed} · ${part}`, inst: ok[Math.floor(r() * ok.length)], bars: 4, notes: fitNotes(notes, 0, prog).map(n => ({ ...n, midi: n.midi < 45 ? n.midi + 12 : n.midi > 81 ? n.midi - 12 : n.midi })), ...(prog ? { prog } : {}), gen: true });
      return 'Mel:' + id;
    };
    const mainHook = melodic ? melodicHook(r) : null;
    sound.lead = write('Hook', S.inst.lead, melodic ? mainHook : stutter ? stutterHook(r) : hook(r));
    sound.bass[0] = write('Bass', S.inst.bass, bassLine(r, style)); // the second drop keeps its other bass
    if (r() < 0.5 || melodic) sound.theme = write('Theme', S.inst.theme, melodic ? mainHook.filter(n => n.step % 8 === 0).map(n => ({ ...n, len: 8 })) : theme(r));
    if (r() < 0.4 || stutter || melodic) sound.chords = write('Chords', S.inst.chords, chordPart(r, style));
    if (r() < 0.4) sound.riff = write('Arp', S.inst.arp, arp(r));
    // One clip at a time, never over another: what comes first wins, so the order below is the priority.
    const used = Array.from({ length: 8 }, () => Array(64).fill(false)), clips = [];
    let songEnd = 64;
    const put = (id, track, bar) => {
      if (!id || !barsOf(id)) return false;
      const len = Math.max(barsOf(id), id.startsWith('Vocal:') ? 4 : 1); // Reserve room for bundled speech when the next project changes tempo.
      if (bar < 0 || bar + len > songEnd || used[track].slice(bar, bar + len).some(Boolean)) return false;
      used[track].fill(true, bar, Math.min(64, bar + len));
      clips.push([id, track, bar]);
      return true;
    };
    const fill = (id, track, from, to) => { if (id) for (let b = from; b + barsOf(id) <= to; b += barsOf(id)) put(id, track, b); };
    const shout = bar => sound.shouts.length && put(sound.shouts[Math.floor(r() * sound.shouts.length)], VOX, bar);

    const vocalChoices = ['Vocal:Stutter Everybody', 'Vocal:Stutter Listen'].filter(id => barsOf(id));
    const vocalLoop = stutter ? (pick(vocalChoices) ?? pick(['Synth:Vox Chop Ooh', 'Synth:Vox Chop Aah'])) : null;
    const sections = SongStructure.create(r, style).map(section => ({ ...section, recipe: '', transition: 'none' }));
    songEnd = sections.at(-1).start + sections.at(-1).bars;
    const bassCut = [], chordCut = [], variants = new Map(), uses = new Map();
    const chordPCs = bar => [0,2,4].map(i => SCALE[(PROGRESSIONS[prog][bar % 4] + i) % 7]);
    const variation = (id, kind) => {
      const original = melodies.find(m => 'Mel:' + m.id === id);
      if (!original || kind === 'A') return id;
      const key = id + kind;
      if (variants.has(key)) return variants.get(key);
      const notes = original.notes.flatMap((note, i) => {
        // Keep the opening motif; vary its answer and the ends of phrases.
        if (note.step < (kind === 'B' ? 32 : 48)) return [{ ...note }];
        if (note.step % 4 && i % (kind === 'B' ? 3 : 5) === 0) return [];
        let step = note.step;
        if (kind === 'B' && step % 4 && step % 16 < 14) step++;
        const pcs = step % 4 === 0 ? chordPCs(Math.floor(step / 16)) : SCALE;
        const target = kind === 'B' ? note.midi + (i % 2 ? 3 : -2) : note.midi + 12;
        const midi = near(within(pcs, 45, 81), Math.min(81, target))[0];
        return [{ midi, step, len: Math.min(64 - step, Math.max(1, Math.ceil(note.len * (kind === 'B' ? .5 : .75)))) }];
      }).sort((a,b) => a.step - b.step || a.midi - b.midi);
      // Moving a note can meet another of the same pitch. Keep one attack and shorten its predecessor.
      const clean = [];
      for (const n of notes) {
        const prev = clean.findLast(x => x.midi === n.midi);
        if (prev?.step === n.step) continue;
        if (prev && prev.step + prev.len > n.step) prev.len = n.step - prev.step;
        clean.push(n);
      }
      const mid = 'g' + (melodies.length + 1);
      melodies.push({ ...original, id: mid, name: original.name + ' · ' + kind, notes: clean, variation: kind });
      const result = 'Mel:' + mid; variants.set(key, result); return result;
    };
    const part = (id, later, phrase) => {
      if (!id) return id;
      const count = uses.get(id) ?? 0; uses.set(id, count + 1);
      return variation(id, !count ? 'A' : later && phrase % 2 === 0 ? 'B' : phrase % 2 ? 'A′' : 'A');
    };
    const curve = (points, bar, value) => {
      const previous = points.findIndex(p => p[0] === bar);
      if (previous >= 0) points[previous] = [bar, value]; else points.push([bar, value]);
    };
    const transitionTypes = {
      Trance: ['riser','snare','reverse','filter','drum-stop'],
      House: ['filter','fill','reverse','drum-stop','vocal'],
      Acid: ['filter','fill','riser','drum-stop'],
      'Stutter House': ['vocal','filter','reverse','drum-stop'],
      'Melodic EDM': ['riser','reverse','filter','drum-stop'],
    };
    let drops = 0, lastRecipe = '';
    sections.forEach((section, index) => {
      const { kind, start: s, bars: len } = section, e = s + len, phrases = len / 4;
      const next = sections[index + 1]?.kind;
      if (next === 'drop' || next === 'build') {
        const options = transitionTypes[style].filter(t => t !== 'vocal' || stutter || sound.shouts.length);
        section.transition = options[Math.floor(r() * options.length)];
      }
      const transition = section.transition;
      if (transition === 'riser') put(len >= 8 ? 'FX:Riser 8' : 'FX:Noise Sweep Up', FX, e - (len >= 8 ? 8 : 1));
      if (transition === 'snare') put('Drum:Snare Roll', HATS, e - 4);
      if (transition === 'reverse') put('FX:Reverse Cymbal', FX, e - 1);
      if (transition === 'fill') put(sound.fill, HATS, e - 1);
      if (transition === 'vocal') {
        if (stutter) fill(vocalChoices.find(id => id !== vocalLoop) ?? vocalLoop, VOX, e - 4, e);
        else shout(e - 2);
      }
      if (transition === 'filter') {
        for (const points of [bassCut, chordCut]) { curve(points, s, .8); curve(points, e - 1, .2); curve(points, e, 1); }
      }
      const recipes = ['full','bass-first','hook-first','wave'];
      section.recipe = kind === 'drop' ? recipes.filter(x => x !== lastRecipe)[Math.floor(r() * (lastRecipe ? 3 : 4))] : ['early','gradual','late'][Math.floor(r() * 3)];
      if (kind === 'drop') lastRecipe = section.recipe;
      const entry = section.recipe === 'early' ? 0 : section.recipe === 'late' ? Math.min(2, phrases - 1) : Math.min(1, phrases - 1);
      if (kind === 'build') { curve(bassCut, s, .25); curve(bassCut, e, 1); }
      if (kind === 'break') {
        if (transition !== 'filter') { curve(chordCut, s, .4); curve(chordCut, e - 1, .45); curve(chordCut, e, 1); }
        put('FX:Downlifter', FX, s);
      }
      if (kind === 'drop' && r() < .75) put(r() < .5 ? 'FX:Crash' : 'FX:Impact', FX, s);
      for (let p = 0; p < phrases; p++) {
        const from = s + p * 4, to = from + 4, last = p === phrases - 1;
        const drumEnd = last && transition === 'drum-stop' ? to - 1 : to;
        // Fill choices precede hats so the final hit wins at that location.
        if (!last && p > 0 && kind !== 'break' && r() < (style === 'House' ? .2 : .4)) put(sound.fill, HATS, to - 1);
        const placePart = (id, track, later = drops > 0) => fill(part(id, later, p), track, from, to);
        if (kind === 'drop') {
          const recipe = section.recipe;
          const bassOn = recipe !== 'hook-first' || p > 0;
          const hookOn = recipe !== 'bass-first' || p > 0;
          const chordsOn = recipe === 'full' || (recipe === 'wave' ? p % 2 === 0 : p > 0);
          fill(recipe === 'wave' && p % 2 ? sound.kick : sound.beat, KICK, from, drumEnd);
          if (bassOn) placePart(sound.bass[drops ? 1 : 0], BASS);
          if (hookOn && (style !== 'Acid' || p === 0 || r() < .65)) placePart(sound.lead, LEAD);
          if (chordsOn) placePart(sound.chords, CHORDS);
          if (r() < .8) fill(sound.hats[(p + drops) % 2], HATS, from, drumEnd);
          if ((style === 'Acid' || drops || p > 0) && r() < .45) placePart(sound.riff, RIFF);
          if (stutter && (p === 0 || r() < .75)) fill(vocalChoices.length ? vocalChoices[(drops + p) % vocalChoices.length] : vocalLoop, VOX, from, to);
          else if (!melodic && r() < .3) shout(from + (r() < .5 ? 0 : 2));
        } else if (kind === 'break') {
          fill(sound.pad, CHORDS, from, to);
          if (melodic || p >= entry || r() < .4) placePart(sound.theme, LEAD, false);
          if (stutter && (last || r() < .3)) fill(vocalLoop, VOX, from, to);
        } else if (kind === 'verse' || kind === 'groove') {
          fill(p >= entry ? sound.beat : sound.kick, KICK, from, drumEnd);
          if (p >= entry || kind === 'groove') placePart(sound.bass[0], BASS, false);
          if (r() < .55) fill(sound.hats[p % 2], HATS, from, drumEnd);
          if (melodic) placePart(sound.theme, LEAD, false);
          else if (stutter) fill(vocalChoices.length ? vocalChoices[p % vocalChoices.length] : vocalLoop, VOX, from, to);
          else if (style === 'Acid' && p >= entry) placePart(sound.riff, RIFF);
          if (stutter || r() < .5) placePart(sound.chords, CHORDS, false);
        } else if (kind === 'build') {
          fill(p >= entry ? sound.beat : sound.kick, KICK, from, drumEnd);
          placePart(sound.bass[0], BASS, false);
          if (!last || transition !== 'snare') fill(sound.hats[p % 2], HATS, from, drumEnd);
          if (p >= entry && r() < .6) placePart(melodic ? sound.theme : sound.riff, melodic ? LEAD : RIFF, false);
          if (stutter && (last || r() < .4)) fill(vocalLoop, VOX, from, to);
        } else if (kind === 'outro') {
          fill(sound.kick, KICK, from, to);
          if (!last && r() < .7) fill(sound.hats[0], HATS, from, to);
          if (!last && r() < .4) placePart(sound.bass[1], BASS);
          fill(sound.pad, CHORDS, from, to);
        } else {
          // Piano/vocal openings may start without drums. The pad anchors every phrase.
          fill(sound.pad, CHORDS, from, to);
          if (melodic) placePart(sound.theme, LEAD, false);
          if (stutter && p >= entry) fill(vocalLoop, VOX, from, to);
          if ((!melodic && !stutter) || p >= entry) fill(sound.kick, KICK, from, drumEnd);
          if (p > entry && r() < .6) fill(sound.hats[0], HATS, from, drumEnd);
        }
      }
      if (kind === 'drop') drops++;
    });
    bassCut.sort((a,b) => a[0] - b[0]); chordCut.sort((a,b) => a[0] - b[0]);
    const usedMelodies = new Set(clips.map(c => c[0]));
    const written = melodies.filter(m => usedMelodies.has('Mel:' + m.id));
    const fx = [{}, { rev: 0.1 }, { sc: true, cut: bassCut }, { rev: 0.35, sc: true, cut: chordCut }, { rev: 0.3, del: 0.35 },
      { rev: 0.2, del: 0.25, sc: true }, { rev: 0.35 }, { rev: 0.3, del: 0.2, robot: r() < 0.25 ? 0.6 : 0 }];
    if (stutter) { fx[3].rev = 0.15; fx[4].rev = 0.15; fx[4].del = 0.1; fx[5].rev = 0.1; fx[5].del = 0.1; }
    if (melodic) { fx[4].rev = 0.25; fx[4].del = 0.2; fx[3].rev = 0.3; }
    const song = Array.from({ length: 8 }, (_, t) => [...Map.groupBy(clips.filter(c => c[1] === t), c => c[0])].map(([id, cs]) => [id, cs.map(c => c[2])]));
    return {
      title: `${style} #${seed}`, bpm: S.bpm[Math.floor(r() * S.bpm.length)], song, melodies: written, sections,
      tracks: { names: ['Kick', 'Hats', 'Bass', 'Chords', 'Lead', 'Riff', 'FX', 'Vocals'], fx, key, prog,
        vol: melodic ? [0.7, 0.5, 0.6, 0.45, 0.6, 0.3, 0.45, 0.5] : stutter ? [0.7, 0.5, 0.65, 0.65, 0.4, 0.35, 0.45, 0.65] : [0.8, 0.8, 0.8, 0.8, sound.lead.startsWith('Mel:') ? 0.6 : 0.8, 0.8, 0.8, 0.8] }, // a written hook plays louder than the lead loops
    };
  };
})();
