import { cp, mkdir, rm } from 'node:fs/promises';

const publish = new URL('../dist/', import.meta.url);
const publicFiles = [
  '_redirects', 'index.html', 'motion.css', 'motion.js', 'assets',
  'hero-bg.png', 'login-bg.png', 'index-bazrfxrz.css', 'index-c0ngyax_.js',
];

await rm(publish, { recursive: true, force: true });
await mkdir(publish, { recursive: true });
await Promise.all(publicFiles.map((file) => cp(new URL(`../${file}`, import.meta.url), new URL(file, publish), {
  recursive: true,
})));
