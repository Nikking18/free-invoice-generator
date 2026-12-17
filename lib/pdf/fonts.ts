import path from 'node:path';
import { Font } from '@react-pdf/renderer';

let registered = false;

/**
 * Register bundled Unicode fonts so currency symbols like ₹ € £ ¥ render correctly
 * (the 14 built-in PDF fonts cannot draw ₹).
 */
export function registerPdfFonts(): void {
  if (registered) return;
  const dir = path.join(process.cwd(), 'assets', 'fonts');

  Font.register({
    family: 'NotoSans',
    fonts: [
      { src: path.join(dir, 'NotoSans-Regular.ttf'), fontWeight: 400 },
      { src: path.join(dir, 'NotoSans-Bold.ttf'), fontWeight: 700 },
    ],
  });
  Font.register({
    family: 'NotoSerif',
    fonts: [
      { src: path.join(dir, 'NotoSerif-Regular.ttf'), fontWeight: 400 },
      { src: path.join(dir, 'NotoSerif-Bold.ttf'), fontWeight: 700 },
    ],
  });

  // Never hyphenate words (invoice numbers, emails, addresses)
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}
