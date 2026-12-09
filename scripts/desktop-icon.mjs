/** Draws the app icon (the panel's logo) to electron/build/icon.png, 1024 px, for electron-builder. */
import sharp from "sharp";
import path from "node:path";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="64" y="64" width="896" height="896" rx="200" fill="#323559"/>
  <g transform="translate(212 212) scale(25)"><path d="M3 12h4l2-5 4 10 2-5h6" fill="none" stroke="#aad9c8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>
</svg>`;
await sharp(Buffer.from(svg)).png().toFile(path.join(import.meta.dirname, "..", "electron", "build", "icon.png"));
console.log("electron/build/icon.png written");
