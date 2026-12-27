/* Archivos de ejemplo, fabricados aquí mismo para poder probar sin tener nada a mano. */
import { getLang } from './i18n.js';
import { sleep } from './lib/dom.js';
import { encode } from './core/images.js';
import { loadPdfLib } from './core/vendor.js';

const TEXT = {
  es: {
    pdf: 'ejemplo_escaneado.pdf', photo: 'ejemplo_paisaje.png', title: 'Solicitud de ejemplo', heading: 'SOLICITUD DE AYUDA PARA MATERIAL ESCOLAR',
    sub: p => `Curso 2026-2027, página ${p} de 3`, fields: ['Nombre y apellidos', 'DNI / NIE', 'Centro educativo', 'Curso y grupo', 'Teléfono de contacto'], sign: 'Firma de la persona solicitante',
    body: [
      'La persona abajo firmante solicita la concesión de la ayuda para la adquisición de libros de texto y material escolar correspondiente al curso indicado, y declara que todos los datos que constan en esta solicitud son ciertos.',
      'Se adjunta la documentación acreditativa de la situación económica de la unidad familiar, así como el certificado de matrícula expedido por el centro educativo.',
      'La presentación de esta solicitud implica la autorización a la administración para consultar los datos necesarios para su tramitación, de acuerdo con la normativa vigente de protección de datos.',
      'En caso de que la documentación presentada sea incompleta, se requerirá a la persona interesada para que la enmiende en un plazo de diez días hábiles.'
    ]
  },
  en: {
    pdf: 'scanned_example.pdf', photo: 'landscape_example.png', title: 'Sample application', heading: 'APPLICATION FOR A SCHOOL SUPPLIES GRANT',
    sub: p => `School year 2026-2027, page ${p} of 3`, fields: ['Full name', 'ID number', 'School', 'Year and class', 'Contact telephone'], sign: 'Signature of the applicant',
    body: [
      'The undersigned applies for a grant towards the purchase of textbooks and school supplies for the school year stated above, and declares that all the information given in this application is true.',
      'Supporting documents on the financial situation of the household are attached, together with the certificate of enrolment issued by the school.',
      'By submitting this application, the applicant authorises the administration to consult the data needed to process it, in accordance with current data protection rules.',
      'If the documents submitted are incomplete, the applicant will be asked to correct them within ten working days.'
    ]
  }
};

function grain(x, w, h, amp, color) {
  const id = x.getImageData(0, 0, w, h), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - .5) * amp;
    d[i] += n + (color ? (Math.random() - .5) * amp * .5 : 0);
    d[i + 1] += n;
    d[i + 2] += n + (color ? (Math.random() - .5) * amp * .5 : 0);
  }
  x.putImageData(id, 0, 0);
}
export async function examplePhoto() {
  const w = 2400, h = 1600;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, h * .65);
  sky.addColorStop(0, '#6d9ac2'); sky.addColorStop(1, '#f1d09c');
  x.fillStyle = sky; x.fillRect(0, 0, w, h);
  x.fillStyle = '#fff3d4'; x.beginPath(); x.arc(w * .7, h * .4, 110, 0, Math.PI * 2); x.fill();
  const ridge = (base, amp, freq, color, seed) => {
    x.fillStyle = color; x.beginPath(); x.moveTo(0, h);
    for (let i = 0; i <= w; i += 8) x.lineTo(i, base + Math.sin(i * freq + seed) * amp + Math.sin(i * freq * 2.7 + seed * 3) * amp * .35);
    x.lineTo(w, h); x.closePath(); x.fill();
  };
  ridge(h * .5, 70, .004, '#8a8fa6', 1);
  ridge(h * .58, 55, .006, '#5d6b7a', 2);
  ridge(h * .66, 40, .009, '#3b4945', 4);
  const sea = x.createLinearGradient(0, h * .72, 0, h);
  sea.addColorStop(0, '#3e6f8e'); sea.addColorStop(1, '#1d3a4c');
  x.fillStyle = sea; x.fillRect(0, h * .72, w, h * .28);
  x.fillStyle = 'rgba(255,240,200,.35)';
  for (let i = 0; i < 38; i++) x.fillRect(w * .7 - 130 + Math.random() * 200, h * .73 + i * 11, 60 + Math.random() * 120, 3);
  grain(x, w, h, 28, true);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  return new File([blob], TEXT[getLang()].photo, { type: 'image/png' });
}
function para(x, text, left, top, maxW, lh) {
  let line = '', y = top;
  for (const w of text.split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (x.measureText(t).width > maxW && line) { x.fillText(line, left, y); line = w; y += lh; } else line = t;
  }
  if (line) { x.fillText(line, left, y); y += lh; }
  return y;
}
export async function examplePdf() {
  await loadPdfLib();
  const W = 1654, H = 2339;
  const T = TEXT[getLang()];
  const doc = await window.PDFLib.PDFDocument.create();
  doc.setTitle(T.title);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { alpha: false });
  for (let p = 0; p < 3; p++) {
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#f3f1ea'; x.fillRect(0, 0, W, H);
    x.translate(W / 2, H / 2); x.rotate((p % 2 ? -1 : 1) * .0045); x.translate(-W / 2, -H / 2);
    x.fillStyle = '#2a2a2e';
    x.font = 'bold 46px Georgia, "Times New Roman", serif';
    x.fillText(T.heading, 150, 230);
    x.font = '30px Georgia, "Times New Roman", serif';
    x.fillText(T.sub(p + 1), 150, 290);
    x.fillRect(150, 320, W - 300, 4);
    let y = 420;
    if (p === 0) {
      for (const f of T.fields) {
        x.font = '28px Georgia, serif'; x.fillText(f, 150, y);
        x.fillRect(560, y + 6, W - 710, 2); y += 92;
      }
      y += 40;
    }
    x.font = '32px Georgia, "Times New Roman", serif';
    for (let k = 0; k < 4; k++) { y = para(x, T.body[(k + p) % T.body.length], 150, y, W - 300, 50) + 34; }
    if (p === 2) {
      x.font = '28px Georgia, serif'; x.fillText(T.sign, 150, H - 420);
      x.strokeStyle = '#1f2a55'; x.lineWidth = 5; x.beginPath(); x.moveTo(170, H - 300);
      x.bezierCurveTo(260, H - 420, 320, H - 220, 400, H - 320); x.bezierCurveTo(460, H - 390, 520, H - 260, 640, H - 330); x.stroke();
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
    grain(x, W, H, 22, false);
    const b = await encode(c, .93);
    const img = await doc.embedJpg(new Uint8Array(await b.arrayBuffer()));
    doc.addPage([595.28, 841.89]).drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
    await sleep(0);
  }
  c.width = c.height = 0;
  const bytes = await doc.save();
  return new File([bytes], T.pdf, { type: 'application/pdf' });
}
