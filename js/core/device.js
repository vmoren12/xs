/** A partir de cuántos bytes conviene soltar memoria entre archivo y archivo. */
export const heavyLimit = () => matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 40e6 : 200e6;
/** Hasta qué tamaño se analiza un archivo por adelantado, mientras se elige el límite. Un escaneado de 13 MB tarda unos 5 s en un ordenador. */
export const studyLimit = () => matchMedia('(pointer: coarse)').matches ? 5e6 : 15e6;
