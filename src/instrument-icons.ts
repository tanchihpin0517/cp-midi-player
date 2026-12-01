/**
 * Line icons for the General MIDI instrument families, indexed like
 * getInstrumentThumbnailIndex (drums share the percussion cell). Each draws in
 * currentColor on a 24 px grid, so the track's tile sets the color.
 */
const familyIconPaths: readonly string[] = [
  // 0 Piano
  `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7.5 13v6M12 13v6M16.5 13v6"/><path class="icon-solid" d="M6.2 5h2.6v8H6.2zM10.7 5h2.6v8h-2.6zM15.2 5h2.6v8h-2.6z"/>`,
  // 1 Chromatic percussion: mallet bars of falling length
  `<rect x="3.5" y="5" width="4" height="14" rx="1"/><rect x="10" y="7" width="4" height="10" rx="1"/><rect x="16.5" y="9" width="4" height="6" rx="1"/>`,
  // 2 Organ: a rank of pipes
  `<rect x="4" y="10" width="3" height="9" rx="1.5"/><rect x="8.7" y="5" width="3" height="14" rx="1.5"/><rect x="13.3" y="7.5" width="3" height="11.5" rx="1.5"/><path d="M3 21h18"/><path d="M18 19v-7"/>`,
  // 3 Guitar
  `<circle cx="9" cy="15" r="5"/><circle cx="9" cy="15" r="1.4"/><path d="M12.6 11.4 20 4M18.5 2.5l3 3"/>`,
  // 4 Bass: bass clef
  `<path d="M4 7.5a5 5 0 0 1 10 0c0 5.5-4.5 9.5-10 12"/><circle class="icon-solid" cx="5.6" cy="7.5" r="1.3"/><circle class="icon-solid" cx="18.5" cy="6.5" r="1.2"/><circle class="icon-solid" cx="18.5" cy="11.5" r="1.2"/>`,
  // 5 Strings: violin body and neck
  `<path d="M12 2.5V7"/><path d="M9.6 7h4.8a1.9 1.9 0 0 1 .9 3.6A3.6 3.6 0 0 1 17 13.8C17 17.2 14.4 19.5 12 19.5s-5-2.3-5-5.7a3.6 3.6 0 0 1 1.7-3.2A1.9 1.9 0 0 1 9.6 7z"/><path d="M12 11v5.5M10 21.5h4"/>`,
  // 6 Ensemble (choirs and voices): microphone
  `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>`,
  // 7 Brass: trumpet
  `<path d="M3 10v4M3 12h11"/><path d="M14 9.5v5l7 3v-11z"/><path d="M7 12v3.5M10.5 12v3.5"/>`,
  // 8 Reed: saxophone
  `<path d="M7.5 3h4M9.5 3v11a4 4 0 0 0 8 0v-2.5"/><path d="M15.5 11.5h4"/><circle class="icon-solid" cx="9.5" cy="7" r="1"/><circle class="icon-solid" cx="9.5" cy="10.5" r="1"/>`,
  // 9 Pipe: flute
  `<rect x="2" y="10" width="20" height="4" rx="2"/><circle class="icon-solid" cx="8" cy="12" r="0.9"/><circle class="icon-solid" cx="12" cy="12" r="0.9"/><circle class="icon-solid" cx="16" cy="12" r="0.9"/>`,
  // 10 Synth lead: sawtooth
  `<path d="M3 16 9 8v8l6-8v8l6-8"/>`,
  // 11 Synth pad: layered sines
  `<path d="M3 11c2.5-6 5.5-6 8 0s5.5 6 8 0"/><path d="M3 17c2.5-3 5.5-3 8 0s5.5 3 8 0" opacity="0.55"/>`,
  // 12 Synth effects: sparkle
  `<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.5 6.5 9 9M15 15l2.5 2.5M6.5 17.5 9 15M15 9l2.5-2.5"/>`,
  // 13 World: kalimba tines
  `<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M8 6v7M11 6v9M14 6v8M17 6v6"/>`,
  // 14 Percussion and drum kits: drum
  `<ellipse cx="12" cy="11" rx="8" ry="3"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6M7 3.5l4 5M17 3.5l-4 5"/>`,
  // 15 Sound effects: speaker
  `<path d="M4 9.5h3l4.5-4v13L7 14.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>`
];

export function getInstrumentIconSvg(index: number): string {
  const paths = familyIconPaths[index] ?? familyIconPaths[12]!;
  return `<svg class="track-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
}

export const instrumentIconCount = familyIconPaths.length;
