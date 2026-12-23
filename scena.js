// Scena 3D: caricamento dei modelli, materiali, camera, selezione col puntatore.
import * as T from 'three';
import {OrbitControls} from './vendor/OrbitControls.js';
import {affina} from './affina.js';

let decodifica;
async function decoder() {
  if (decodifica) return decodifica;
  try {
    const {MeshoptDecoder} = await import('./vendor/meshopt_decoder.module.js');
    if (!MeshoptDecoder.supported) throw new Error('senza WebAssembly');
    await MeshoptDecoder.ready;
    decodifica = MeshoptDecoder;
  } catch { // WebAssembly non permesso: versione in puro JavaScript, più lenta
    decodifica = (await import('./vendor/meshopt_decoder_js.js')).MeshoptDecoder;
  }
  return decodifica;
}

const TIPI = {5123: Uint16Array, 5125: Uint32Array, 5122: Int16Array};
const quieto = matchMedia('(prefers-reduced-motion: reduce)');

export async function creaScena({tela, colori, alMovimento}) {
  const renderer = new T.WebGLRenderer({canvas: tela, antialias: true, alpha: true, powerPreference: 'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = T.NoToneMapping; renderer.localClippingEnabled = true;
  const scena = new T.Scene(), camera = new T.PerspectiveCamera(28, 1, .05, 30);
  camera.position.set(0, .95, 4.2);
  const controlli = new OrbitControls(camera, tela);
  controlli.target.set(0, .88, 0);
  controlli.enableDamping = !quieto.matches; controlli.dampingFactor = .12;
  controlli.zoomToCursor = true; controlli.minDistance = .015; controlli.maxDistance = 9;
  controlli.rotateSpeed = .8;
  scena.add(new T.HemisphereLight(0xffffff, 0x8a8078, 1.55));
  const luce = new T.DirectionalLight(0xfff6ea, 2.1), contro = new T.DirectionalLight(0xdfeaff, .7);
  camera.add(luce, luce.target, contro, contro.target); scena.add(camera);
  luce.position.set(-.7, .9, .6); luce.target.position.set(0, 0, -1); contro.position.set(1.2, -.2, -1.2); contro.target.position.set(0, 0, -1);

  // Colori dei tessuti, in spazio lineare, uno per materiale del modello
  const tavola = new Uint8Array(colori.length * 3), c = new T.Color();
  colori.forEach((h, i) => { c.set(h); tavola.set([c.r * 255, c.g * 255, c.b * 255], i * 3); });

  // ---- materiali
  const base = o => new T.MeshStandardMaterial({vertexColors: true, roughness: .62, metalness: 0, side: T.DoubleSide, ...o});
  const evid = {p: {value: new T.Vector3()}, r: {value: 0}, asse: {value: new T.Vector3()}, da: {value: 0}, a: {value: 0}, tinta: {value: new T.Color('#12a08f')}};
  const dipinto = m => { // colora un punto (sfera) o una fascia (epifisi, diafisi…) direttamente sull'osso
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, {uP: evid.p, uR: evid.r, uAsse: evid.asse, uDa: evid.da, uA: evid.a, uTinta: evid.tinta});
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMondo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMondo=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMondo;uniform vec3 uP,uAsse,uTinta;uniform float uR,uDa,uA;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float e=0.;if(uR>0.)e=1.-smoothstep(uR*.75,uR,distance(vMondo,uP));
        if(uA>uDa){float q=dot(vMondo,uAsse);float w=(uA-uDa)*.02;e=max(e,smoothstep(uDa-w,uDa+w,q)*(1.-smoothstep(uA-w,uA+w,q)));}
        diffuseColor.rgb=mix(diffuseColor.rgb,uTinta*(.55+.45*diffuseColor.g),e*.78);`);
    };
    return m;
  };
  // Sezione: un piano taglia l'organo; le facce interne, viste dal taglio, diventano la superficie piena della parete
  const piano = new T.Plane(new T.Vector3(0, 0, -1), 0);
  const PIENO = 'mix(vColor.rgb,vec3(1.,.72,.62),.35)*.92', CAVO = 'vColor.rgb*.42'; // i vasi nel modello non hanno spessore: dentro sono vuoti
  const sezionato = (m, dentro) => { m.clippingPlanes = [piano]; m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'if(!gl_FrontFacing)outgoingLight=' + dentro + ';\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => dentro; return m; };
  const M = {
    sezione: sezionato(base({}), PIENO), sezioneVasi: sezionato(base({}), CAVO),
    velo: base({transparent: true, opacity: .15, depthWrite: false, side: T.FrontSide}),
    scelto: base({color: '#6fd3c4', emissive: '#0b8f80', emissiveIntensity: .3}),
    sopra: base({emissive: '#0b8f80', emissiveIntensity: .2}),
    fuoco: dipinto(base({})),
    fantasma: new T.MeshStandardMaterial({color: '#b9c4c0', roughness: .9, transparent: true, opacity: .2, depthWrite: false, side: T.FrontSide}),
    contesto: base({transparent: true, opacity: .5, depthWrite: true}),
  };
  const livelli = [];
  const matLivello = k => livelli[k] ??= base({});

  const radice = new T.Group(); scena.add(radice);
  const pezzi = new Map(); // id mesh → T.Mesh

  async function scarica(url, atteso, avanza, segnale) {
    const r = await fetch(url, {signal: segnale});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!r.body) { const b = await r.arrayBuffer(); avanza(atteso); return new Uint8Array(b); }
    const lettore = r.body.getReader(), parti = []; let n = 0;
    for (;;) { const {done, value} = await lettore.read(); if (done) break; parti.push(value); n += value.length; avanza(Math.min(n, atteso)); }
    const out = new Uint8Array(n); let o = 0; for (const p of parti) { out.set(p, o); o += p.length; }
    avanza(atteso); return out;
  }

  // Un file contiene molte strutture: qui viene diviso in un pezzo per struttura
  async function carica(url, atteso, avanza, crea) {
    const [b, d] = await Promise.all([scarica(url, atteso, avanza), decoder()]);
    const dv = new DataView(b.buffer), lj = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + lj))), bin = 28 + lj;
    const leggi = i => {
      const a = j.accessors[i], e = j.bufferViews[a.bufferView].extensions.EXT_meshopt_compression, u = new Uint8Array(e.count * e.byteStride);
      d.decodeGltfBuffer(u, e.count, e.byteStride, b.subarray(bin + e.byteOffset, bin + e.byteOffset + e.byteLength), e.mode, e.filter);
      return {v: new TIPI[a.componentType](u.buffer), passo: e.byteStride / TIPI[a.componentType].BYTES_PER_ELEMENT, n: a.count};
    };
    const nodo = j.nodes.find(n => n.mesh != null), p = j.meshes[nodo.mesh].primitives[0];
    const pos = leggi(p.attributes.POSITION), nor = leggi(p.attributes.NORMAL), id = leggi(p.attributes._ID), ind = leggi(p.indices).v;
    const col = new Uint8Array(pos.n * 4);
    for (let i = 0; i < pos.n; i++) { const m = id.v[i * id.passo + 1] * 3; col[i * 4] = tavola[m]; col[i * 4 + 1] = tavola[m + 1]; col[i * 4 + 2] = tavola[m + 2]; col[i * 4 + 3] = 255; }
    const att = {
      position: new T.InterleavedBufferAttribute(new T.InterleavedBuffer(pos.v, pos.passo), 3, 0, true),
      normal: new T.InterleavedBufferAttribute(new T.InterleavedBuffer(nor.v, nor.passo), 3, 0, true),
      color: new T.InterleavedBufferAttribute(new T.InterleavedBuffer(col, 4), 3, 0, true),
    };
    const gruppi = new Map(); let da = 0;
    for (let t = 0; t <= ind.length; t += 3) { // tratti contigui di triangoli della stessa struttura
      const k = t < ind.length ? id.v[ind[t] * id.passo] : -1, k0 = id.v[ind[da] * id.passo];
      if (k !== k0) { (gruppi.get(k0) || gruppi.set(k0, []).get(k0)).push([da, t]); da = t; }
    }
    const s = new T.Vector3(...(nodo.scale || [1, 1, 1])), tr = new T.Vector3(...(nodo.translation || [0, 0, 0]));
    for (const [k, tratti] of gruppi) {
      let ix; if (tratti.length === 1) ix = ind.subarray(...tratti[0]);
      else { ix = new ind.constructor(tratti.reduce((a, [x, y]) => a + y - x, 0)); let o = 0; for (const [x, y] of tratti) { ix.set(ind.subarray(x, y), o); o += y - x; } }
      const g = new T.BufferGeometry(); for (const n in att) g.setAttribute(n, att[n]);
      g.setIndex(new T.BufferAttribute(ix, 1));
      const box = new T.Box3(), v = new T.Vector3();
      for (let i = 0; i < ix.length; i++) box.expandByPoint(v.fromBufferAttribute(att.position, ix[i]));
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new T.Sphere());
      let m = pezzi.get(k);
      if (m) { grezzo(m); m.geometry.dispose(); m.geometry = g; }
      else { m = new T.Mesh(g); m.matrixAutoUpdate = false; m.visible = false; m.userData.id = k; pezzi.set(k, m); radice.add(m); crea(m, k); }
      m.position.copy(tr); m.scale.copy(s); m.updateMatrix(); m.updateMatrixWorld(true);
    }
    sporco = true;
  }

  // ---- superfici lisce nel dettaglio: m.userData.base conserva la geometria originale
  const grezzo = m => { const b = m.userData.base; if (b) { m.geometry.dispose(); m.geometry = b; m.userData.base = null; } };
  let turno = 0;
  function sgrossa() { turno++; for (const m of pezzi.values()) grezzo(m); sporco = true; }
  async function leviga(ids, tetto) { // tetto = triangoli al massimo, per non rallentare i dispositivi
    const mio = ++turno, lista = ids.map(i => pezzi.get(i)).filter(Boolean), tieni = new Set(lista);
    for (const m of pezzi.values()) if (!tieni.has(m)) grezzo(m);
    const tot = lista.reduce((a, m) => a + (m.userData.base || m.geometry).index.count / 3, 0), n = Math.min(4, Math.floor(Math.sqrt(tetto / tot)));
    let t0 = performance.now();
    for (const m of lista) {
      if (m.userData.base && m.userData.n === n) continue;
      grezzo(m); if (n < 2) continue;
      const g = m.geometry, {position: p, normal: o, color: c} = g.attributes, leggi = a => i => [a.getX(i), a.getY(i), a.getZ(i)], cc = c.data.array;
      const f = affina({pos: leggi(p), nor: leggi(o), col: i => [cc[i * 4], cc[i * 4 + 1], cc[i * 4 + 2]], ix: g.index.array, n});
      const l = new T.BufferGeometry();
      l.setAttribute('position', new T.BufferAttribute(f.pos, 3)); l.setAttribute('normal', new T.BufferAttribute(f.nor, 3)); l.setAttribute('color', new T.BufferAttribute(f.col, 4, true)); l.setIndex(new T.BufferAttribute(f.ix, 1));
      l.boundingBox = g.boundingBox; l.boundingSphere = g.boundingSphere;
      m.userData.base = g; m.userData.n = n; m.geometry = l; sporco = true;
      if (performance.now() - t0 > 14) { await new Promise(r => setTimeout(r)); if (mio !== turno) return; t0 = performance.now(); }
    }
  }

  // ---- camera
  let sporco = true, volo = null, larg = 0, alt = 0; const bordi = {su: 12, giu: 72};
  const V = {A: [0, 0, 1], P: [0, 0, -1], L: [1, 0, 0], R: [-1, 0, 0], S: [0, 1, .001], I: [0, -1, .001]};
  const scatola = ids => { const b = new T.Box3(); for (const i of ids) { const m = pezzi.get(i); if (m) b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); } return b; };
  function vola(target, pos, ms = 650) {
    ultima = null;
    if (quieto.matches || !ms) { controlli.target.copy(target); camera.position.copy(pos); volo = null; controlli.update(); sporco = true; return; }
    const d0 = camera.position.clone().sub(controlli.target), d1 = pos.clone().sub(target);
    volo = {t0: performance.now(), ms, a: controlli.target.clone(), b: target.clone(), s0: new T.Spherical().setFromVector3(d0), s1: new T.Spherical().setFromVector3(d1)};
    let dt = volo.s1.theta - volo.s0.theta; dt = Math.atan2(Math.sin(dt), Math.cos(dt)); volo.dt = dt; sporco = true;
  }
  let ultima = null; // ultima inquadratura, da rifare se cambia lo spazio e nessuno ha mosso la camera
  function inquadra(box, vista, margine = 1.12, ms) {
    if (box.isEmpty()) return;
    const c = box.getCenter(new T.Vector3()), dir = vista ? new T.Vector3(...(V[vista] || vista)).normalize() : camera.position.clone().sub(controlli.target).normalize();
    // proietta gli angoli della scatola per riempire bene lo spazio disponibile
    const su = Math.abs(dir.y) > .98 ? new T.Vector3(0, 0, -1) : new T.Vector3(0, 1, 0), dx = new T.Vector3().crossVectors(su, dir).normalize(), dy = new T.Vector3().crossVectors(dir, dx);
    const th = Math.tan(camera.fov * Math.PI / 360), tw = th * camera.aspect; const libera = alt ? Math.max(.4, 1 - (bordi.su + bordi.giu) / alt) : 1, thu = th * libera; let dist = .02; const h = box.getSize(new T.Vector3()).multiplyScalar(.5);
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const q = new T.Vector3(x * h.x, y * h.y, z * h.z), prof = q.dot(dir); dist = Math.max(dist, prof + Math.abs(q.dot(dx)) / tw * margine, prof + Math.abs(q.dot(dy)) / thu * margine); }
    if (alt) c.addScaledVector(dy, (bordi.su - bordi.giu) / alt * th * dist); // lascia libero lo spazio dei comandi
    vola(c, c.clone().addScaledVector(dir, dist), ms); ultima = [box, dir.toArray(), margine];
  }
  tela.addEventListener('wheel', () => { ultima = null; volo = null; }, {passive: true});
  const zoom = f => { const d = camera.position.clone().sub(controlli.target); d.setLength(T.MathUtils.clamp(d.length() * f, controlli.minDistance, controlli.maxDistance)); vola(controlli.target.clone(), controlli.target.clone().add(d), 200); };
  const ruota = (h, v) => { const s = new T.Spherical().setFromVector3(camera.position.clone().sub(controlli.target)); s.theta += h; s.phi = T.MathUtils.clamp(s.phi + v, .02, Math.PI - .02); camera.position.setFromSpherical(s).add(controlli.target); controlli.update(); sporco = true; };

  function misura() {
    const w = tela.clientWidth, h = tela.clientHeight; if (!w || !h || (w === larg && h === alt)) return false;
    larg = w; alt = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); return sporco = true;
  }
  new ResizeObserver(() => { if (misura() && ultima) inquadra(...ultima, 0); }).observe(tela);
  controlli.addEventListener('change', () => sporco = true);
  controlli.addEventListener('start', () => { volo = null; ultima = null; });
  function giro(t) {
    requestAnimationFrame(giro);
    if (volo) {
      const k = Math.min(1, (t - volo.t0) / volo.ms), e = k < 0 ? 0 : 1 - (1 - k) ** 3;
      controlli.target.lerpVectors(volo.a, volo.b, e);
      const s = new T.Spherical(volo.s0.radius * (volo.s1.radius / volo.s0.radius) ** e, volo.s0.phi + (volo.s1.phi - volo.s0.phi) * e, volo.s0.theta + volo.dt * e);
      camera.position.setFromSpherical(s).add(controlli.target); sporco = true; if (k >= 1) volo = null;
    }
    controlli.update();
    if (!sporco) return; sporco = false; misura();
    const d = camera.position.distanceTo(controlli.target); camera.near = Math.max(.002, d * .04); camera.far = d + 6; camera.updateProjectionMatrix();
    renderer.render(scena, camera); alMovimento();
  }
  misura(); requestAnimationFrame(giro);

  // ---- puntatore
  const raggio = new T.Raycaster(), pt = new T.Vector2();
  function sotto(x, y, filtro) {
    const r = tela.getBoundingClientRect(); pt.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); raggio.setFromCamera(pt, camera);
    const cand = []; for (const m of pezzi.values()) if (m.visible && filtro(m)) cand.push(m);
    // il puntatore cerca sulla geometria originale, molto più leggera
    const fini = cand.filter(m => m.userData.base).map(m => [m, m.geometry]); for (const [m] of fini) m.geometry = m.userData.base;
    const h = raggio.intersectObjects(cand, false).find(h => !h.object.material.clippingPlanes || piano.distanceToPoint(h.point) >= 0); for (const [m, g] of fini) m.geometry = g; return h ? {id: h.object.userData.id, punto: h.point} : null;
  }
  const v = new T.Vector3();
  // Punto in cui appoggiare il numero di una parte: sulla superficie rivolta verso dir, vicino al centro
  function ancora(ids, dir, tagliato, filo) { // filo: solo i punti a ridosso del taglio
    const pt = [], w = new T.Vector3();
    for (const i of ids) { const m = pezzi.get(i); if (!m) continue; const g = m.userData.base || m.geometry, ix = g.index.array, p = g.attributes.position, passo = Math.max(1, Math.floor(ix.length / 1500));
      for (let k = 0; k < ix.length; k += passo) { w.fromBufferAttribute(p, ix[k]).applyMatrix4(m.matrixWorld); const s = tagliato ? piano.distanceToPoint(w) : 0; if (s >= 0 && (!filo || s < filo)) pt.push(w.x, w.y, w.z); } }
    if (!pt.length) return null;
    const c = [0, 0, 0]; pt.forEach((x, k) => c[k % 3] += x * 3 / pt.length); const l = Math.hypot(...dir); let b = -1e9, r = null;
    for (let k = 0; k < pt.length; k += 3) { const q = [pt[k] - c[0], pt[k + 1] - c[1], pt[k + 2] - c[2]], a = (q[0] * dir[0] + q[1] * dir[1] + q[2] * dir[2]) / l, s = a - 1.8 * Math.sqrt(Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - a * a)); if (s > b) { b = s; r = [pt[k], pt[k + 1], pt[k + 2]]; } }
    return r;
  }
  function taglia(ids, n, frazione) { // frazione 0–1 dello spessore lungo n; toglie la parte dal lato di n
    const N = new T.Vector3(...n).normalize(), b = scatola(ids), w = new T.Vector3(); let a = 1e9, z = -1e9;
    for (let k = 0; k < 8; k++) { w.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z); const d = w.dot(N); a = Math.min(a, d); z = Math.max(z, d); }
    piano.normal.copy(N).negate(); piano.constant = a + (z - a) * frazione; sporco = true;
  }
  const proietta = p => { v.set(...p).project(camera); return [(v.x + 1) / 2 * larg, (1 - v.y) / 2 * alt, v.z < 1]; };
  const verso = d => { v.copy(camera.position).sub(controlli.target).normalize(); return v.x * d[0] + v.y * d[1] + v.z * d[2]; };

  return {
    pezzi, M, matLivello, carica, leviga, sgrossa, inquadra, scatola, zoom, ruota, sotto, proietta, verso, ancora, taglia,
    ridisegna: () => sporco = true,
    guarda(p, dir, dist) { const t = new T.Vector3(...p), c = controlli.target; const mira = dist ? t : c.clone(); vola(mira, mira.clone().addScaledVector(new T.Vector3(...dir).normalize(), dist || camera.position.distanceTo(c))); },
    segna(p, r) { evid.p.value.set(...p); evid.r.value = r; evid.da.value = evid.a.value = 0; sporco = true; },
    fascia(asse, a, b) { evid.r.value = 0; evid.asse.value.set(asse === 'x' ? 1 : 0, asse === 'y' ? 1 : 0, asse === 'z' ? 1 : 0); evid.da.value = a; evid.a.value = b; sporco = true; },
    pulisci() { evid.r.value = evid.da.value = evid.a.value = 0; sporco = true; },
    rifai: () => { if (ultima) inquadra(...ultima); },
    bordi, info: renderer.info,
  };
}
