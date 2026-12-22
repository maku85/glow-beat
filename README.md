# Glowbeat

Loop-based dance music maker in the browser. Drag loops onto tracks, write melodies in the piano roll, add effects and export the song as WAV.

**Try it:** https://maku85.github.io/glow-beat/

No build and no install: it is plain HTML, CSS and JavaScript on the Web Audio API. Projects and imported samples stay in your browser.

## Features

- **Arranger:** 8 tracks to start with (more can be added), loops snap to whole bars, with undo/redo and loop playback.
- **Sounds:** synthesized loops that follow any tempo, Surge XT one-shots and loops, vocals, and your own samples or microphone recordings.
- **Piano roll:** 39 instruments, 21 of them sampled from Surge XT. Notes of each bar's chord are highlighted. A MIDI keyboard can enter notes step by step (Chrome, Edge, Firefox).
- **Key and chords:** each project picks a minor key and one of 4 chord progressions. Every built-in loop follows them, so the sounds always fit together; melodies follow the key, and "Fit to chords" in the piano roll moves one onto new chords.
- **Mixer:** per-track volume, mute and solo, reverb, delay, sidechain, a robot voice effect and a low-pass filter whose curve you draw over the track (the classic build-up sweep).
- **Demos:** two songs to explore: *Uplift* (trance, 140 BPM) and *Acid Night* (acid house, 128 BPM).
- **Song generator:** Projects → Generate song makes a random 48- or 64-bar track in trance, house, acid, stutter house or melodic EDM style: intro, build-ups, drops, breaks and sometimes an outro, with a seeded section planner, genre-specific section lengths, changing track entrances and transitions. The second drop uses a different arrangement, and written parts develop through A, A′ and B variations. It writes a hook and bass line and may also write chords, an arpeggio or a break theme on the song's chords; they join your melodies, editable in the piano roll, and go away with the song when you delete it (unless you saved them in the piano roll).
- **Lessons:** a guided course that builds a track step by step.
- **Projects:** several projects saved in the browser. A project can also be saved to a file or shared as a link (it opens as a new project), and the song can be exported as WAV. Imported sounds stay in your browser.

Stutter House runs at 124 or 128 BPM, with gated keyboard chords, a sparse melody, a softer house beat and four-bar vocal stutters. The two demonstration vocal loops are sliced from the bundled TTS phrases and rebuilt at the project tempo. Without vocals, the generator falls back to synthesized voice chops. Choose it in Projects → Generate song.

The instrumental Melodic EDM preset runs at 90 or 100 BPM, with a sparse drum groove, an original lead melody, sustained chords and an electric-piano version of the theme in the intro and break. Hook, bass, chords and theme are editable in the piano roll. This is a general melodic EDM preset using the bundled instruments.

The Surge Studio expansion adds 8 multisampled instruments (32 recorded notes), 6 one-shots and 11 tempo/key-adaptive loops. It includes soft electric piano, glass bells, saw pluck, warm pad, lead, acid voice, sub and FM bass. The generator can choose these timbres in all five styles. The adaptive loops and piano-roll instruments load with the instrument bank, like the original Surge loops. The Surge Studio switch in Settings controls its six library one-shots.

| Instrument | Typical use | Styles |
|---|---|---|
| Surge Soft EP | Chords and break themes | House, Stutter House, Melodic EDM |
| Surge Glass Bell | Melodies and arpeggios | Melodic EDM, Trance, House |
| Surge Saw Pluck | Short arpeggios | Trance, Acid |
| Surge Warm Pad | Sustained harmony | All styles |
| Surge Air Lead | Lead melodies | Trance, Melodic EDM |
| Surge Acid Voice | Resonant bass lines | Acid |
| Surge Round Sub | Low bass foundation | Trance, Stutter House, Melodic EDM |
| Surge FM Body | Rhythmic bass | House |

## Run locally

Open `index.html` in a browser. It also works from `file://`: all audio is embedded in scripts, so no server is needed.

On the website the app can be installed (the browser's install button, or "Add to Home Screen" on iPhone) and then works offline too.

## Development

```sh
npm install
npm run typecheck    # tsc over the JS (types/globals.d.ts)
npm test             # core logic + 500-song structure, variation and harmony checks
npm run e2e:variety  # export two contrasting arrangements for comparison
npm run e2e:surge    # new Surge instruments, loop levels and tempo alignment
npm run e2e:melodic  # melodic EDM generation, piano roll and WAV export
npm run e2e:stutter  # stutter house generation, playback and WAV export
npm run e2e:g09      # reduced motion, spectrum collapse and essential playback feedback
npm run e2e:g08      # toolbar SVGs and layout at 1280x720 / 125% zoom
npm run e2e:g07      # piano-roll harmony, grayscale correction and sticky note names
npm run e2e:g04      # track states, keyboard controls and grayscale styles
npm run e2e:g03      # drag preview, overlap warnings, placement and cancellation
npm run e2e:g02      # ruler, loop handles and grid alignment
npm run e2e:g01      # clip details: hover, focus, touch and labels while scrolling
npm run e2e          # end-to-end in Chrome; e2e:webkit for Safari's engine
npm run e2e:base     # the published copy, Chrome and WebKit
```

The app uses classic scripts in the order listed in `index.html`, including for `file://` use. The files in `js/` share bindings with `app.js` and provide:

- `song-structure.js`: seeded section planning with duration budgets and genre rules.
- `project-format.js`: project file validation.
- `history.js`: project snapshots and undo/redo.
- `mixer.js`: track routing, effects and automation for playback and export.
- `transport.js`: playback position, scheduling, pause and seek.
- `projects.js`: saved projects, demos, import/export and share links. `app.js` calls `initProjects()` after creating the state and arranger.

The generator plans 48 or 64 bars in four-bar phrases. Sections can include an intro, groove or verse, build, drop, break and outro. Transition choices include risers, reverse cymbals, fills, filters, vocal entries and a one-bar drum stop. A drum stop leaves melodic tails sounding. The same seed reproduces a song with the same available sound library. Seeds generated before this arrangement update produce new arrangements.

`app.js` initializes the audio graph and coordinates the interface and startup. The supporting scripts load before it. Their functions access shared state when called. Add new published scripts to `index.html`, `jsconfig.json` and the `FILES` list in `sw.js`.

On every push to `main`, [the Pages workflow](.github/workflows/pages.yml) runs the typecheck and unit tests, then deploys the site.

The bundled sounds are generated by scripts:

- `tools/make-surge-pack.py` renders `sounds/` from Surge XT's factory patches. It needs Surge XT, pedalboard, mido and numpy, and macOS `afconvert`.
- `tools/make-surge-expansion.py` renders the Surge Studio expansion using the same dependencies as the factory pack script. Both scripts preserve other packs in `sounds/index.js`. Patch names and root notes are recorded in `sounds/studio-manifest.json`.
- `tools/make-vocals.sh` builds `vocals.js` with Piper TTS.
- `tools/make-icons.js` renders the PNG app icons in `icons/` from `icon.svg`.

The files the site publishes, and keeps for offline use, are listed once, in `sw.js`.

## Credits

- **Instruments, one-shots and loops in `sounds/`:** rendered from the factory patches of [Surge XT](https://surge-synthesizer.github.io/), whose FAQ says the sounds you make with it are yours to use.
- **Vocals:** [Piper](https://github.com/rhasspy/piper) voices kristin, norman, john and ljspeech (public domain) and joe (CC0).
- **Everything else:** all the other sounds are synthesized in code.

## License

[MIT](LICENSE)
