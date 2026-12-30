// Talks to js/sheet-worker.js: one PDF at a time. Browser only.
let worker = null;
let sentFonts = false;
let job = null;

function start() {
  if (worker) return worker;
  worker = new Worker(new URL('./sheet-worker.js', import.meta.url), { type: 'module' });
  sentFonts = false;
  worker.onmessage = event => {
    const finished = job;
    job = null;
    if (!finished) return;
    if (event.data.type === 'done') finished.resolve(event.data.pdf);
    else finished.reject(new Error(event.data.message));
  };
  worker.onerror = event => {
    worker = null;
    if (job) { const f = job; job = null; f.reject(new Error(`The PDF maker did not start: ${event.message || 'unknown problem'}`)); }
  };
  return worker;
}

export function makePdf(layout, title, fontBytes) {
  if (job) return Promise.reject(new Error('A PDF is being made. Wait until it is done.'));
  return new Promise((resolve, reject) => {
    job = { resolve, reject };
    const w = start();
    const message = { layout, title };
    if (!sentFonts) { message.fontBytes = fontBytes; sentFonts = true; }
    w.postMessage(message);
  });
}
