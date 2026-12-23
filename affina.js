// Superfici più lisce per la vista di dettaglio: ogni triangolo diventa una piccola superficie curva
// (triangoli PN) che segue le normali del modello. I vertici originali non si spostano e gli spigoli
// vivi restano tali: si arrotonda la forma, non si aggiungono particolari che il modello non ha.
export function affina({pos, nor, col, ix, n}) { // funzioni di lettura (i → [x,y,z]), indici, divisioni per lato
  const loc = new Map(), da = [], P = [], N = [], C = [];
  for (const i of ix) if (!loc.has(i)) { loc.set(i, da.length); da.push(i); }
  // vertici nello stesso punto: normale comune, oppure spigolo se le normali divergono troppo
  const unici = new Map(), di = new Int32Array(da.length), somma = [], spigolo = [], prima = [];
  da.forEach((i, k) => {
    const p = pos(i), m = nor(i), l = Math.hypot(...m) || 1; m[0] /= l; m[1] /= l; m[2] /= l; P.push(p); N.push(m); C.push(col(i));
    const c = p.join(); let u = unici.get(c);
    if (u == null) { unici.set(c, u = somma.length); somma.push([0, 0, 0]); spigolo.push(false); prima.push(m); }
    di[k] = u; for (let d = 0; d < 3; d++) somma[u][d] += m[d];
    if (m[0] * prima[u][0] + m[1] * prima[u][1] + m[2] * prima[u][2] < .7) spigolo[u] = true;
  });
  somma.forEach(m => { const l = Math.hypot(...m) || 1; m[0] /= l; m[1] /= l; m[2] /= l; });
  // punto di controllo a un terzo del lato a→b: dipende solo dal lato, quindi non si aprono fessure
  const controllo = (a, b) => {
    const A = P[a], B = P[b], ua = di[a], ub = di[b], m = somma[ua], e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    let w = 0;
    if (!spigolo[ua] && m[0] * somma[ub][0] + m[1] * somma[ub][1] + m[2] * somma[ub][2] > .2) { const L = Math.hypot(...e) * .35; w = Math.max(-L, Math.min(L, e[0] * m[0] + e[1] * m[1] + e[2] * m[2])); }
    return [0, 1, 2].map(d => A[d] + (e[d] - w * m[d]) / 3);
  };
  const T = ix.length / 3, perT = (n + 1) * (n + 2) / 2;
  const maxV = T * perT, op = new Float32Array(maxV * 3), on = new Float32Array(maxV * 3), oc = new Uint8Array(maxV * 4), oi = new Uint32Array(T * n * n * 3);
  let v = 0, q = 0; const lati = new Map(), vert = new Int32Array(da.length).fill(-1), g = new Int32Array(perT);
  const riga = (a, b) => a * (n + 1) - a * (a - 1) / 2 + b; // a = passi verso il secondo vertice, b = verso il terzo
  for (let t = 0; t < ix.length; t += 3) {
    const a = loc.get(ix[t]), b = loc.get(ix[t + 1]), c = loc.get(ix[t + 2]), A = P[a], B = P[b], D = P[c];
    const ab = controllo(a, b), ba = controllo(b, a), bc = controllo(b, c), cb = controllo(c, b), ca = controllo(c, a), ac = controllo(a, c);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const k = n - i - j, x = k / n, y = i / n, z = j / n, s = riga(i, j);
      // i punti sui lati e sui vertici sono condivisi fra triangoli vicini con le stesse normali
      let ch = null, r, bordo = null;
      if (k === n) r = vert[a]; else if (i === n) r = vert[b]; else if (j === n) r = vert[c];
      else if (!i || !j || !k) { const [f, h, m] = !j ? [a, b, i] : !k ? [b, c, j] : [a, c, j]; ch = f < h ? (f * da.length + h) * n + m : (h * da.length + f) * n + n - m; r = lati.get(ch);
        if (!(r >= 0)) { // sempre nello stesso verso, così i due triangoli vicini danno lo stesso identico punto
          const [o, w, l] = di[f] < di[h] ? [f, h, m] : [h, f, n - m], u = l / n, e = 1 - u, c1 = controllo(o, w), c2 = controllo(w, o);
          bordo = [0, 1, 2].map(d => P[o][d] * e * e * e + 3 * c1[d] * e * e * u + 3 * c2[d] * e * u * u + P[w][d] * u * u * u);
        } }
      if (r >= 0) { g[s] = r; continue; }
      for (let d = 0; d < 3; d++) {
        const E = (ab[d] + ba[d] + bc[d] + cb[d] + ca[d] + ac[d]) / 6, m = E + (E - (A[d] + B[d] + D[d]) / 3) / 2;
        op[v * 3 + d] = bordo ? bordo[d] : k === n ? A[d] : i === n ? B[d] : j === n ? D[d] : A[d] * x * x * x + B[d] * y * y * y + D[d] * z * z * z + 3 * (ab[d] * x * x * y + ba[d] * x * y * y + bc[d] * y * y * z + cb[d] * y * z * z + ca[d] * z * z * x + ac[d] * z * x * x) + 6 * m * x * y * z;
        on[v * 3 + d] = N[a][d] * x + N[b][d] * y + N[c][d] * z; oc[v * 4 + d] = C[a][d];
      }
      oc[v * 4 + 3] = 255; g[s] = v;
      if (k === n) vert[a] = v; else if (i === n) vert[b] = v; else if (j === n) vert[c] = v; else if (ch != null) lati.set(ch, v);
      v++;
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      oi[q++] = g[riga(i, j)]; oi[q++] = g[riga(i + 1, j)]; oi[q++] = g[riga(i, j + 1)];
      if (j < n - i - 1) { oi[q++] = g[riga(i + 1, j)]; oi[q++] = g[riga(i + 1, j + 1)]; oi[q++] = g[riga(i, j + 1)]; }
    }
  }
  return {pos: op.slice(0, v * 3), nor: on.slice(0, v * 3), col: oc.slice(0, v * 4), ix: oi};
}
