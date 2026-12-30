// The worker that builds the PDF, so the page never freezes. The page sends
//   { layout, title, fontBytes }   (fontBytes only the first time)
// and gets { type: 'done', pdf } or { type: 'error', message }.
import { drawPdf } from './draw.js';

let fontBytes = null;

self.onmessage = async event => {
  const message = event.data;
  try {
    if (message.fontBytes) fontBytes = message.fontBytes;
    if (!fontBytes) throw new Error('The fonts were not sent. Reload the app and try again.');
    const pdf = await drawPdf(message.layout, fontBytes, message.title);
    self.postMessage({ type: 'done', pdf }, [pdf.buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: error && error.message ? error.message : String(error) });
  }
};
