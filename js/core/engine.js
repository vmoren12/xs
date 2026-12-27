/* Puerta única al motor: revisar, medir y comprimir cualquier formato. */
import { analyzeAudio, pressAudio } from './audio.js';
import { analyzeImage, pressImage } from './images.js';
import { analyzeOffice, checkOffice, pressOffice } from './office.js';
import { analyzePdf } from './pdf.js';
import { checkPdf } from './pdf-check.js';
import { pressPdfFull } from './pdf-extras.js';

export async function check(file, type) {
  if (type === 'pdf') return checkPdf(file);
  if (type === 'off') return checkOffice(file);
  return { signed: false };
}

/** P(progreso | null, mensaje) avisa del avance; stale() dice si el trabajo ya no interesa. */
export function analyze(file, type, P, stale, profile) {
  if (type === 'pdf') return analyzePdf(file, P, stale);
  if (type === 'off') return analyzeOffice(file, P, stale);
  if (type === 'aud') return analyzeAudio(file, P, profile);
  return analyzeImage(file, P, stale);
}

/** Comprime hasta A.cap bytes sin bajar de la calidad que permite level (0, 1 o 2). */
export async function press(A, level, tick, stale) {
  const run = { pdf: pressPdfFull, off: pressOffice, aud: pressAudio, img: pressImage }[A.kind];
  return { notes: [], ...await run(A, level, tick, stale) };
}
