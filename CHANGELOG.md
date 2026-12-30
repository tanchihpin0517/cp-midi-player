# Changelog

## Unreleased

- Mark stretches of time, such as the part a model generated, with
  `<cp-midi-player-region start="5.83" end="11.83">` children (`regions` in
  `mount()`). The ruler and the notes are marked separately: `ruler` is `tint`
  (the default), `band` or `none`, and `notes` is `fill` (the default), `lines`,
  `fade`, which fades everything else, or `none`. `color` takes any CSS color;
  `tracks="1,3"` limits the mark on the notes to those MIDI tracks in the Tracks
  view. A player can have several regions.
- Set a background behind the notes with `background`: a CSS color, or an image
  stretched over the whole piece and every track or pitch row, so what is drawn on
  it stays at its time when zooming. `mount()` and the element's `background`
  property also take a canvas or other drawn image. It can change during
  playback without reloading the player.
- Regions can change during playback: adding, editing or removing them repaints
  the player without reloading it. `setRegions()` does the same for a player
  made with `mount()`.
- Adding or removing children of `<cp-midi-player>` that are not recordings no
  longer reloads the player.

## 0.3.0

- Pitch rows in the Roll view shrink to 1 px (down from 6 px), so a short player
  can show the whole pitch range, like the Tracks view. Below 4 px the roll
  keeps only the octave lines, without per-pitch shading.
- Like tracks in the Tracks view, the Roll view's pitch rows fit the player by
  default, so every pitch shows without scrolling. Moving the ↕ slider (or the
  settings panel's) sets a height, which `persist-key` remembers; Reset fits
  the rows again. When rows set shorter than the fit stretch to fill the view,
  the settings panel shows the height drawn.
- The Roll view no longer draws C labels (C3, C4, …), with or without the
  piano keyboard: on short rows they covered the notes.
- Add `heading-height` and `transport-height` (`headingHeight` and
  `transportHeight` in `mount()`): the page sets the top bar, 24–64 px, and the
  transport, 32–96 px, and their buttons and text shrink to fit.
- The transport is 48 px tall by default (was 64 px) and the top bar 36 px (was
  48 px, or 32 px on narrow players), with their buttons sized to match.
- The transport stays one line, as tall as set, at every width; narrow players
  no longer split it in two. As the player narrows, Follow keeps only its dot,
  the ↕ slider leaves when the settings panel has it, Go to start leaves (Stop
  also returns to the start), then the position slider (clicking the notes
  seeks), and the buttons get smaller. If it still doesn't fit, it scrolls
  sideways. The SoundFont menu now opens from the player, not the transport.
- A gear button at the right end of the transport opens display settings, where
  visitors change the top bar, transport, track and Roll row heights. **Reset to
  defaults** returns to the page's values, or the built-in sizes where the page
  set none. With `persist-key` the visitor's choices are remembered. Hide it
  with `no-settings` (`settingsPanel: false` in `mount()`).

## 0.2.0

- Redesign the player: cool neutral grays, 6 px corners, the system UI font for
  text and JetBrains Mono for numbers. Light and dark themes share the layout.
- Track rows span the rail and their lane without gaps. Each row shows an
  instrument icon tile, the name, M and S, the instrument menu and a volume
  slider filled in the track's color. Recordings show their own waveform in the
  tile.
- Icons for all 16 General MIDI families replace the photo artwork, and the
  `gm-instrument-families.png` sprite is no longer shipped.
- Refresh the instrument family and recording colors.
- The Tracks/Roll switch sits in the rail's heading, and zoom and track height
  sit at the right end of the transport, so nothing covers the ruler. The ruler
  is as tall as the heading in both views. The playhead uses the accent color
  and hangs from a tab on the ruler.
- Export WAV is an icon button; its label stays for screen readers and the
  tooltip.
- Export WAV sits at the right end of the transport, after the view controls.
- The track rail collapses to a column of instrument tiles with the button at
  the left of its heading; the view switch is hidden while it is collapsed. A
  player with `persist-key` remembers the choice.
- Add `track-rail` (`trackRail` in `mount()`): `open`, `collapsed` (visitors can
  still open it) or `hidden`, which leaves out the rail and its view switch.
- In the note area, a left drag moves the playhead with the pointer (mouse and
  pen; touch keeps scrolling) and a right drag pans through time and tracks.
  Right-clicking no longer seeks or opens the browser's menu there.
- Ctrl/Cmd + Shift + wheel over the note area changes the track height (or the
  pitch row height in the Roll view) in the slider's steps.
- Add `track-height` (`trackHeight` in `mount()`): the starting track height,
  52–180 px. A height the visitor picks still wins, and a page's value is not
  saved as theirs. The player's automatic height follows the height in use, up
  to 64 rem.
- Track rows keep the lane height in the Roll view too, so switching views no
  longer resizes them.
- The Roll view no longer draws a piano keyboard unless `piano-keys`
  (`pianoKeys: true` in `mount()`) asks for it: the grid starts at the left edge
  and keeps its C labels, octave lines and black-key row shading.
- Narrow players split the transport into two lines (playback, then the
  position slider, view size and export), fill the rail's heading with the view
  switch and stack each track's controls in three lines; labels no longer
  shrink below 11 px on phones.
- The transport has rounded buttons, a Follow toggle with a status dot, and a
  position slider filled up to the playhead.

## 0.1.0

First release as `cp-midi-player`, forked from
[midi-realplayer](https://github.com/vaclisinc/midi-realplayer) 0.1.4 by Song-Ze Yu.

- Rename the package to `cp-midi-player` and the custom elements to
  `<cp-midi-player>` and `<cp-midi-player-audio>`.
- Rename the exported `MidiRealPlayer`, `MidiRealPlayerElement` and the IIFE
  global to `CpMidiPlayer`, `CpMidiPlayerElement` and `CpMidiPlayer`; build
  output is now `dist/cp-midi-player.js` and `dist/cp-midi-player.iife.js`.
- Saved player state (`persist-key`) now uses the `cp-midi-player:` prefix in
  `localStorage`, and the fit-height CSS variable is `--cp-midi-player-fit-height`.

## midi-realplayer history

The entries below are from the upstream project and use its names.

### 0.1.4

- Preload SoundFonts by default. Use `no-preload` on the custom element or
  `preloadSoundFont: false` with `mount()` to defer loading until first play.
- Show SoundFont download progress and distinguish downloading from engine
  initialization. Stalled downloads time out after 30 seconds without data and
  can be retried.
- Play on plain-HTTP pages. Browsers only expose AudioWorklet in secure
  contexts, so the synthesizer now falls back to running on the main thread
  through a ScriptProcessorNode; WAV export works there too.
- Keep muted tracks' notes visible, dimmed, in both the track and piano-roll
  views.
- Hide the track index on short track rows instead of overlapping the name.

### 0.1.3

- Retain the three most recently used idle audio engines without a timeout,
  releasing the oldest when another becomes idle. Active engines are kept.
  Recreate evicted engines on demand while preserving transport position and
  mixer settings.
- Stop animation loops while idle and release unused SoundFont cache entries on
  player destruction or custom bank replacement.
- Guard asynchronous engine initialization against destruction and superseded
  loads; pause and stop now cancel a pending play request.

- Add a 100-player demo stress test with live AudioContext counts and teardown controls.

### 0.1.2

- Refresh the MIDI instrument artwork with a modern studio illustration set.
- Place audio recordings next to their MIDI parts with `before-midi-track`
  (or `beforeMidiTrack` in `mount()`), using 1-based MIDI track numbers.
- The demo pairs each stem with its MIDI track and uses piano for the single-track example.

### 0.1.1

- Match Roll, Tracks and Fit typography, including weight and capitalization.
- Fit all arrangement tracks into the viewport by default, down to 52 px per
  track; scroll only when they cannot fit. Moving the height slider keeps the
  chosen height. Automatic player height can grow to 44 rem.

- Repaint the Tracks and Roll canvas when the theme changes, whether through the
  `theme` attribute or the visitor's system setting; it used to keep the old colors
  until the next redraw.
- Add `redraw()` to the player returned by `mount()`.
- Give audio tracks cover art: the recording's own waveform on a dark stage lit
  in the track's color, instead of a plain gradient.
- Narrow and phone-width players keep every control, including the per-track
  instrument menu, and shrink them instead of hiding them; the transport stays on
  one line, and every label, including the canvas's ruler and key labels, uses one
  type size. Instrument artwork fills each row instead of letterboxing.
- The SoundFont menu is off by default: the page's author picks the bank with
  `soundfont`. Add `soundfont-menu` (or `soundFontMenu: true` in `mount()`) to let
  visitors load their own. This replaces `no-custom-soundfont` / `customSoundFont`,
  which no longer have an effect.
- The track list and canvas stop at their ends instead of rubber-banding or
  scrolling the page.

### 0.1.0

First release as a standalone web package, split from the
[MIDI RealPlayer VS Code extension](https://github.com/vaclisinc/midi-realplayer-vscode).

- `<midi-realplayer>` custom element and `mount()` API with Tracks and Roll
  views, mute/solo/volume mixer, per-track SoundFont instruments, and WAV export.
- Audio tracks (`<midi-realplayer-audio>`) that play in step with the MIDI on
  the synthesizer's clock, with waveforms, and are mixed into WAV export.
- GeneralUser GS as a compressed SF3 default, loaded on first play and shared
  by every player on the page; SoundFonts may also be passed as bytes.
- Assets resolve next to a self-hosted `dist/` script, otherwise from the same
  version on jsDelivr; `asset-base` and `setDefaultAssetBase()` override this.
- Player height fits the track count; unnamed tracks take their instrument name.
- `scripts/render.mjs` renders MIDI files to WAV with the player's synthesizer.
