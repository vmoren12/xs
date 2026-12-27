/* Codifica PCM a MP3 fuera del hilo principal. Recibe { ch, rate, kbps, l, r }. */
/* global lamejs */
importScripts('../../vendor/lamejs/lame.js');

onmessage = e => {
  const j = e.data, enc = new lamejs.Mp3Encoder(j.ch, j.rate, j.kbps), out = [], N = 1152 * 20;
  for (let i = 0; i < j.l.length; i += N) {
    const b = j.ch === 2 ? enc.encodeBuffer(j.l.subarray(i, i + N), j.r.subarray(i, i + N)) : enc.encodeBuffer(j.l.subarray(i, i + N));
    if (b.length) out.push(new Uint8Array(b));
    if (i / N % 20 === 0) postMessage(i / j.l.length);
  }
  const end = enc.flush();
  if (end.length) out.push(new Uint8Array(end));
  postMessage(out);
};
