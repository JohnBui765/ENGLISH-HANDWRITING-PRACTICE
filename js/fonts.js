// Loads the app's font files once (Source Sans 3 and Caveat for Classic, Barlow for Blueprint): for fontkit (the layout measures texts with it) and
// as CSS fonts (the canvas previews draw with them). Browser only.
import * as fontkitModule from '../vendor/fontkit.esm.min.js';
import { FONT_FILES, fontkitMeasure, fontkitCovers } from './layout.js';

const fontkit = fontkitModule.default ?? fontkitModule;
export const CSS_FAMILIES = { regular: 'EW Regular', bold: 'EW Bold', semibold: 'EW Semibold', italic: 'EW Italic', hand: 'EW Hand',
  bpRegular: 'EW Barlow', bpSemibold: 'EW Barlow Semibold', bpItalic: 'EW Barlow Italic', bpHead: 'EW Barlow Head',
  bpHeadMedium: 'EW Barlow Head Medium', bpCond: 'EW Barlow Condensed' };

let loading = null;

export function loadFonts() {
  if (!loading) loading = (async () => {
    const bytes = {};
    const fonts = {};
    for (const [key, path] of Object.entries(FONT_FILES)) {
      const response = await fetch(new URL(`../${path}`, import.meta.url));
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
      bytes[key] = await response.arrayBuffer();
      fonts[key] = fontkit.create(new Uint8Array(bytes[key]));
      if (typeof FontFace !== 'undefined' && document.fonts) {
        const face = new FontFace(CSS_FAMILIES[key], bytes[key]);
        await face.load();
        document.fonts.add(face);
      }
    }
    return { bytes, measure: fontkitMeasure(fonts), covers: fontkitCovers(fonts) };
  })();
  return loading;
}
