/**
 * Client-only registration of custom fonts for @react-pdf/renderer.
 * Kept separate from pdfFonts.ts so HTML preview can import font metadata
 * without pulling react-pdf into the server bundle.
 */

import { Font } from '@react-pdf/renderer';
import { CUSTOM_FONTS } from '@/lib/pdfFonts';

let registered = false;

/**
 * Register custom TTF fonts with @react-pdf/renderer (idempotent).
 * Call before creating/exporting PDFs on the client.
 */
export function registerPdfFonts(): void {
  if (registered || typeof window === 'undefined') return;
  registered = true;

  for (const font of CUSTOM_FONTS) {
    Font.register({ family: font.id, src: font.urls.regular });
    Font.register({ family: `${font.id}-Bold`, src: font.urls.bold });
    Font.register({ family: `${font.id}-Italic`, src: font.urls.italic });
    Font.register({ family: `${font.id}-BoldItalic`, src: font.urls.boldItalic });
  }

  // Avoid hyphenation hyphen glyph issues with some custom fonts
  Font.registerHyphenationCallback((word) => [word]);
}
