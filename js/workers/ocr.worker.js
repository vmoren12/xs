/* Reconocimiento de texto con Tesseract (WebAssembly).
   1.º { id, wasm, langs: { spa: bytes… } } prepara el motor. 2.º { id, img, dpi } reconoce una página. */
/* global TesseractCore */
importScripts('../../vendor/tesseract/tesseract-core.js');

let M, api, current;
onmessage = async e => {
  const d = e.data;
  current = d.id;
  try {
    if (d.wasm) {
      M = await TesseractCore({ wasmBinary: d.wasm, TesseractProgress(p) { postMessage({ id: current, p }); } });
      const names = Object.keys(d.langs);
      for (const n of names) M.FS.writeFile(`./${n}.traineddata`, d.langs[n]);
      api = new M.TessBaseAPI();
      if (api.Init(null, names.join('+'), 1) === -1) throw Error('init');
      api.SetVariable('tessedit_pageseg_mode', '3');
      postMessage({ id: d.id, ready: 1 });
      return;
    }
    api.SetVariable('user_defined_dpi', String(d.dpi));
    M.FS.writeFile('/input', d.img);
    if (api.SetImageFile(1, 0) === 1) throw Error('image');
    api.Recognize(null);
    const text = api.GetUTF8Text(), conf = api.MeanTextConf();
    const R = new M.TessPDFRenderer('tesseract-ocr', '/', true);
    R.BeginDocument(''); R.AddImage(api); R.EndDocument();
    M._free(R);
    postMessage({ id: d.id, text, conf, pdf: M.FS.readFile('/tesseract-ocr.pdf') });
  } catch (x) { postMessage({ id: d.id, err: String(x && x.message || x) }); }
};
