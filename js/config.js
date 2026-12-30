// The app's names in one place. The repository name decides the web address
// (johnbui765.github.io/<REPO>/), the manifest id ("/<REPO>/") and the prefix of every
// cache and storage key. All of Two's web apps share one origin, so these must be unique.
// sw.js and manifest.webmanifest repeat them (a service worker can't import this file):
// tests/config.test.js checks that all three agree.

export const REPO = 'ENGLISH-HANDWRITING-PRACTICE';
export const PREFIX = 'english-handwriting-practice';   // caches: PREFIX + '-', storage keys: PREFIX + '.'
export const APP_NAME = 'English Worksheets';
