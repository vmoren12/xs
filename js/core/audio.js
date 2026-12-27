/* Grabaciones y notas de voz: salen en MP3. Se activa en config.js. */
import { AUDIO, MARGIN, STALE } from '../config.js';
import { AppError, msg } from '../i18n.js';
import { duration } from '../lib/format.js';
import { sleep } from '../lib/dom.js';
import { loadScript, WORKERS } from './vendor.js';
import { heavyLimit } from './device.js';

const sizeAt = (A, kbps) => kbps * 125 * A.dur + 1500;

/** Recalcula las zonas de calidad según lo que se oiga: 'voice' o 'music'. */
export function audioZones(A, profile = A.profile || 'voice') {
  const k = AUDIO[profile], last = k.steps[k.steps.length - 1][0];
  A.profile = profile;
  A.safe = Math.min(A.origBytes, sizeAt(A, k.safe));
  A.floor = Math.min(A.safe, sizeAt(A, k.floor));
  A.min = Math.min(A.floor, sizeAt(A, last));
  return A;
}

function lengthOf(blob) {
  return new Promise((res, rej) => {
    const a = document.createElement('audio'), u = URL.createObjectURL(blob);
    const end = (f, v) => { clearTimeout(timer); a.removeAttribute('src'); URL.revokeObjectURL(u); f(v); };
    const timer = setTimeout(() => end(rej, new Error('sin respuesta')), 15000);
    a.preload = 'metadata'; a.onloadedmetadata = () => end(res, a.duration); a.onerror = () => end(rej, new Error('no se lee')); a.src = u;
  });
}

async function decodeAudio(file, rate) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  try { return await new C(1, 1, rate).decodeAudioData(await file.arrayBuffer()); } catch { throw new AppError('err.audio', { name: file.name }); }
}

export async function analyzeAudio(file, P, profile) {
  P(.1, msg('busy.measure'));
  let dur = NaN;
  try { dur = await lengthOf(file); } catch { /* se mide descodificando */ }
  if (!isFinite(dur) || dur <= 0) dur = (await decodeAudio(file, 16000)).duration;
  return audioZones({ kind: 'aud', file, origBytes: file.size, dur, pages: 0 }, profile);
}

const FRAME = 1152 * 20;
function encodeInWorker(job, onP, stale) {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('mp3.worker.js', WORKERS)), end = (f, v) => { w.terminate(); f(v); };
    w.onmessage = e => { if (stale()) end(rej, STALE); else if (typeof e.data === 'number') onP(e.data); else end(res, new Blob(e.data, { type: 'audio/mpeg' })); };
    w.onerror = e => { e.preventDefault(); end(rej, new Error('worker')); };
    w.postMessage(job);
  });
}
/** Sin Worker: en la propia página, por tandas. */
async function encodeHere(job, onP, stale) {
  await loadScript('lamejs/lame.js');
  const E = new window.lamejs.Mp3Encoder(job.ch, job.rate, job.kbps), out = [];
  for (let i = 0; i < job.l.length; i += FRAME) {
    const b = job.ch === 2 ? E.encodeBuffer(job.l.subarray(i, i + FRAME), job.r.subarray(i, i + FRAME)) : E.encodeBuffer(job.l.subarray(i, i + FRAME));
    if (b.length) out.push(new Uint8Array(b));
    if (i / FRAME % 10 === 0) { onP(i / job.l.length); await sleep(0); if (stale()) throw STALE; }
  }
  out.push(new Uint8Array(E.flush()));
  return new Blob(out, { type: 'audio/mpeg' });
}

export async function pressAudio(A, level, tick, stale) {
  const B = A.cap * MARGIN, K = AUDIO[A.profile], bottom = [K.safe, K.floor, 0][level];
  const ok = K.steps.filter(s => s[0] >= bottom), [kbps, rate, wanted] = ok.find(s => sizeAt(A, s[0]) <= B) || ok[ok.length - 1];
  if (A.dur * rate * 8 > (heavyLimit() < 1e8 ? 350e6 : 1.1e9)) throw new AppError('err.audioLong', { dur: duration(A.dur) });
  tick(.05, msg('busy.open'));
  const buf = await decodeAudio(A.file, rate);
  if (stale()) throw STALE;
  const ch = Math.min(wanted, buf.numberOfChannels), n = buf.length;
  const chan = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const pcm = get => { const o = new Int16Array(n); for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, get(i))); o[i] = v < 0 ? v * 32768 : v * 32767; } return o; };
  const l = ch === 2 || chan.length === 1 ? pcm(i => chan[0][i]) : pcm(i => { let s = 0; for (const c of chan) s += c[i]; return s / chan.length; });
  const job = { ch, rate, kbps, l, r: ch === 2 ? pcm(i => chan[1][i]) : null };
  const onP = p => tick(.15 + .8 * p, msg('busy.audio', { p: Math.round(p * 100) }));
  const blob = await encodeInWorker(job, onP, stale).catch(e => { if (e === STALE) throw e; return encodeHere(job, onP, stale); });
  let d = 0; try { d = await lengthOf(blob); } catch { /* cuenta como fallo de comprobación */ }
  if (Math.abs(d - A.dur) > 2 + A.dur * .01) throw new AppError('err.audioVerify');
  const zone = kbps >= K.safe ? 'safe' : kbps >= K.floor ? 'legible' : 'forced';
  return { kind: 'aud', data: blob, outBytes: blob.size, zone, detail: [msg('detail.audio', { kbps, stereo: ch === 2, dur: duration(A.dur) })] };
}
