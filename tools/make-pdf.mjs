// Dev tool: make a PDF from a worksheet file in Node, the same way the app does.
//   node tools/make-pdf.mjs samples/demo.txt out.pdf [version] [colour] [edges]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as fontkitModule from '../vendor/fontkit.esm.min.js';
import { readWorksheet } from '../js/format.js';
import { layoutWorksheet, fontkitMeasure, fontkitCovers, FONT_FILES } from '../js/layout.js';
import { drawPdf } from '../js/draw.js';

const fontkit = fontkitModule.default ?? fontkitModule;
const root = new URL('../', import.meta.url);

export function loadFonts() {
  const bytes = {};
  const fonts = {};
  for (const [key, path] of Object.entries(FONT_FILES)) {
    bytes[key] = readFileSync(new URL(path, root));
    fonts[key] = fontkit.create(bytes[key]);
  }
  return { bytes, measure: fontkitMeasure(fonts), covers: fontkitCovers(fonts) };
}

export async function makePdf(text, options = {}) {
  const { bytes, measure, covers } = loadFonts();
  const sheet = readWorksheet(text);
  const layout = layoutWorksheet(sheet, { ...options, measure, covers });
  const pdf = await drawPdf(layout, bytes, sheet.title);
  return { sheet, layout, pdf };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, output, version = 'student+key', colour = 'colour', edges = 'full'] = process.argv.slice(2);
  const { layout, pdf } = await makePdf(readFileSync(input, 'utf8'), { version, colour, edges });
  writeFileSync(output, pdf);
  console.log(`${output}: ${layout.pages.length} pages (${layout.studentPages} student, key from ${layout.keyStart})`);
}
