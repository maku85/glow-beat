// A seeded section planner. Durations use four-bar phrases within the arranger's 64 bars.
(function () {
  const profiles = {
    Trance: { intro: .95, verse: .15, build: .85, outro: .6, cycles: .95, third: .12, breakWeight: 5 },
    House: { intro: .8, verse: .85, build: .25, outro: .85, cycles: .65, third: 0, breakWeight: 1 },
    Acid: { intro: .7, verse: .75, build: .5, outro: .55, cycles: .75, third: .1, breakWeight: 1 },
    'Stutter House': { intro: .6, verse: .85, build: .3, outro: .3, cycles: .9, third: .25, breakWeight: 2 },
    'Melodic EDM': { intro: .85, verse: .9, build: .6, outro: .4, cycles: .8, third: 0, breakWeight: 3 },
  };
  window.SongStructure = {
    create(r, style) {
      const p = profiles[style] ?? profiles.Trance, total = r() < .5 ? 48 : 64, units = total / 4;
      const verse = ['House', 'Acid'].includes(style) ? 'groove' : 'verse';
      const kinds = [];
      if (r() < p.intro) kinds.push('intro');
      if (r() < p.verse) kinds.push(verse);
      const cycles = 1 + +(r() < p.cycles) + +(r() < p.third);
      for (let i = 0; i < cycles; i++) {
        if (i) kinds.push(style === 'Trance' || r() < .7 ? 'break' : verse);
        if (r() < p.build) kinds.push('build');
        kinds.push('drop');
      }
      if (r() < p.outro) kinds.push('outro');
      const min = kind => kind === 'drop' || (kind === 'break' && style === 'Trance') ? 2 : 1;
      const max = kind => ({ intro: ['House','Trance'].includes(style) ? 4 : 2, verse: 4, groove: 4, build: 2, drop: 4, break: style === 'Trance' ? 4 : 3, outro: style === 'House' ? 4 : 2 })[kind];
      // A short plan gains a second arc. Optional builds yield room in a crowded one.
      while (kinds.reduce((s,k) => s + max(k), 0) < units) {
        const at = kinds.at(-1) === 'outro' ? kinds.length - 1 : kinds.length;
        kinds.splice(at, 0, 'break', 'drop');
      }
      while (kinds.reduce((s,k) => s + min(k), 0) > units) {
        const options = kinds.map((kind,i) => ['build','intro','outro'].includes(kind) ? i : -1).filter(i => i >= 0);
        if (!options.length) throw new Error('Section plan exceeds arranger length');
        kinds.splice(options[Math.floor(r() * options.length)], 1);
      }
      const lengths = kinds.map(min);
      let remaining = units - lengths.reduce((a,b) => a+b, 0);
      while (remaining--) {
        const choices = kinds.flatMap((kind,i) => {
          if (lengths[i] >= max(kind)) return [];
          const weight = kind === 'break' ? p.breakWeight : kind === verse ? (style === 'House' ? 5 : 3) : kind === 'drop' ? 4 : 1;
          return Array(weight).fill(i);
        });
        lengths[choices[Math.floor(r() * choices.length)]]++;
      }
      let start = 0;
      return kinds.map((kind,i) => { const section = { kind, start, bars: lengths[i] * 4 }; start += section.bars; return section; });
    },
  };
})();
