/** A partir de cuántos bytes conviene soltar memoria entre archivo y archivo. */
export const heavyLimit = () => matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 40e6 : 200e6;
