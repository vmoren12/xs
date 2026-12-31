<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-dark.svg">
    <img src="assets/brand/logo.svg" alt="Prensit" width="280">
  </picture>
</p>

<p align="center">
  Comprime PDF, fotos y documentos en el navegador, sin subirlos a ningún sitio.<br>
  <a href="https://vmoren12.github.io/xs/"><b>Abrir Prensit</b></a>
</p>

![Un PDF escaneado con el tamaño sugerido y la vista previa del antes y el después](docs/captura.png)

## Cómo se usa

1. Suelta los archivos en la prensa. Se revisan y se muestra cuánto pesan, sin comprimir nada todavía.
2. Déjalo en «Automático», que reduce cada archivo hasta donde no se nota y anuncia en cuánto quedará, o elige un tamaño máximo.
3. Pulsa «Comprimir», compara el resultado con el original y descárgalo.

## Qué hace

- Reduce PDF, JPG, PNG, WebP, Word, Excel, PowerPoint, EPUB y ZIP hasta el tamaño que elijas, archivo a archivo o en total.
- Varios archivos se descargan en un ZIP, que cuenta para el límite total. Si se carga un ZIP, se devuelve otro con las mismas carpetas.
- Si con ese tamaño el documento dejaría de leerse bien, propone el mínimo legible. Se acepta con un botón o se baja hasta el límite.
- Compara el original y el comprimido de cada archivo, página a página y con lupa, antes de descargar.
- Divide y une PDF, convierte fotos en PDF, reconoce texto (OCR en español, catalán e inglés) y guarda en PDF/A-2b.
- Respeta los PDF firmados: no los toca sin permiso.
- En español e inglés, con tema claro y oscuro, en móvil y en escritorio. Una vez abierta, funciona sin conexión con los componentes que ya se hayan usado. Se puede instalar como app: entonces se guardan todos, unos 10 MB.

## Límites

- No hay un tamaño máximo de archivo: depende de la memoria del dispositivo. En un ordenador con 8 GB, un PDF escaneado de 200 MB tarda unos 45 segundos y uno de 450 MB, casi 3 minutos.
- Un ZIP puede llevar hasta 300 archivos y 1 GB descomprimido.
- No abre archivos con contraseña ni los formatos antiguos de Office (`.doc`, `.xls`, `.ppt`). Las fotos HEIC dependen del navegador.

## Privacidad

Los archivos se procesan en el propio dispositivo. La página lleva una política de seguridad (CSP) que solo le permite conectarse a su propio servidor para cargar sus componentes. No hay cookies, analítica ni servicios externos.

## Usarla en local

No hay dependencias que instalar ni nada que compilar. Hace falta un servidor estático, porque los módulos de JavaScript no se cargan desde `file://`:

```sh
npx serve .
```

## Estructura

```
index.html          Página
css/                base.css: colores, letra y botones. app.css: componentes
js/main.js          Arranque
js/session.js       Lista de archivos, reparto del límite y cola de trabajo
js/settings.js      Preferencias, guardadas en el navegador
js/i18n.js          Traducción. Los textos están en js/locales/
js/core/            Compresión, comprobaciones, OCR, PDF/A y ZIP. No toca la interfaz
js/ui/              Interfaz
js/workers/         OCR y MP3 en segundo plano
vendor/             Componentes de terceros, con sus licencias
sw.js               Funcionamiento sin conexión
```

Para añadir un idioma, copia `js/locales/es.js`, tradúcelo y regístralo en `js/i18n.js`. Si cambias algo de `vendor/` o `assets/`, sube el número de `CACHE` en `sw.js`.

La compresión de audio está escrita pero desactivada: se activa con `FEATURES.audio` en `js/config.js`.

## English

Prensit compresses PDFs, photos, Office documents, EPUBs and ZIPs in your browser. Pick a size, compare before and after on every page, and accept the suggested size when your limit would make a file hard to read. Nothing is uploaded. [Open Prensit](https://vmoren12.github.io/xs/).

## Licencia

[MIT](LICENSE.txt), © 2026 Víctor Mariano Moreno de la Torre. Los componentes de terceros conservan la suya: [vendor/NOTICES.txt](vendor/NOTICES.txt).
