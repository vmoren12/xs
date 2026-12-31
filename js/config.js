/* Constantes de la aplicación y escaleras de calidad. */

/** Partes que se pueden encender o apagar sin borrar su código. */
export const FEATURES = { audio: false };

export const PRESETS = [5e5, 1e6, 2e6, 5e6];
export const MIN_LIMIT = 2e4;
export const MAX_LIMIT = 5e8;
/** En automático, lo que pesa menos no se toca, y tampoco lo que se reduciría menos de un 10 %. */
export const AUTO_MIN = 6e4;
export const AUTO_GAIN = 0.9;

/** 1 MB son 1.000.000 de bytes, y se deja un 2 % de margen bajo el límite pedido. */
export const MARGIN = 0.98;

/** Se lanza cuando la persona cambia algo y el trabajo en curso ya no sirve. */
export const STALE = Symbol('stale');

/** De mejor a peor. El orden importa: se compara por posición. */
export const ZONES = ['original', 'lossless', 'safe', 'legible', 'forced'];

/* Fotos: lado mayor en píxeles y calidad JPG. */
export const SAFE_LONG = 2000;
export const FLOOR_LONG = 1000;
export const MIN_LONG = 400;
export const SAFE_Q = 0.72;
export const FLOOR_Q = 0.5;
export const MIN_Q = 0.15;

/* Imágenes dentro de un PDF: [ppp, calidad JPG]. */
export const IMG_STEPS = [[300, .85], [220, .8], [180, .76], [150, .72], [150, .62], [135, .56], [120, .5], [100, .42], [85, .35], [72, .28], [60, .22], [50, .16]];
export const IMG_TOP = [600, .97]; // por encima del primero, solo para el ajuste fino
export const IMG_SAFE_LAST = 3;
export const IMG_FLOOR = 6;
export const IMG_LAST = 11;

/* Páginas convertidas en imagen por debajo del mínimo legible: solo si la persona lo decide. */
export const FORCE = [[110, .42], [96, .35], [84, .3], [72, .25], [60, .2], [50, .15]];

/* Documentos de oficina: [lado mayor en px, calidad JPG]. */
export const OFF_STEPS = [[2600, .86], [2000, .8], [1600, .75], [1280, .66], [1024, .58], [900, .5], [720, .4], [560, .3], [420, .22], [320, .15]];
export const OFF_TOP = [6000, .97];
export const OFF_SAFE = 2;
export const OFF_FLOOR = 5;
export const OFF_LAST = 9;

/* Audio: [kbps, frecuencia, canales]. */
export const AUDIO = {
  voice: { steps: [[128, 44100, 1], [96, 44100, 1], [64, 44100, 1], [48, 24000, 1], [40, 24000, 1], [32, 24000, 1], [24, 16000, 1], [16, 16000, 1], [8, 16000, 1]], safe: 48, floor: 32 },
  music: { steps: [[192, 44100, 2], [160, 44100, 2], [128, 44100, 2], [112, 44100, 2], [96, 44100, 2], [80, 32000, 2], [64, 32000, 2], [48, 24000, 1], [32, 24000, 1], [24, 16000, 1], [16, 16000, 1]], safe: 128, floor: 64 }
};

/** Bytes que se guardan dentro del límite para lo que se añade después de comprimir. */
export const PDFA_RESERVE = 7000;
export const OCR_PAGE_RESERVE = 9000;

export const OCR_LANGS = ['spa', 'cat', 'eng'];

export const ZIP_MAX_FILES = 300;
export const ZIP_MAX_BYTES = 1e9;
