import { Font } from "@react-pdf/renderer";

let registered = false;

function fontSource(fileName: string): string {
  const url = new URL(`../../assets/fonts/${fileName}`, import.meta.url);
  if (typeof window !== "undefined") return url.href;
  const path = decodeURIComponent(url.pathname);
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path;
}

/** Registers Sarabun once. The family includes Thai and Latin glyphs. */
export function ensurePdfFont(): void {
  if (registered) return;
  registered = true;
  Font.register({
    family: "Sarabun",
    fonts: [
      { src: fontSource("Sarabun-Regular.ttf") },
      { src: fontSource("Sarabun-Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
}
