/* Ajuste fino. Las escaleras de calidad tienen pocos escalones: cuando el tamaño se elige a mano,
   se busca también entre dos de ellos para acercarse a lo pedido. */

/** Escalón i de una escalera; 6,5 es la mitad del camino entre el sexto y el séptimo. El -1 es top, por encima del primero. */
export function stepAt(ladder, i, top) {
  const low = Math.floor(i), k = i - low, a = low < 0 ? top : ladder[low];
  return k ? a.map((v, j) => v + (ladder[low + 1][j] - v) * k) : a;
}

/**
 * Parte del escalón idx, que ya cabe en budget, y sube hacia el anterior mientras siga cabiendo.
 * @param {(i: number) => Promise<object>} run comprime con el escalón i
 * @param {(r: object) => number} sizeOf
 * @param {number} [above] lo que ocupa el escalón anterior, si ya se sabe
 */
export async function refine(run, sizeOf, idx, budget, above = 0) {
  let fits = idx, over = idx - 1, best = await run(idx), under = sizeOf(best);
  const start = performance.now(), near = Math.max(1500, budget * .01);
  /* En archivos muy pesados cada intento es lento: se corta a los pocos segundos. */
  for (let k = 0; k < 6 && under <= budget && budget - sizeOf(best) > near && performance.now() - start < 5000; k++) {
    /* Con los dos extremos conocidos se estima dónde está lo pedido; si no, a la mitad. */
    const guess = above > under ? Math.log(budget * .993 / under) / Math.log(above / under) : .5;
    const mid = fits + (over - fits) * Math.max(.08, Math.min(.92, guess)), r = await run(mid), size = sizeOf(r);
    if (size > budget) { over = mid; above = size; continue; }
    fits = mid; under = size;
    if (size > sizeOf(best)) best = r; // con ruido, más resolución puede ocupar menos
  }
  return best;
}
