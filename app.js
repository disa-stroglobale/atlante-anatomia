import {creaScena} from './scena.js';

const $ = s => document.querySelector(s);
const el = (tag, attr = {}, ...figli) => {
  const n = document.createElement(tag);
  for (const k in attr) { const v = attr[k]; if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v); }
  n.append(...figli.flat().filter(f => f != null && f !== false)); return n;
};
const json = async f => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(f + ' HTTP ' + r.status); return r.json(); };
const caric = $('#caricamento'), app = $('#app');
const errore = t => { caric.hidden = false; caric.replaceChildren(el('p', {}, t), el('button', {class: 'primario', style: 'pointer-events:auto', onclick: () => location.reload()}, 'Riprova')); };

let D, MU, RE, OS, OR;
try { [D, MU, RE, OS, OR] = await Promise.all(['strutture.json', 'muscoli.json', 'relazioni.json', 'ossa.json', 'organi.json'].map(json)); }
catch (e) { console.error(e); errore('Non riesco a caricare i dati dell’atlante.'); throw e; }

// ---- struttura dei dati: [id, padre, mesh, livello, nascosta, nome, latino]
const S = D.s, figli = S.map(() => []), daMesh = new Map(), daSlug = new Map(), daId = new Map();
const slug = i => S[i][0].replace(/[._]/g, '-');
S.forEach((s, i) => { if (s[1] >= 0) figli[s[1]].push(i); if (s[2] >= 0) daMesh.set(s[2], i); daSlug.set(slug(i), i); daId.set(s[0], i); });
const nome = i => S[i][5], sistema = i => S[i][0].split('.')[0];
const lato = i => /_l$/.test(S[i][0]) ? 'l' : /_r$/.test(S[i][0]) ? 'r' : '';
const nomeLato = i => nome(i) + (lato(i) ? (lato(i) === 'l' ? ' (sx)' : ' (dx)') : '');
const LIV = D.livelli, OSSA = LIV.indexOf('ossa'), MUSC = LIV.indexOf('muscoli'), INS = LIV.indexOf('inserz');
const INFO = {
  ossa: ['Ossa', '#e2d8be'], muscoli: ['Muscoli', '#b54a40'], fasce: ['Fasce, borse e guaine', '#cdbfa8'], artic: ['Articolazioni e legamenti', '#bcd4e0'],
  arterie: ['Cuore e arterie', '#c8322f'], vene: ['Vene', '#3f5fae'], organi: ['Organi interni', '#c9796a'], nervi: ['Encefalo, nervi e sensi', '#e7c852'],
  linfa: ['Sistema linfatico', '#8db356'], cute: ['Superficie del corpo', '#dba98c'], inserz: ['Inserzioni dei muscoli', '#8a62a8'],
};
const attivo = LIV.map(l => l === 'ossa' || l === 'muscoli'), opaco = LIV.map(l => l === 'cute' ? .35 : 1);
let mezzo = true; const nascosti = new Set();

// Mesh di una struttura e di tutto ciò che contiene
const meshDi = i => { const o = []; const giu = (k, primo) => { if (S[k][4] && !primo) return; if (S[k][2] >= 0) o.push(S[k][2]); figli[k].forEach(f => giu(f)); }; giu(i, true); if (!o.length) figli[i].forEach(f => { if (S[f][2] >= 0) o.push(S[f][2]); }); return o; };
const attacchiDi = new Map(), attacchiSu = new Map(), legamentiSu = new Map();
const metti = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
for (const k in RE.rel) { const r = RE.rel[k], i = +k; if (r.o != null) { r.m.forEach(m => metti(attacchiDi, m, i)); r.b.forEach(b => metti(attacchiSu, b, i)); } else r.b.forEach(b => metti(legamentiSu, b, i)); }
const discendenti = i => { const o = [i]; for (let k = 0; k < o.length; k++) o.push(...figli[o[k]]); return o; };
const ossaDi = i => { const o = new Set(); for (const d of discendenti(i)) { (RE.extra[d] || []).forEach(b => o.add(b)); (attacchiDi.get(d) || []).forEach(a => RE.rel[a].b.forEach(b => o.add(b))); if (sistema(d) === 'joints') RE.rel[d]?.b.forEach(b => o.add(b)); } return [...o]; };

// ---- scena
let G;
try { G = await creaScena({tela: $('#tela'), colori: D.materiali, alMovimento: posaSegni}); }
catch (e) { console.error(e); errore('Questo browser non riesce a mostrare la grafica 3D. Prova ad aggiornarlo o ad attivare l’accelerazione grafica.'); throw e; }

// Alta risoluzione anche nel corpo intero: di partenza sui computer, a scelta sui telefoni
const tocco = matchMedia('(pointer: coarse)').matches;
let alta = !tocco && !navigator.connection?.saveData;
try { const a = localStorage.getItem('atlante-alta'); if (a) alta = a === 'si'; } catch { /* nessuna preferenza */ }
// Dove qualcosa è appoggiato sulla superficie (inserzioni, vasi del cuore) il supporto resta com’è, altrimenti lo coprirebbe
function liscia(d) { if (dett === d) return G.leviga(d.org?.def.corredo ? [...d.corredo, ...d.org.dentro] : d.corredo ? [...d.corredo] : d.solidi ? [...d.dentro] : d.attacchi.size ? [] : [...d.dentro], tocco ? 200000 : 600000); }

const st = D.chunk.map(() => ({})); const coda = {tot: 0, fatto: 0, attivi: 0};
const chunkDi = m => D.chunk.findIndex(c => m >= c.a && m < c.a + c.n);
function progresso(testo) {
  const mb = n => (n / 1e6).toLocaleString('it-IT', {maximumFractionDigits: 1, minimumFractionDigits: 1});
  if (!coda.attivi) { caric.hidden = true; $('#stato').textContent = ''; coda.tot = coda.fatto = 0; stato(); return; }
  const t = `Scarico il modello: ${mb(coda.fatto)} di ${mb(coda.tot)} MB`;
  if (!G.pezzi.size) { caric.hidden = false; caric.querySelector('p').textContent = t; caric.querySelector('progress').value = coda.fatto / coda.tot; }
  else { caric.hidden = true; $('#stato').textContent = t; }
}
async function chunk(n, q) { // q: 'lo' per il corpo intero, 'hi' per il dettaglio
  const c = D.chunk[n], s = st[n]; if (c.lo[0] === c.hi[0]) q = 'lo';
  if (s.hi && q === 'lo') return s.hi; if (s[q]) return s[q];
  return s[q] = (async () => {
    const [f, peso] = c[q]; let prima = 0; coda.tot += peso; coda.attivi++;
    try { if (q === 'hi' && s.lo) await s.lo; await G.carica('models/' + f, peso, x => { coda.fatto += x - prima; prima = x; progresso(); }, () => {}); }
    catch (e) { s[q] = null; console.error(f, e); throw e; }
    finally { coda.attivi--; progresso(); }
  })();
}
const perMesh = (ids, q) => Promise.all([...new Set(ids.map(chunkDi))].map(n => chunk(n, q)));
const guasto = () => { $('#stato').replaceChildren('Una parte del modello non si è scaricata.', el('button', {onclick: () => { $('#stato').textContent = ''; livelliAttivi(); if (dett) entra(dett.i); }}, 'Riprova')); };
async function livelliAttivi() {
  try { for (let l = 0; l < LIV.length; l++) if (attivo[l]) { await Promise.all(D.chunk.map((c, n) => c.l.includes(l) ? chunk(n, 'lo') : 0)); dipingi(); } }
  catch { return guasto(); }
  // poi, se richiesto, la versione piena degli stessi livelli
  if (!alta || dett) return;
  try { for (let l = 0; l < LIV.length; l++) if (attivo[l]) { await Promise.all(D.chunk.map((c, n) => c.l.includes(l) ? chunk(n, 'hi') : 0)); if (!alta || dett) return; dipingi(); } }
  catch { guasto(); }
}

// ---- stato della vista
let sel = -1, sopra = -1, dett = null; // dett: {i, dentro, vicini, attacchi, punto}
let selMesh = new Set();
function dipingi() {
  const {M} = G;
  for (const [id, m] of G.pezzi) {
    const i = daMesh.get(id), l = S[i][3]; let vis, mat;
    if (dett) {
      const o = dett.org, sua = o && dett.punto != null && o.parti[dett.punto].m.has(id) && diLato(i, dett.lati);
      const dentro = dett.dentro.has(id), vicino = dett.vicini.has(id), att = dett.attacchi.has(id);
      vis = (dentro || vicino || att) && !nascosti.has(id);
      mat = dentro ? (dett.trasp ? M.contesto : dett.punto != null ? M.fuoco : G.matLivello(l + 20)) : att ? G.matLivello(l + 20) : dett.solidi ? G.matLivello(l + 20) : M.fantasma;
      if (o && (dentro || att || sua)) { // vista d'insieme di un organo
        vis = (dentro || att || sua) && !nascosti.has(id);
        mat = sua ? G.matLivello(l + 20) : dett.punto != null ? M.velo : o.interni.has(id) && !(o.def.taglia && o.vista === 'sez') || o.vista === 'intero' ? G.matLivello(l + 20) : o.vista === 'sez' ? (att ? M.sezioneVasi : M.sezione) : M.velo;
      }
      if (dentro && !dett.trasp && sel !== dett.i && selMesh.has(id)) mat = M.scelto;
      m.renderOrder = mat === M.fantasma || mat === M.velo ? 5 : mat === M.contesto ? 4 : 0;
    } else {
      const scelto = selMesh.has(id);
      vis = scelto || (attivo[l] && !S[i][4] && !nascosti.has(id) && !(mezzo && (LIV[l] === 'muscoli' || LIV[l] === 'fasce' || LIV[l] === 'cute') && lato(i) === 'r'));
      mat = scelto ? M.scelto : G.matLivello(l); m.renderOrder = opaco[l] < 1 && !scelto ? 6 : 0;
    }
    if (id === sopra && mat !== M.scelto && mat !== M.fantasma && mat !== M.fuoco && !mat.clippingPlanes && mat !== M.velo && mat !== M.contesto && !(mat.transparent)) mat = M.sopra;
    m.visible = vis; m.material = mat;
  }
  G.ridisegna();
}
function opacita(l) { const m = G.matLivello(l); const t = opaco[l] < 1; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = opaco[l]; m.depthWrite = opaco[l] > .9; G.ridisegna(); }
LIV.forEach((_, l) => opacita(l));
function stato() {
  if (coda.attivi) return; const s = $('#stato');
  if (nascosti.size) s.replaceChildren(nascosti.size === 1 ? '1 parte nascosta' : nascosti.size + ' parti nascoste', el('button', {onclick: () => { nascosti.clear(); stato(); dipingi(); }}, 'Mostra di nuovo'));
  else s.textContent = '';
}

// ---- selezione e dettaglio
const vistaDir = (v, sx) => { const d = {A: [0, 0, 1], P: [0, 0, -1], M: [1, 0, 0], L: [-1, 0, 0], S: [0, 1, .15], I: [0, -1, .15]}[v]; return sx ? [-d[0], d[1], d[2]] : d; };
async function seleziona(i, {zoom = false, muovi = true} = {}) {
  sel = i; selMesh = new Set(i < 0 ? [] : S[i][2] >= 0 ? [S[i][2]] : meshDi(i));
  if (!dett && location.hash) history.replaceState(null, '', location.pathname + location.search);
  scheda(); segnaIndice(); dipingi();
  if (i < 0) return;
  if (muovi) pannello('scheda');
  if (zoom && !dett) {
    try { await perMesh([...selMesh], 'lo'); } catch { return guasto(); }
    if (sel !== i || dett) return; const l = S[i][3]; if (!attivo[l] && S[i][2] < 0) { attivo[l] = true; livelliAttivi(); disegnaLivelli(); }
    dipingi(); const b = G.scatola([...selMesh]); const c = b.getCenter(b.min.clone()); b.expandByScalar(Math.max(.03, b.min.distanceTo(b.max) * .25));
    G.inquadra(b, l === MUSC && c.z < 0 ? 'P' : [Math.sign(c.x) * Math.min(.5, Math.abs(c.x) * 3), .05, sistema(i) === 'muscular' && c.z < -.01 ? -1 : 1]);
  }
}
// Ossa e inserzioni da mostrare intorno alla struttura, secondo il lato scelto
const diLato = (i, l) => l === 'e' || !lato(i) || lato(i) === l;
function contorno(d) {
  d.dentro = new Set([...d.tutto].filter(m => diLato(daMesh.get(m), d.lati)));
  if (d.solidi) { d.vicini = new Set(ossaDi(d.i).filter(b => diLato(b, d.lati)).map(b => S[b][2])); if (sistema(d.i) === 'muscular') d.attacchi = new Set(discendenti(d.i).flatMap(x => attacchiDi.get(x) || []).filter(a => diLato(a, d.lati)).map(a => S[a][2])); }
  if (d.corredo) d.attacchi = d.org ? new Set([...d.corredo].filter(m => diLato(daMesh.get(m), d.lati))) : d.corredo;
  if (sel === d.i) selMesh = d.dentro;
}
// Destra e sinistra lontane tra loro (mani, ginocchia…): conviene guardarne una sola
function separati(d) {
  const x = {l: [], r: []}; for (const m of d.tutto) { const l = lato(daMesh.get(m)); if (!l) return false; x[l].push(m); }
  return x.l.length && x.r.length && G.scatola(x.l).min.x - G.scatola(x.r).max.x > .02;
}
async function cambiaLato(l) { const d = dett; d.lati = l; contorno(d); dipingi(); scheda(); try { await perMesh([...d.vicini, ...d.attacchi], 'lo'); } catch { return guasto(); } if (dett === d) { dipingi(); G.inquadra(G.scatola([...d.dentro]), null, 1.25); if (d.org) organo(); liscia(d); } }
// Il cuore si vede con le coronarie e, di norma, con i grandi vasi che vi entrano e ne escono
const GRANDI = ['ascending_aorta', 'aortic_arch', 'brachiocephalic_trunk', 'thoracic_aorta', 'pulmonary_trunk', 'bifurcation_of_pulmonary_trunk', 'left_pulmonary_artery', 'right_pulmonary_artery', 'left_superior_pulmonary_vein', 'left_inferior_pulmonary_vein', 'right_superior_pulmonary_vein', 'right_inferior_pulmonary_vein', 'superior_vena_cava', 'inferior_vena_cava_thoracic_part'];
const vasiCuore = grandi => new Set([...['arteries_of_heart', 'cardiac_veins'].flatMap(k => meshDi(daId.get('cardiovascular.' + k))), ...(grandi ? GRANDI.map(k => S[daId.get('cardiovascular.' + k)][2]) : [])]);
// ---- organi con vista d'insieme: parti numerate, trasparenza e sezione
const organi = new Map(Object.entries(OR).map(([k, def]) => [daId.get(k), def]));
const prendi = l => new Set(l.flatMap(k => { const i = daId.get(k.replace(/^[=-]/, '')); return k[0] === '=' ? [S[i][2]] : k[0] === '-' ? meshDi(i).filter(m => m !== S[i][2]) : meshDi(i); }));
const partiOrgano = def => def.pronte ??= def.parti.map(p => ({...p, m: prendi(p.m)}));
const organoDi = i => { // organo di cui una struttura fa parte
  for (let k = i; k >= 0; k = S[k][1]) if (organi.has(k)) return k;
  if (S[i][2] >= 0) for (const [k, def] of organi) if (def.corredo && partiOrgano(def).some(p => p.m.has(S[i][2]))) return k;
  return -1; };
const VISTE = {intero: 'Intero', velo: 'Trasparente', sez: 'Sezione'};
function preparaOrgano(i) {
  const def = organi.get(i), parti = partiOrgano(def);
  return {def, parti, vista: def.viste[0], s: def.s / 100, interni: new Set(parti.filter(p => !p.o).flatMap(p => [...p.m])), dentro: new Set(parti.filter(p => !p.o).flatMap(p => [...p.m]).filter(m => !dett.corredo?.has(m)))};
}
function organo() { if (!dett?.org) return; const o = dett.org; if (o.vista === 'sez') G.taglia([...dett.dentro], o.def.taglio, o.s); dipingi(); disegnaSegni(); }
const versoOrgano = o => { if (o.vista !== 'sez') return o.def.vista || [-.15, .1, 1]; const [x, y, z] = o.def.taglio; return [x + .12 * z, y + .08, z]; };
function vistaOrgano(v) { const o = dett.org; o.vista = v; if (dett.punto != null) { dett.punto = null; fisso = null; $('#nome').hidden = true; } organo(); scheda(); G.inquadra(inquadrato(), versoOrgano(o), 1.2); $(`#destra [data-vo=${v}]`)?.focus({preventScroll: true}); }
function mostraParte(k, gira) {
  const o = dett.org, p = o.parti[k]; fisso = null; $('#nome').hidden = true;
  if (dett.punto === k) dett.punto = null;
  else {
    dett.punto = k; const mie = [...p.m].filter(m => diLato(daMesh.get(m), dett.lati)), q = G.ancora(mie, p.v); if (q) fisso = {t: p.n, p: q};
    if (gira) { const b = G.scatola(mie), t = G.scatola([...dett.dentro]); b.expandByScalar(t.min.distanceTo(t.max) * .1); G.inquadra(b, p.v, 1.15); }
  }
  dipingi(); disegnaSegni();
  document.querySelectorAll('#destra .punti button').forEach(b => { const on = b.dataset.k === String(dett.punto); b.setAttribute('aria-pressed', on); if (on && !gira) b.scrollIntoView({block: 'nearest'}); });
}
async function entra(i, punto = null, rotta = true) {
  if (!meshDi(i).length) return;
  const dentro = new Set(meshDi(i)), sis = sistema(i), osso = sis === 'skeletal';
  const cambio = !dett || dett.i !== i;
  if (cambio) { fisso = null; G.pulisci(); }
  if (cambio) dett = {i, tutto: dentro, lati: 'e', dentro, vicini: new Set(), attacchi: new Set(), punto: null, trasp: false, solidi: !osso && (sis === 'muscular' || sis === 'joints'), opz: {}};
  sel = i; selMesh = dentro; sopra = -1; $('#nome').hidden = true; nascosti.clear();
  if (rotta && location.hash !== '#' + slug(i)) location.hash = slug(i);
  $('#indietro').hidden = false; $('#indietro').textContent = '‹ Torna al corpo';
  scheda(); pannello('scheda'); segnaIndice();
  const conta = dett; G.bordi.su = 64;
  if (cambio) {
    if (S[i][0] === 'cardiovascular.heart') { dett.opz.vasi = true; dett.corredo = vasiCuore(true); }
    if (organi.has(i)) { const c = organi.get(i).corredo; if (c) dett.corredo = prendi(c); dett.org = preparaOrgano(i); scheda(); }
    contorno(dett);
  }
  dipingi(); disegnaSegni();
  try {
    await perMesh([...dentro], 'lo'); if (dett !== conta) return;
    if (cambio) {
      if (separati(dett)) { dett.coppia = true; dett.lati = 'r'; contorno(dett); scheda(); }
      if (dett.corredo) { await perMesh([...dett.corredo], 'lo'); if (dett !== conta) return; }
      const dentro = new Set([...dett.dentro, ...(!dett.org || (dett.org.def.tutto && dett.org.vista !== 'sez') ? dett.attacchi : [])]);
      if (dett.org) organo();
      let v = 'A'; const m = OS.ossa[i], b = G.scatola([...dentro]);
      if (m?.l.length) { const n = {}; m.l.forEach(x => n[x[2]] = (n[x[2]] || 0) + 1); v = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0]; }
      if (dett.solidi) { await perMesh([...dett.vicini], 'lo'); if (dett !== conta) return; const c = b.getCenter(b.min.clone()), k = G.scatola([...dett.vicini]); if (sis === 'muscular' && !k.isEmpty() && c.z < k.getCenter(k.min.clone()).z - .002) v = 'P'; }
      if (dett.org) { dipingi(); G.inquadra(b, versoOrgano(dett.org), 1.2); }
      else { dipingi(); const d = vistaDir(v, lato(i) === 'l'); d[1] += .12; if (v === 'A' || v === 'P') d[0] += (lato(i) === 'l' ? 1 : lato(i) === 'r' || dett.lati === 'r' ? -1 : 0) * .3; G.inquadra(b, d, osso ? 1.18 : 1.25); }
    }
    disegnaSegni(); if (punto != null) mostraPunto(punto);
    await Promise.all([perMesh([...dett.tutto], 'hi'), dett.attacchi.size && perMesh([...dett.attacchi], dett.corredo ? 'hi' : 'lo')]);
    if (dett === conta) { dett.org ? organo() : dipingi(); await liscia(conta); }
  } catch (e) { console.error(e); guasto(); }
}
function esci(rotta = true) {
  if (!dett) return; const i = dett.i; dett = null; fisso = null; $('#nome').hidden = true; G.bordi.su = 12; G.pulisci(); G.sgrossa(); $('#segni').replaceChildren(); $('#indietro').hidden = true; nascosti.clear(); stato();
  if (rotta) history.pushState(null, '', location.pathname + location.search);
  seleziona(i, {muovi: false}); livelliAttivi(); G.inquadra(corpoIntero(), 'A', 1.06);
}
const corpoIntero = () => { const b = G.scatola(D.s.filter(s => s[3] === OSSA && s[2] >= 0).map(s => s[2])); return b; };

// Opzioni del dettaglio
async function opzione(k, v) {
  dett.opz[k] = v; const d = dett, i = d.i;
  if (k === 'vicine') { const o = (RE.art[i] || []).map(b => S[b][2]); d.vicini = new Set(v ? o : []); }
  if (k === 'attacchi') d.attacchi = new Set(v ? (attacchiSu.get(i) || []).map(a => S[a][2]) : []);
  if (k === 'trasp') d.trasp = v;
  if (k === 'vasi') d.attacchi = d.corredo = vasiCuore(v);
  if (k === 'scheletro') d.vicini = new Set(v ? S.filter(s => s[3] === OSSA && s[2] >= 0 && !s[4]).map(s => s[2]) : []);
  dipingi(); try { await perMesh([...d.vicini, ...d.attacchi], 'lo'); if (dett === d) { d.org ? organo() : dipingi(); if (k === 'attacchi' || k === 'vasi') liscia(d); } } catch { guasto(); }
}

// ---- parti numerate dell'osso
let segni = [];
const partiDi = i => { const m = OS.ossa[i]; if (!m) return null; const t = OS.modelli[m.t]; return {d: t.d, zone: t.z, punti: m.l.map(([n, p, v, r]) => ({n, p, dir: vistaDir(v, lato(i) === 'l'), r: r / 1000, t: t.l[n]}))}; };
function disegnaSegni() {
  segni = []; const box = $('#segni'); box.replaceChildren(); if (!dett) return;
  if (dett.org) {
    const o = dett.org, sez = o.vista === 'sez' && dett.punto == null;
    o.parti.forEach((p, k) => {
      const mie = [...p.m].filter(m => diLato(daMesh.get(m), dett.lati) && (dett.punto === k || dett.dentro.has(m) || dett.attacchi.has(m)) && G.pezzi.has(m)); if (!mie.length || (dett.punto != null && dett.punto !== k)) return;
      const taglia = sez && (p.o || o.def.taglia), dietro = o.vista === 'intero' && dett.punto == null; if (dietro && !p.o) return;
      const q = {n: p.n, p: G.ancora(mie, taglia ? p.vs || o.def.taglio : p.v, taglia, taglia && p.f && .002), dir: dietro ? p.v : null}; if (!q.p) return;
      const b = el('button', {class: 'segno', 'aria-label': `${k + 1}. ${p.n}`, 'aria-pressed': String(dett.punto === k), onclick: () => mostraPunto(k, false), onpointerenter: () => etichetta(q.n, q.p), onpointerleave: () => $('#nome').hidden = true}, String(k + 1)); box.append(b); segni.push({b, q});
    });
    return posaSegni();
  }
  const p = partiDi(dett.i); if (!p || !G.pezzi.has(S[dett.i][2])) return;
  p.punti.forEach((q, k) => { const b = el('button', {class: 'segno', 'aria-label': `${k + 1}. ${q.n}`, 'aria-pressed': String(dett.punto === k), onclick: () => mostraPunto(k, false),
    onpointerenter: () => etichetta(q.n, q.p), onpointerleave: () => $('#nome').hidden = true}, String(k + 1)); box.append(b); segni.push({b, q}); });
  posaSegni();
}
function posaSegni() {
  const pos = segni.map(({q}) => G.proietta(q.p));
  if (dett?.org) for (let giro = 0; giro < 8; giro++) for (let i = 0; i < pos.length; i++) for (let j = 0; j < i; j++) { // allontana i numeri che si coprono
    const a = pos[i], b = pos[j], dx = a[0] - b[0] || .5, dy = a[1] - b[1] || .5, d = Math.hypot(dx, dy); if (d < 27) { const s = (27 - d) / 2 / d; a[0] += dx * s; a[1] += dy * s; b[0] -= dx * s; b[1] -= dy * s; } }
  for (const [n, {b, q}] of segni.entries()) { const [x, y, v] = pos[n]; b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; b.hidden = !v; const die = q.dir && G.verso(q.dir) < .05; b.classList.toggle('dietro', die && b.getAttribute('aria-pressed') !== 'true'); }
  if (fisso) { const [x, y] = G.proietta(fisso.p); scriviNome(fisso.t, x, y); }
}
let fisso = null;
function scriviNome(t, x, y) { const n = $('#nome'); n.textContent = t; n.hidden = false; const w = n.offsetWidth, W = $('#scena').clientWidth; n.style.transform = `translate(${Math.max(6, Math.min(W - w - 6, x - w / 2))}px,${Math.max(6, y - 52)}px)`; }
const etichetta = (t, p) => { const [x, y] = G.proietta(p); scriviNome(t, x, y); };
function mostraPunto(k, gira = true) {
  if (dett.org) return mostraParte(k, gira);
  const p = partiDi(dett.i); if (!p) return; const gia = dett.punto === k; fisso = null; $('#nome').hidden = true;
  if (gia) { dett.punto = null; G.pulisci(); }
  else {
    dett.punto = k;
    if (typeof k === 'string') { // zona: fascia dell'osso
      const [asse, a, b] = p.zone[+k.slice(1)], box = G.scatola([S[dett.i][2]]), m0 = box.min[asse], h = box.max[asse] - m0;
      G.fascia(asse, a <= 0 ? m0 - .01 : m0 + a * h, b >= 1 ? m0 + h + .01 : m0 + b * h); if (gira) { const b2 = G.scatola([S[dett.i][2]]); b2.expandByScalar(.005); G.inquadra(b2, null, 1.18); }
    } else { const q = p.punti[k]; G.segna(q.p, Math.max(q.r, .0025) * 1.25); fisso = {t: q.n, p: q.p};
      if (gira) { const b = G.scatola([S[dett.i][2]]), g = b.min.distanceTo(b.max); G.guarda(q.p, q.dir, Math.max(g * .95, .04)); } }
  }
  document.querySelectorAll('#destra .punti button').forEach(b => { const on = b.dataset.k === String(dett.punto); b.setAttribute('aria-pressed', on); if (on && !gira) b.scrollIntoView({block: 'nearest'}); });
  segni.forEach(({b}, j) => b.setAttribute('aria-pressed', String(dett.punto === j)));
  dipingi();
}

// ---- scheda a destra
const conLato = l => [...l].sort((a, b) => nome(a).localeCompare(nome(b), 'it', {numeric: true}));
const elenco = (l, extra) => el('ul', {class: 'link'}, l.map(i => el('li', {}, el('button', {class: extra?.(i), onclick: () => dett ? entra(i) : seleziona(i, {zoom: true})}, nomeLato(i)))));
const sezione = (t, ...c) => el('section', {class: 'sezione'}, el('h3', {}, t), ...c);
function scheda() {
  const d = $('#destra'), i = sel; d.hidden = i < 0; $('#mobile [data-pan=scheda]').disabled = i < 0;
  if (i < 0) { d.replaceChildren(); if (app.dataset.pannello === 'scheda') pannello('modello'); return; }
  const sis = sistema(i), avi = []; for (let k = S[i][1]; k >= 0; k = S[k][1]) avi.unshift(k);
  const qui = dett?.i === i, p = partiDi(i), mu = MU.schede[MU.di[i]], sch = [];
  sch.push(el('button', {class: 'chiudi', 'aria-label': 'Chiudi la scheda', onclick: () => dett ? esci() : seleziona(-1)}, '×'));
  sch.push(el('nav', {class: 'percorso', 'aria-label': 'Percorso'}, avi.slice(-3).flatMap((k, n) => [n ? ' › ' : '', el('button', {onclick: () => dett ? entra(k) : seleziona(k, {zoom: true})}, nome(k))])));
  sch.push(el('h2', {tabindex: -1}, nome(i)));
  if (S[i][6]) sch.push(el('p', {class: 'latino', lang: 'la'}, S[i][6]));
  if (lato(i)) { const altro = daId.get(S[i][0].replace(/_[lr]$/, lato(i) === 'l' ? '_r' : '_l')); sch.push(el('p', {class: 'lato'}, lato(i) === 'l' ? 'Lato sinistro' : 'Lato destro', altro != null && el('button', {onclick: () => qui ? entra(altro) : seleziona(altro, {zoom: true})}, lato(i) === 'l' ? 'Vai al destro' : 'Vai al sinistro'))); }
  const testo = p?.d || MU.descr[i] || organi.get(i)?.d; if (testo) sch.push(el('p', {class: 'testo-lungo'}, testo));
  const org = organi.get(i), suo = organoDi(i), az = [];
  if (suo >= 0 && suo !== i && dett?.i !== suo) az.push(el('button', {class: 'primario', onclick: () => entra(suo)}, 'Vista d’insieme: ' + nome(suo)));
  if (!qui && meshDi(i).length) az.push(el('button', {class: 'primario', onclick: () => entra(i)}, 'Entra nel dettaglio'));
  if (!dett || (!qui && dett.dentro.has(S[i][2]))) az.push(el('button', {onclick: () => { selMesh.forEach(m => nascosti.add(m)); stato(); dett ? (sel = dett.i, scheda(), dipingi()) : seleziona(-1); }}, 'Nascondi'));
  if (dett && !qui) az.push(el('button', {onclick: () => { sel = dett.i; selMesh = dett.dentro; scheda(); dipingi(); }}, '‹ ' + nome(dett.i)));
  if (az.length) sch.push(el('div', {class: 'azioni'}, az));
  if (qui) {
    const op = [], int = (k, t) => op.push(el('label', {class: 'opzione'}, el('input', {type: 'checkbox', role: 'switch', checked: !!dett.opz[k], onchange: e => opzione(k, e.target.checked)}), t));
    if (sis === 'skeletal') { if (attacchiSu.has(i)) int('attacchi', 'Mostra dove si attaccano i muscoli'); if (RE.art[i]) int('vicine', 'Mostra le ossa vicine'); }
    else if (dett.solidi) int('trasp', sis === 'muscular' ? 'Rendi trasparente il muscolo' : 'Rendi trasparenti i legamenti'); else if (sis !== 'regions') { if (S[i][0] === 'cardiovascular.heart') int('vasi', 'Mostra i grandi vasi (aorta, polmonari, vene cave)'); int('scheletro', 'Mostra lo scheletro intorno'); }
    if (dett.coppia) sch.push(el('div', {class: 'lati', role: 'group', 'aria-label': 'Lato'}, [['r', 'Destra'], ['l', 'Sinistra'], ['e', 'Entrambe']].map(([k, t]) => el('button', {'aria-pressed': String(dett.lati === k), onclick: () => cambiaLato(k)}, t))));
    if (dett.org) {
      const o = dett.org; sch.push(el('div', {class: 'lati', role: 'group', 'aria-label': 'Come vedere l’organo'}, [...o.def.viste].sort((a, b) => 'ivs'.indexOf(a[0]) - 'ivs'.indexOf(b[0])).map(k => el('button', {'data-vo': k, 'aria-pressed': String(o.vista === k), onclick: () => vistaOrgano(k)}, VISTE[k]))));
      if (o.vista === 'sez') sch.push(el('label', {class: 'taglio'}, 'Profondità del taglio', el('input', {type: 'range', min: 8, max: 95, value: o.s * 100, oninput: e => { o.s = e.target.value / 100; if (dett.punto != null) mostraParte(dett.punto); organo(); }})));
    }
    if (op.length) sch.push(el('div', {class: 'sezione'}, op));
  }
  if (mu) sch.push(sezione('Scheda del muscolo', el('dl', {}, el('dt', {class: 'o'}, 'Origine'), el('dd', {}, mu[0]), el('dt', {class: 'i'}, 'Inserzione'), el('dd', {}, mu[1]), el('dt', {}, 'Azione'), el('dd', {}, mu[2]), el('dt', {}, 'Innervazione'), el('dd', {}, mu[3]))));
  if (p) {
    const vai = k => () => qui ? mostraPunto(k) : entra(i, k);
    const riga = (k, segno, n, t, zona) => el('li', {}, el('button', {'data-k': k, 'aria-pressed': String(qui && dett.punto === k), onclick: vai(k)}, el('span', {class: 'n' + (zona ? ' zona' : ''), style: zona && `background:linear-gradient(to ${zona[0] === 'z' ? 'left' : 'top'},var(--linea) ${zona[1] * 100}%,var(--verde) ${zona[1] * 100}% ${zona[2] * 100}%,var(--linea) ${zona[2] * 100}%)`, 'aria-hidden': 'true'}, segno), el('b', {}, n), el('span', {}, t)));
    if (p.zone.length) sch.push(sezione('Come è diviso', el('ul', {class: 'punti'}, p.zone.map((z, k) => riga('z' + k, '', z[3], z[4], z)))));
    if (p.punti.length) sch.push(sezione(`Le parti (${p.punti.length})`, el('p', {}, 'Tocca una parte per vederla colorata sull’osso.'), el('ul', {class: 'punti'}, p.punti.map((q, k) => riga(k, String(k + 1), q.n, q.t)))));
  }
  if (org) sch.push(sezione(`Le parti (${org.parti.length})`, el('p', {}, 'Tocca una parte per vederla da sola, tocca di nuovo per tornare all’insieme.'), el('ul', {class: 'punti'}, org.parti.map((q, k) =>
    el('li', {}, el('button', {'data-k': k, 'aria-pressed': String(qui && dett.punto === k), onclick: () => qui ? mostraPunto(k) : entra(i, k)}, el('span', {class: 'n', 'aria-hidden': 'true'}, String(k + 1)), el('b', {}, q.n), el('span', {}, q.t)))))));
  if (RE.art[i]) sch.push(sezione('Si unisce a', elenco(conLato(RE.art[i]))));
  if (attacchiSu.has(i)) {
    const visti = {}; for (const a of attacchiSu.get(i)) for (const m of RE.rel[a].m) (visti[m] ??= new Set()).add(RE.rel[a].o);
    const l = conLato(Object.keys(visti).map(Number)); if (l.length) sch.push(sezione(`Muscoli che vi si attaccano (${l.length})`, el('p', {}, el('span', {class: 'o'}), ' rosso origine, ', el('span', {class: 'i'}), ' blu inserzione'), elenco(l, m => visti[m].has(1) ? 'o' : 'i')));
  }
  if (legamentiSu.has(i)) sch.push(sezione('Legamenti e capsule', elenco(conLato(legamentiSu.get(i)))));
  if (sis === 'muscular' || sis === 'joints') { const o = ossaDi(i).filter(b => !qui || diLato(b, dett.lati)); if (o.length && o.length < 40) sch.push(sezione('Ossa collegate', elenco(conLato(o)))); }
  if (figli[i].length) { const f = figli[i].filter(k => meshDi(k).length && (!qui || diLato(k, dett.lati))); const suoi = dett && dett.dentro; sch.push(sezione(sis === 'cardiovascular' && S[i][2] >= 0 ? 'Rami' : sis === 'nervous' && S[i][2] >= 0 ? 'Rami e parti' : 'Che cosa comprende', el('ul', {class: 'link'}, f.map(k => el('li', {}, el('button', {onclick: () => suoi && meshDi(k).every(m => suoi.has(m)) && meshDi(k).length === 1 ? seleziona(k) : dett ? entra(k) : seleziona(k, {zoom: true})}, nomeLato(k))))))); }
  d.replaceChildren(...sch); d.scrollTop = 0;
}

// ---- pannelli
function pannello(p) { app.dataset.pannello = p; document.querySelectorAll('#mobile button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pan === p)));
  G.bordi.giu = innerWidth <= 900 && p === 'scheda' ? 10 : 72; G.rifai();
  if (p === 'livelli' || p === 'indice') { for (const t of ['livelli', 'indice']) { $('#' + t).hidden = t !== p; $('#tab-' + t).setAttribute('aria-selected', String(t === p)); } if (p === 'indice') disegnaIndice(); } }
document.querySelectorAll('.linguette button').forEach(b => { b.onclick = () => pannello(b.dataset.tab); b.onkeydown = e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const o = b.nextElementSibling || b.previousElementSibling; o.focus(); o.click(); } }; });
document.querySelectorAll('#mobile button').forEach(b => b.onclick = () => { pannello(b.dataset.pan); if (b.dataset.pan === 'livelli' || b.dataset.pan === 'indice') if (dett && b.dataset.pan === 'livelli') esci(); });

function disegnaLivelli() {
  const mb = l => { const n = D.chunk.reduce((a, c, k) => a + (c.l.includes(l) && !st[k].lo && !st[k].hi ? c.lo[1] : 0), 0); return n ? (n / 1e6).toLocaleString('it-IT', {maximumFractionDigits: 1}) + ' MB' : ''; };
  $('#livelli').replaceChildren(
    el('div', {class: 'organi', role: 'group', 'aria-label': 'Organi da vicino'}, el('h2', {}, 'Organi da vicino'), [['cardiovascular.heart', 'Cuore'], ['visceral.lungs', 'Polmoni'], ['nervous.brain', 'Cervello'], ['visceral.liver', 'Fegato'], ['visceral.kidney_l', 'Rene'], ['visceral.digestive_canal', 'Digerente'], ['nervous.eyeball', 'Occhio']].map(([k, t]) => el('button', {onclick: () => entra(daId.get(k))}, t))),
    ...LIV.map((k, l) => el('div', {class: 'livello'},
      el('label', {}, el('input', {type: 'checkbox', role: 'switch', checked: attivo[l], onchange: e => { attivo[l] = e.target.checked; if (dett) esci(); disegnaLivelli(); dipingi(); if (attivo[l]) livelliAttivi(); document.querySelectorAll('#livelli .livello input[type=checkbox]')[l]?.focus(); }}), el('span', {class: 'tinta', style: `background:${INFO[k][1]}`}), INFO[k][0], el('span', {class: 'peso'}, attivo[l] ? '' : mb(l))),
      attivo[l] && el('label', {class: 'opaco'}, 'Opacità', el('input', {type: 'range', min: 10, max: 100, value: opaco[l] * 100, 'aria-label': 'Opacità: ' + INFO[k][0], oninput: e => { opaco[l] = e.target.value / 100; opacita(l); dipingi(); }})))),
    el('div', {class: 'gruppo'}, el('label', {class: 'opzione'}, el('input', {type: 'checkbox', role: 'switch', checked: mezzo, onchange: e => { mezzo = e.target.checked; dipingi(); }}), 'Muscoli solo a sinistra, per vedere le ossa dall’altro lato'),
      el('label', {class: 'opzione'}, el('input', {type: 'checkbox', role: 'switch', checked: alta, onchange: e => { alta = e.target.checked; try { localStorage.setItem('atlante-alta', alta ? 'si' : 'no'); } catch { /* preferenza non salvata */ } if (alta) livelliAttivi(); }}), 'Alta risoluzione anche nel corpo intero (scarica più dati)')));
}

function ramo(l) { return el('ul', {class: 'ramo'}, l.map(i => { const f = figli[i].filter(k => meshDi(k).length); let sotto;
  const voce = el('button', {class: 'voce' + (f.length ? '' : ' foglia'), 'data-i': i, onclick: () => dett ? entra(i) : seleziona(i, {zoom: true})}, S[i][1] < 0 ? nome(i) : nomeLato(i));
  const li = el('li', {}, el('div', {}, f.length ? el('button', {class: 'apri', 'aria-expanded': 'false', 'aria-label': 'Apri ' + nome(i), onclick: e => { const a = e.currentTarget.getAttribute('aria-expanded') === 'true'; e.currentTarget.setAttribute('aria-expanded', String(!a)); if (!sotto) li.append(sotto = ramo(ordina(f))); sotto.hidden = a; }}) : null, voce)); return li; })); }
const ordina = f => f.some(k => /vertebra_|atlas|_rib|finger|metatarsal_|metacarpal_/.test(S[k][0])) ? [...f].sort((a, b) => numero(a) - numero(b) || S[a][0].localeCompare(S[b][0])) : conLato(f);
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const numero = i => { const s = S[i][0]; if (/atlas/.test(s)) return 1; if (/axis/.test(s)) return 2; const v = s.match(/vertebra_([ctl])(\d+)/); if (v) return {c: 0, t: 7, l: 19}[v[1]] + +v[2]; const o = ORD.findIndex(w => s.includes(w + '_')); return o < 0 ? 99 : o + 1; };
function disegnaIndice() { if ($('#indice').firstChild) return; const ord = ['skeletal', 'muscular', 'joints', 'cardiovascular', 'nervous', 'visceral', 'lymphoid', 'regions']; $('#indice').append(ramo(ord.map(o => daId.get(o)))); segnaIndice(); }
function segnaIndice() { document.querySelectorAll('#indice .voce').forEach(v => +v.dataset.i === sel ? v.setAttribute('aria-current', 'true') : v.removeAttribute('aria-current')); }

// ---- ricerca
const piano = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ');
const voci = [];
S.forEach((s, i) => { if (sistema(i) !== 'insertions' && s[1] >= 0 && meshDi(i).length) voci.push({i, t: nomeLato(i), c: piano(s[5]), l: piano(s[6]), s: nome(s[1]), w: (MU.descr[i] || MU.di[i] != null || OS.ossa[i] ? 0 : 1) + (lato(i) === 'l' ? .1 : 0) + (sistema(i) === 'regions' ? 1.5 : 0)}); });
for (const i in OS.ossa) { if (lato(+i) === 'l') continue; const p = partiDi(+i); p.punti.forEach((q, k) => voci.push({i: +i, k, t: q.n, c: piano(q.n), l: '', s: nome(+i), w: .6})); p.zone.forEach((z, k) => voci.push({i: +i, k: 'z' + k, t: z[3], c: piano(z[3]), l: '', s: nome(+i), w: .6})); }
{ const noti = new Set(voci.map(v => v.c)); for (const [i, def] of organi) if (lato(i) !== 'l') def.parti.forEach((p, k) => { if (!noti.has(piano(p.n))) voci.push({i, k, t: p.n, c: piano(p.n), l: '', s: nome(i), w: .3}); }); }
let trovati = [], att = 0; const inp = $('#cerca'), ris = $('#risultati');
function cerca() {
  const q = piano(inp.value.trim()).split(/\s+/).filter(Boolean); ris.hidden = !q.length; inp.setAttribute('aria-expanded', String(!!q.length)); if (!q.length) return;
  trovati = []; for (const v of voci) { let p = v.w; let ok = true; for (const w of q) { const a = (' ' + v.c).indexOf(' ' + w); if (a === 0) p += 0; else if (a > 0) p += 1; else if (v.c.includes(w)) p += 2.5; else if ((' ' + v.l).includes(' ' + w)) p += 2; else if (v.k != null && piano(v.s).includes(w)) p += 1; else { ok = false; break; } } if (ok) trovati.push([p + v.c.length / 80, v]); }
  trovati = trovati.sort((a, b) => a[0] - b[0]).slice(0, 40).map(x => x[1]); att = 0;
  ris.replaceChildren(...(trovati.length ? trovati.map((v, n) => el('li', {role: 'option', id: 'r' + n, 'aria-selected': String(!n), onpointerdown: e => { e.preventDefault(); }, onclick: () => apri(v)}, v.t, el('small', {}, v.k != null ? 'Parte di: ' + v.s : v.s))) : [el('li', {class: 'vuoto'}, 'Nessun risultato. Prova con un altro nome, anche in latino.')]));
  inp.setAttribute('aria-activedescendant', 'r0');
}
function apri(v) { ris.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.blur(); if (v.k != null) entra(v.i, v.k); else if (dett) entra(v.i); else seleziona(v.i, {zoom: true}); }
inp.oninput = cerca; inp.onfocus = () => inp.value && cerca(); inp.onblur = () => ris.hidden = true;
inp.onkeydown = e => { if (ris.hidden) return; const n = trovati.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); att = (att + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; [...ris.children].forEach((c, k) => { c.setAttribute('aria-selected', String(k === att)); if (k === att) c.scrollIntoView({block: 'nearest'}); }); inp.setAttribute('aria-activedescendant', 'r' + att); } else if (e.key === 'Enter' && trovati[att]) apri(trovati[att]); else if (e.key === 'Escape') { e.stopPropagation(); inp.value = ''; cerca(); } };

// ---- puntatore sulla scena
const tela = $('#tela'); let giu = null, ultimo = 0, premuti = 0;
const pescabile = m => dett ? !(m.material === G.M.fantasma || (dett.trasp && dett.dentro.has(m.userData.id))) : opaco[S[daMesh.get(m.userData.id)][3]] > .5 || selMesh.has(m.userData.id);
tela.addEventListener('pointerdown', e => { premuti++; giu = premuti > 1 ? null : [e.clientX, e.clientY]; passa(-1); });
addEventListener('pointerup', () => premuti = Math.max(0, premuti - 1)); addEventListener('pointercancel', () => { premuti = 0; giu = null; });
tela.addEventListener('pointerup', e => {
  if (!giu || Math.hypot(e.clientX - giu[0], e.clientY - giu[1]) > 6) return; giu = null;
  const h = G.sotto(e.clientX, e.clientY, pescabile); if (!h) { if (!dett) seleziona(-1); else if (dett.punto != null) mostraPunto(dett.punto); return; }
  let i = daMesh.get(h.id); if (S[i][3] === INS) i = RE.rel[i]?.m[0] ?? i;
  if (dett && dett.i === i) { // tocco sull'osso: scegli la parte più vicina
    const p = partiDi(i); if (p) { let b = -1, bd = 1e9; p.punti.forEach((q, k) => { const d = Math.hypot(q.p[0] - h.punto.x, q.p[1] - h.punto.y, q.p[2] - h.punto.z) - q.r; if (d < bd) { bd = d; b = k; } }); if (b >= 0 && b !== dett.punto && bd < .02) mostraPunto(b, false); } return; }
  if (dett?.org) { const k = dett.org.parti.findIndex(p => p.m.has(h.id)); if (k >= 0) { if (k !== dett.punto) mostraPunto(k, false); return; } }
  seleziona(i);
});
// Senza questo, su telefono il clic simulato dopo il tocco cadrebbe sulla scheda appena aperta
tela.addEventListener('touchend', e => e.preventDefault(), {passive: false});
tela.addEventListener('dblclick', e => { const h = G.sotto(e.clientX, e.clientY, pescabile); if (!h) return; let i = daMesh.get(h.id); if (S[i][3] === INS) i = RE.rel[i]?.m[0] ?? i; if (dett?.i !== i) entra(i); });
function passa(id, x, y) {
  if (id !== sopra) { sopra = id; tela.classList.toggle('sopra', id >= 0); dipingi(); }
  if (id < 0) { if (!fisso) $('#nome').hidden = true; } else if (!fisso) scriviNome(nome(daMesh.get(id)), x, y);
}
tela.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) return; const t = performance.now(); if (t - ultimo < 50) return; const h = G.sotto(e.clientX, e.clientY, pescabile), r = tela.getBoundingClientRect(); ultimo = performance.now() + Math.min(200, performance.now() - t); passa(h && !(dett && h.id === S[dett.i][2]) ? h.id : -1, e.clientX - r.left, e.clientY - r.top + 10); });
tela.addEventListener('pointerleave', () => passa(-1));
tela.addEventListener('keydown', e => { const k = {ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.12], ArrowDown: [0, .12]}[e.key]; if (k) { e.preventDefault(); G.ruota(...k); } else if (e.key === '+' || e.key === '=') G.zoom(.8); else if (e.key === '-') G.zoom(1.25); });
addEventListener('keydown', e => { if (e.key !== 'Escape' || $('#fonti').open) return; if (dett && dett.punto != null) mostraPunto(dett.punto); else if (dett) esci(); else if (sel >= 0) seleziona(-1); });

const inquadrato = () => dett ? G.scatola([...dett.dentro, ...(dett.org?.def.tutto && dett.org.vista !== 'sez' ? dett.attacchi : [])]) : selMesh.size && sel >= 0 ? G.scatola([...selMesh]).expandByScalar(.03) : corpoIntero();
document.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => G.inquadra(dett ? inquadrato() : corpoIntero(), b.dataset.vista, dett ? 1.18 : 1.06));
$('#centra').onclick = () => G.inquadra(inquadrato(), null, 1.15);
$('#meno').onclick = () => G.zoom(1.35); $('#piu').onclick = () => G.zoom(.74);
$('#indietro').onclick = () => esci();
$('#apri-fonti').onclick = () => $('#fonti').showModal();

// ---- tono chiaro o scuro: parte da quello del dispositivo, poi vale la scelta fatta qui
const scuroSistema = matchMedia('(prefers-color-scheme: dark)'), radiceDoc = document.documentElement;
const scuro = () => radiceDoc.dataset.theme ? radiceDoc.dataset.theme === 'dark' : scuroSistema.matches;
const scriviTono = () => $('#tono').textContent = scuro() ? 'Tono chiaro' : 'Tono scuro';
$('#tono').onclick = () => { const t = scuro() ? 'light' : 'dark'; radiceDoc.dataset.theme = t; try { localStorage.setItem('atlante-tono', t); } catch { /* preferenza non salvata */ } scriviTono(); };
new MutationObserver(scriviTono).observe(radiceDoc, {attributes: true, attributeFilter: ['data-theme']});
scuroSistema.addEventListener('change', scriviTono); scriviTono();

// ---- avvio
const rotta = () => { const i = daSlug.get(location.hash.slice(1)); if (i != null) { if (dett?.i !== i) entra(i, null, false); return true; } if (dett) esci(false); return false; };
addEventListener('hashchange', rotta); addEventListener('popstate', () => { if (!location.hash && dett) esci(false); });
disegnaLivelli(); pannello(innerWidth <= 900 ? 'modello' : 'livelli');
if ($('#livelli').isConnected) $('#livelli').append(el('button', {class: 'testo', onclick: () => $('#fonti').showModal()}, 'Fonti e licenze'));
if (!rotta()) {
  try { await Promise.all(D.chunk.map((c, n) => c.l.includes(OSSA) ? chunk(n, 'lo') : 0)); dipingi(); if (!dett) G.inquadra(corpoIntero(), [-.35, .06, 1], 1.06, 0); livelliAttivi().then(disegnaLivelli); }
  catch (e) { errore('Il modello non si è scaricato. Controlla la connessione.'); }
} else livelliAttivi().then(disegnaLivelli);
