# cp-midi-player

[![npm](https://img.shields.io/npm/v/cp-midi-player)](https://www.npmjs.com/package/cp-midi-player)
[![jsDelivr](https://data.jsdelivr.com/v1/package/npm/cp-midi-player/badge)](https://www.jsdelivr.com/package/npm/cp-midi-player)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Designed for music researchers building demo pages and listening tests.
Play MIDI and audio in your browser, just like in your DAW.

<p align="center">
  <a href="https://tanchihpin0517.github.io/cp-midi-player/">
    <img src="docs/player-modern-five-tracks.png" alt="Five-track MIDI player with instrument icons, notes, and mute, solo and volume controls">
  </a><br>
  <sub>(Click the image to try the live demo.)</sub>
</p>

Add these two lines to your page:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/cp-midi-player@latest"></script>

<cp-midi-player src="song.mid"></cp-midi-player>
```

No build step is needed. The player includes a default set of instrument sounds,
so you do not need to supply a SoundFont to get started.

## Features

- Track and piano-roll views.
- Mute, solo, volume and instrument controls for each MIDI track.
- Audio recordings and stems that stay in sync with MIDI.
- Marked regions, to point out which part was generated, for example.
- Your own background, a color or an image, behind the notes.
- WAV export of the current mix.
- Light and dark themes.

## Usage

### From a CDN

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/cp-midi-player@latest"></script>
```

### From npm

```sh
npm install cp-midi-player
```

```js
import "cp-midi-player"; // registers <cp-midi-player>
```

The package has no runtime dependencies. With a bundler (Vite, webpack,
esbuild), the player loads its worklet, SoundFont and font from the
same version on jsDelivr. To serve them yourself, see
[Self-hosting](#self-hosting).

### Audio tracks

```html
<cp-midi-player src="song.mid">
  <cp-midi-player-audio src="mix.mp3" label="Mixture"></cp-midi-player-audio>
  <cp-midi-player-audio src="vocals.mp3" label="Vocals stem"></cp-midi-player-audio>
  <cp-midi-player-audio src="bass.mp3" label="Bass stem" offset="0.25"></cp-midi-player-audio>
</cp-midi-player>
```

`offset="0.25"` delays a recording by 0.25 seconds; a negative value skips its
beginning. Add `before-midi-track="1"` to place a recording above the first MIDI
track. Without it, recordings appear above all MIDI tracks.

### Marked regions

Mark one or more stretches of time, such as the part a model generated:

```html
<cp-midi-player src="song.mid">
  <cp-midi-player-region start="5.83" end="11.83"></cp-midi-player-region>
  <cp-midi-player-region start="14" end="16" ruler="band" notes="lines" color="#2f7de1" tracks="1,3"></cp-midi-player-region>
</cp-midi-player>
```

| attribute | effect |
|---|---|
| `start`, `end` | seconds (required). A region without two numbers, or whose `end` is not after its `start`, is ignored; anything past the piece is cut off |
| `ruler` | the mark on the ruler: `tint` (default) with lines at both ends, `band` along the bottom of the ruler, or `none` |
| `notes` | the mark on the notes: `fill` (default) tints behind them, with lines at both ends; `lines` draws only dashed lines at both ends; `fade` fades everything outside the region; or `none` |
| `color` | any CSS color, such as `#2f7de1`, `rgb(47 125 225)` or `teal`, for both marks; orange (`#f0642d`) when omitted or not a color. CSS variables (`var()`) are not supported |
| `tracks` | MIDI tracks whose notes to mark, counted from 1 and separated by commas; without it every track is marked, recordings included |

`ruler` and `notes` are independent: setting one leaves the other as it is. To give
the ruler and the notes different times or colors, use two regions and turn off the
other side of each:

```html
<cp-midi-player src="song.mid">
  <cp-midi-player-region start="2" end="12" color="teal" notes="none"></cp-midi-player-region>
  <cp-midi-player-region start="5.83" end="8" color="crimson" ruler="none"></cp-midi-player-region>
</cp-midi-player>
```

`tracks` applies to the notes in the Tracks view; the ruler shows the region
whatever its `tracks`. In the Roll view all tracks share the same pitch rows, so a
region marks the whole height there.

With several `notes="fade"` regions, everything outside all of them fades, once. In
the Tracks view each track counts only the regions that apply to it, and a track
with no such region keeps its normal look.

Adding, changing or removing regions repaints the player without interrupting
playback.

### Background

Put a color or an image you have drawn beforehand behind the notes:

```html
<cp-midi-player src="song.mid" background="bg.png"></cp-midi-player>
<cp-midi-player src="song.mid" background="#fdf6e3"></cp-midi-player>
```

An image (PNG, JPEG, SVG, …) is stretched to fit: its left edge is the start of
the piece and its right edge the end, and top to bottom it covers every track, or
every pitch row in the Roll view. It moves with the notes when zooming and
scrolling, so what you draw at a time stays at that time. The ruler, the track
list and the piano keyboard are not covered. Until the image has loaded, or if it
fails to, the player looks as it does without one. A color cannot be a CSS
variable (`var()`).

The image is loaded once and zooming enlarges it, so a small one turns blurry: use
a wide image, or an SVG with a `width` and `height`.

To use a canvas you have drawn, set the `background` property:

```js
const player = document.querySelector("cp-midi-player");
player.background = canvas; // or an <img>, an ImageBitmap, …
player.background = "bg.png"; // same as setting the attribute
player.background = null; // no background
```

The property and the attribute are one setting, and the last one set counts.
Setting a canvas removes the attribute; setting the attribute drops the canvas.
After drawing on the same canvas again, set it again to show the change.
Changing the background does not interrupt playback, and regions are drawn on
top of it.

## Attributes

| attribute | effect |
|---|---|
| `src` | MIDI file URL (required) |
| `view-mode` | `arrangement` (Tracks, default) or `piano-roll` |
| `track-rail` | `open` (default); `collapsed` to its instrument icons, which visitors can still open; or `hidden`, which leaves out the track list and the Tracks/Roll switch |
| `piano-keys` | draw a piano keyboard beside the pitch rows in the Roll view; off by default |
| `track-height` | starting height of each track in px (52–180); without it tracks fit the player's height. Visitors can still change it |
| `heading-height` | height of the top bar (the track list's heading and the ruler) in px (24–64); 36 by default. Its controls shrink to fit |
| `transport-height` | height of the transport in px (32–96); 48 by default. Its controls shrink to fit, and it stays one line at every width |
| `background` | a CSS color (not `var()`) or image URL drawn behind the notes; see [Background](#background) |
| `theme` | `light` or `dark`; follows the system setting when omitted |
| `soundfont` | SF2, SF3 or DLS URL; defaults to GeneralUser GS |
| `file-name` | name shown in messages and used for the exported WAV |
| `persist-key` | remember mute, solo, volume, view, the collapsed track list and display settings per visitor in `localStorage` |
| `no-preload` | defer SoundFont loading until first play; otherwise it preloads by default |
| `preload` | retained for compatibility; preloading is now the default |
| `asset-base` | folder holding the player's assets; see [Self-hosting](#self-hosting) |
| `audio`, `audio-label`, `audio-offset` | one recording without a child element |
| `no-export` | hide the Export WAV button |
| `no-settings` | hide the gear button and its display settings |
| `soundfont-menu` | show a SoundFont menu so visitors can load their own bank |
| `no-exclusive` | keep playing when another player on the page starts |

The gear button at the right end of the transport opens display settings:
visitors can change the top bar, transport, track and Roll row heights there.
**Reset to defaults** returns to the page's values (`heading-height`,
`transport-height`, `track-height`), or the built-in sizes where the page set
none; tracks and Roll rows then fit the player again. With `persist-key` the
visitor's choices are remembered; the page's values are never saved as theirs.

Set the player height with CSS: `cp-midi-player { height: 24rem; }`.
Without a CSS height the player fits its tracks, up to 44 rem (64 rem when the
page or the visitor has set a track height).

Players preload their SoundFont when mounted and share the download on the same
page. Playback still requires a user action. Pass `preloadSoundFont: false` to
`mount()`, or add `no-preload` to the element, to load only on first play.

## JavaScript

```js
const player = document.querySelector("cp-midi-player");

player.addEventListener("play", () => console.log("playing"));
player.addEventListener("pause", () => console.log("paused at", player.currentTime));

await player.play();
player.seek(12.5); // seconds
player.pause();
player.stop();
player.duration; // seconds
```

To render into an element you already have, or to pass bytes instead of URLs,
use `mount()`:

```js
import { mount } from "cp-midi-player";

const player = mount(document.querySelector("#slot"), {
  src: midiArrayBuffer, // URL or ArrayBuffer
  soundFont: sf2ArrayBuffer, // URL or ArrayBuffer, optional
  fileName: "take-3.mid",
  audioTracks: [{ url: "vocals.mp3", label: "Vocals" }],
  regions: [{ start: 5.83, end: 11.83, ruler: "band", notes: "fade", color: "teal" }],
  background: canvas, // CSS color, image URL, or a canvas or image, optional
  viewMode: "piano-roll"
});

// These replace what is there, also while playing:
player.setRegions([{ start: 14, end: 16 }]);
player.setBackground("#fdf6e3");

player.destroy();
```

TypeScript types are included, and `document.querySelector("cp-midi-player")`
is typed as the player element.

## SoundFonts and assets

The included [GeneralUser GS](https://schristiancollins.com/generaluser.php)
SoundFont downloads on first play (8.4 MB). Use `soundfont` to choose another bank.
Players share the download; starting one pauses the others by default.
For large collections, mount players as needed and remove them when finished.
Audio recordings are decoded into memory, so short excerpts work best.

### Self-hosting

To serve everything from your own site (for offline use or a strict content
security policy), copy `node_modules/cp-midi-player/dist/` to your server
and load the script from there:

```html
<script type="module" src="/static/cp-midi-player/cp-midi-player.js"></script>
```

A script loaded from its own `dist/` folder finds the assets next to itself.
When the script is bundled into your app instead, point the player at the
copied folder with the `asset-base` attribute, or once for the whole page:

```js
import { setDefaultAssetBase } from "cp-midi-player";
setDefaultAssetBase("/static/cp-midi-player/");
```

## Browser support

Current Chrome, Edge, Firefox and Safari. Playback uses the Web Audio
AudioWorklet. Browsers start audio only after a click or key press, so
playback starts from the player's controls or from your own button.

## Development

```sh
npm install
npm test          # unit tests
npm run typecheck
npm run build     # writes dist/
npx http-server . # then open /demo/
```

The demo pages load the player from `../dist/`, so run `npm run build` after
each change and reload.

## Publishing

GitHub releases tagged `v<version>` publish to npm and redeploy the demo site
from the same tag; pushes to `main` leave both alone. Update the package
version, lockfile and changelog first. The npm Trusted Publisher must point to
`tanchihpin0517/cp-midi-player`, workflow `publish.yml`, with no environment name.
The `github-pages` environment must allow deployments from `v*` tags
(Settings → Environments → github-pages → Deployment branches and tags).

## License

MIT. SpessaSynth is Apache-2.0. GeneralUser GS and JetBrains Mono (OFL)
ship with their license files in `dist/`. The demo's music excerpt is
CC BY-NC-SA 2.5; see the demo page for credits.

## Credits

cp-midi-player originated from
[midi-realplayer](https://github.com/vaclisinc/midi-realplayer) 0.1.4 by
Song-Ze (Jimmy) Yu, released under the MIT License.
