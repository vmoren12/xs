/* Reconoce qué es cada archivo y qué saldrá de él. */
import { FEATURES } from '../config.js';
import { extOf } from '../lib/format.js';

const RE = {
  pdf: /\.pdf$/i,
  off: /\.(docx|xlsx|pptx|docm|xlsm|pptm|odt|ods|odp|epub)$/i,
  zip: /\.zip$/i,
  aud: /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)$/i,
  img: /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i
};
const ACCEPT = ['application/pdf', '.pdf', 'image/*', '.heic', '.heif', '.docx', '.xlsx', '.pptx', '.docm', '.xlsm', '.pptm', '.odt', '.ods', '.odp', '.epub', '.zip', 'application/zip'];
export const accept = () => [...ACCEPT, ...(FEATURES.audio ? ['audio/*', '.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac'] : [])].join(',');

/** 'pdf' | 'off' | 'zip' | 'aud' | 'img' | null */
export function typeOf(f) {
  if (f.type === 'application/pdf' || RE.pdf.test(f.name)) return 'pdf';
  if (RE.off.test(f.name)) return 'off';
  if (RE.zip.test(f.name)) return 'zip';
  if (RE.aud.test(f.name) || (f.type || '').startsWith('audio/')) return FEATURES.audio ? 'aud' : null;
  return (f.type || '').startsWith('image/') || RE.img.test(f.name) ? 'img' : null;
}

export const outExt = (file, type) => ({ pdf: '.pdf', img: '.jpg', aud: '.mp3' })[type] || extOf(file.name);
