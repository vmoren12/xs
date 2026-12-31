/* PDF/A-2b: detecta lo que lo impide y prepara el documento. */
import { msg } from '../i18n.js';

const ICC_SRGB = 'AAADxAAAAAACEAAAbW50clJHQiBYWVogB+oADAAYAAAAAAAAYWNzcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJZGVzYwAAAPAAAABfY3BydAAAAVAAAAAYd3RwdAAAAWgAAAAUclhZWgAAAXwAAAAUZ1hZWgAAAZAAAAAUYlhZWgAAAaQAAAAUclRSQwAAAbgAAAIMZ1RSQwAAAbgAAAIMYlRSQwAAAbgAAAIMZGVzYwAAAAAAAAAFc1JHQgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAdGV4dAAAAABEb21pbmlvIHB1YmxpY28AWFlaIAAAAAAAAPbWAAEAAAAA0y1YWVogAAAAAAAAb6MAADj2AAADkVhZWiAAAAAAAABilAAAt4UAABjcWFlaIAAAAAAAACShAAAPhQAAttRjdXJ2AAAAAAAAAQAAAAAUACgAPABQAGMAdwCLAJ8AswDHANsA8QEIASABOQFUAW8BjAGrAcoB6wIOAjICVwJ9AqUCzgL5AyUDUwOCA7MD5QQYBE0EhAS8BPYFMgVvBa0F7QYvBnMGuAb+B0cHkQfdCCoIegjKCR0JcgnICiAKeQrVCzILkQvyDFUMug0gDYgN8g5eDswPPA+uECEQlxEOEYgSAxKAEwATgRQEFIkVEBWaFiUWshdBF9MYZhj7GZMaLBrIG2YcBhynHUwd8h6aH0Qf8SCgIVAiBCK5I3AkKiTlJaMmZCcmJ+sosSl7KkYrFCvjLLYtii5hLzowFTDyMdIytDOZNIA1aTZVN0I4MzklOho7EjwLPQc+Bj8HQApBEEIYQyNEMEU/RlFHZUh8SZVKsUvPTPBOE085UGFRjFK5U+lVG1ZQV4dYwVn+Wz1cfl3CXwlgUmGeYu1kPmWRZuhoQGmcavpsW22+byRwjXH4c2Z013ZKd8B5OXq0fDJ9s383gL2CRoPRhV+G8IiEihuLtI1Qju+QkJI1k9yVhpcymOKalJxJngGfu6F5ozmk/KbCqIuqVqwlrfavyrGhs3u1V7c3uRm6/7znvtLAwMKxxKXGnMiVypLMkc6U0JnSodSt1rvYzNrg3PffEeEu407lceeX6cDr7O4b8E3ygvS69vX5M/t0/bj//w==';
const FONT_FILES = ['FontFile', 'FontFile2', 'FontFile3'];
/* Lo que impide convertirlo tal cual. Solo mira lo que el documento usa de verdad. Devuelve mensajes cortos. */
export function pdfaIssues(doc) {
  const { PDFName, PDFDict, PDFRawStream, PDFArray, PDFRef } = window.PDFLib, N = PDFName.of, ctx = doc.context;
  const out = new Set(), fonts = new Set(), seen = new Set(), content = new Set();
  const nameOf = v => v instanceof PDFName ? v.decodeText() : '';
  const CMYK = 'cmyk';
  for (const p of doc.getPages()) { const a = ctx.lookup(p.node.get(N('Contents'))); if (a instanceof PDFArray) for (let i = 0; i < a.size(); i++) content.add(ctx.lookup(a.get(i))); else if (a) content.add(a); }
  const stack = [[doc.catalog, '']];
  while (stack.length) {
    let [o, key] = stack.pop();
    if (o instanceof PDFRef) o = ctx.lookup(o);
    if (o instanceof PDFName) { if (o === N('DeviceCMYK') && key !== 'Alternate') out.add(CMYK); continue; }
    if (!o || seen.has(o)) continue;
    if (o instanceof PDFArray) { seen.add(o); for (let i = 0; i < o.size(); i++) stack.push([o.get(i), key]); continue; }
    const d = o instanceof PDFRawStream ? o.dict : o;
    if (!(d instanceof PDFDict)) continue;
    seen.add(o);
    const get = k => ctx.lookup(d.get(N(k))), sub = nameOf(get('Subtype'));
    if (o instanceof PDFRawStream) {
      const f = get('Filter'), fs = f instanceof PDFArray ? Array.from({ length: f.size() }, (_, i) => nameOf(ctx.lookup(f.get(i)))) : [nameOf(f)];
      if (fs.includes('LZWDecode')) out.add('lzw');
      if ((content.has(o) || sub === 'Form') && o.contents.length < 4e6) {
        try { const t = new TextDecoder('latin1').decode(window.PDFLib.decodePDFRawStream(o).decode()); if (/(?:^|\s)(?:[-+]?[\d.]+\s+){4}[kK](?=\s|$)/.test(t)) out.add(CMYK); } catch (e) {}
      }
    }
    if (d.get(N('Rect')) && sub && !['Link', 'Popup', 'Movie', 'Sound', 'Screen', '3D', 'RichMedia', 'FileAttachment'].includes(sub)) {
      const ap = get('AP'), r = get('Rect'), v = r instanceof PDFArray && r.size() === 4 ? [0, 1, 2, 3].map(i => { const n = ctx.lookup(r.get(i)); return n && n.asNumber ? n.asNumber() : 0; }) : [0, 0, 0, 0];
      if (!(ap instanceof PDFDict && ap.get(N('N'))) && (v[0] !== v[2] || v[1] !== v[3])) out.add('noAppearance');
    }
    for (const [k, v] of d.entries()) if (k !== N('Parent')) stack.push([v, k.decodeText()]);
  }
  /* Solo cuentan las letras con las que de verdad se escribe algo. */
  const useFont = f => {
    if (!(f instanceof PDFDict)) return;
    const kids = ctx.lookup(f.get(N('DescendantFonts'))), d = kids instanceof PDFArray ? ctx.lookup(kids.get(0)) : f;
    if (!(d instanceof PDFDict) || nameOf(ctx.lookup(d.get(N('Subtype')))) === 'Type3') return;
    const fd = ctx.lookup(d.get(N('FontDescriptor')));
    if (!(fd instanceof PDFDict) || !FONT_FILES.some(k => fd.get(N(k)))) fonts.add(nameOf(ctx.lookup(d.get(N('BaseFont')))).replace(/^[A-Z]{6}\+/, '').split(/[,-]/)[0] || '?');
  };
  const scan = (streams, res) => {
    const F = res instanceof PDFDict ? ctx.lookup(res.get(N('Font'))) : null; if (!(F instanceof PDFDict)) return;
    let t = '';
    try { t = streams.map(x => new TextDecoder('latin1').decode(window.PDFLib.decodePDFRawStream(x).decode())).join('\n'); }
    catch (e) { F.entries().forEach(([, v]) => useFont(ctx.lookup(v))); return; }
    let cur = '', st = [];
    for (const m of t.matchAll(/\/([^\s\/\[\]()<>]+)\s+[-+\d.]+\s+Tf\b|(?<=^|\s)(q|Q)(?=\s|$)|[)>\]]\s*(?:TJ|Tj|'|")/g)) {
      if (m[1]) cur = m[1];
      else if (m[2] === 'q') st.push(cur);
      else if (m[2]) cur = st.length ? st.pop() : cur;
      else if (cur) useFont(ctx.lookup(F.get(N(cur))));
    }
  };
  for (const p of doc.getPages()) { const a = ctx.lookup(p.node.get(N('Contents'))), L = a instanceof PDFArray ? Array.from({ length: a.size() }, (_, i) => ctx.lookup(a.get(i))) : [a]; scan(L.filter(x => x instanceof PDFRawStream), p.node.Resources()); }
  for (const o of seen) if (o instanceof PDFRawStream && (nameOf(ctx.lookup(o.dict.get(N('Subtype')))) === 'Form' || o.dict.get(N('PatternType')))) scan([o], ctx.lookup(o.dict.get(N('Resources'))));
  return [...[...out].map(k => msg('pdfa.' + k)), ...(fonts.size ? [msg('pdfa.fonts', { names: [...fonts].slice(0, 3).join(', ') })] : [])];
}

const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function makePdfA(doc, fallbackTitle) {
  const { PDFName, PDFDict, PDFArray, PDFRawStream, PDFNumber, PDFString, PDFHexString } = window.PDFLib, N = PDFName.of, ctx = doc.context, cat = doc.catalog;
  const BAD_ACT = new Set(['Launch', 'Sound', 'Movie', 'ResetForm', 'ImportData', 'JavaScript', 'Hide', 'SetOCGState', 'Rendition', 'Trans', 'GoTo3DView', 'SubmitForm']);
  const BAD_ANN = new Set(['Movie', 'Sound', 'Screen', '3D', 'RichMedia', 'FileAttachment']);
  const NAMED = new Set(['NextPage', 'PrevPage', 'FirstPage', 'LastPage']);
  const nm = v => { v = ctx.lookup(v); return v instanceof PDFName ? v.decodeText() : ''; };
  const badAction = a => { a = ctx.lookup(a); return a instanceof PDFDict && (BAD_ACT.has(nm(a.get(N('S')))) || (nm(a.get(N('S'))) === 'Named' && !NAMED.has(nm(a.get(N('N')))))); };
  for (const k of ['AA', 'Perms', 'Requirements', 'NeedsRendering', 'Collection', 'AF', 'Metadata', 'OutputIntents']) cat.delete(N(k));
  if (badAction(cat.get(N('OpenAction')))) cat.delete(N('OpenAction'));
  const names = ctx.lookup(cat.get(N('Names'))); if (names instanceof PDFDict) for (const k of ['JavaScript', 'EmbeddedFiles', 'AlternatePresentations']) names.delete(N(k));
  const form = ctx.lookup(cat.get(N('AcroForm'))); if (form instanceof PDFDict) { form.delete(N('NeedAppearances')); form.delete(N('XFA')); }
  const oc = ctx.lookup(cat.get(N('OCProperties')));
  if (oc instanceof PDFDict) { const fix = (c, i) => { c = ctx.lookup(c); if (c instanceof PDFDict) { c.delete(N('AS')); if (!c.get(N('Name'))) c.set(N('Name'), PDFString.of('Layers ' + i)); } }; fix(oc.get(N('D')), 0); const cs = ctx.lookup(oc.get(N('Configs'))); if (cs instanceof PDFArray) for (let i = 0; i < cs.size(); i++) fix(cs.get(i), i + 1); }
  for (const p of doc.getPages()) {
    p.node.delete(N('AA')); p.node.delete(N('PresSteps'));
    const an = ctx.lookup(p.node.get(N('Annots'))); if (!(an instanceof PDFArray)) continue;
    for (let i = an.size() - 1; i >= 0; i--) {
      const a = ctx.lookup(an.get(i)); if (!(a instanceof PDFDict)) continue;
      const st = nm(a.get(N('Subtype'))); if (BAD_ANN.has(st)) { an.remove(i); continue; }
      const f = ctx.lookup(a.get(N('F'))), v = f instanceof PDFNumber ? f.asNumber() : 0;
      if (st !== 'Popup') a.set(N('F'), PDFNumber.of((v | 4) & ~(1 | 2 | 32 | 256)));
      a.delete(N('AA')); if (st === 'Widget' || badAction(a.get(N('A')))) a.delete(N('A'));
      const ap = ctx.lookup(a.get(N('AP'))); if (ap instanceof PDFDict) { ap.delete(N('D')); ap.delete(N('R')); }
    }
  }
  const seen = new Set();
  const clean = o => {
    const d = o instanceof PDFRawStream ? o.dict : o;
    if (d instanceof PDFArray) { if (!seen.has(d)) { seen.add(d); for (let i = 0; i < d.size(); i++) clean(d.get(i)); } return; }
    if (!(d instanceof PDFDict) || seen.has(d)) return;
    seen.add(d);
    const type = nm(d.get(N('Type'))), sub = nm(d.get(N('Subtype')));
    d.delete(N('Metadata'));
    if (d.get(N('FT'))) d.delete(N('AA'));
    if (sub === 'Image') { d.delete(N('Interpolate')); d.delete(N('Alternates')); d.delete(N('OPI')); }
    if (sub === 'Form') { d.delete(N('OPI')); d.delete(N('PS')); }
    if (type === 'ExtGState' || d.get(N('TR')) || d.get(N('TR2'))) { d.delete(N('TR')); d.delete(N('TR2')); d.delete(N('HTP')); d.delete(N('HTO')); }
    if (type === 'FontDescriptor') { d.delete(N('CIDSet')); d.delete(N('CharSet')); }
    if (sub === 'CIDFontType2' && !d.get(N('CIDToGIDMap'))) d.set(N('CIDToGIDMap'), N('Identity'));
    for (const [, v] of d.entries()) clean(v);
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) clean(o);
  const icc = ctx.register(ctx.flateStream(Uint8Array.from(atob(ICC_SRGB), c => c.charCodeAt(0)), { N: 3 }));
  cat.set(N('OutputIntents'), ctx.obj([ctx.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('sRGB'), Info: PDFString.of('sRGB'), DestOutputProfile: icc })]));
  let title = '', author = ''; try { title = doc.getTitle() || ''; author = doc.getAuthor() || ''; } catch (e) {}
  title = title || fallbackTitle; const now = new Date(Math.floor(Date.now() / 1000) * 1000), iso = now.toISOString().replace('.000Z', 'Z');
  ctx.trailerInfo.Info = undefined;
  doc.setTitle(title); if (author) doc.setAuthor(author); doc.setProducer('Prensit'); doc.setCreator('Prensit'); doc.setCreationDate(now); doc.setModificationDate(now);
  const xmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
<pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title>${author ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(author)}</rdf:li></rdf:Seq></dc:creator>` : ''}
<xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate><xmp:CreatorTool>Prensit</xmp:CreatorTool><pdf:Producer>Prensit</pdf:Producer></rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  cat.set(N('Metadata'), ctx.register(ctx.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })));
  const id = PDFHexString.of([...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join(''));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
}
