// Descarga calendarios, resultados y clasificaciones de los equipos de Santa María del Pilar
// y genera data.json con el mismo formato que usa la app (index.html).
// Uso: node scrape.mjs [salida.json]   (Node 20+, depende de cheerio)
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import * as cheerio from 'cheerio';

const OUT = process.argv[2] || 'data.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; deportes-smp/1.0)' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, type = 'json', tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return type === 'json' ? await r.json() : await r.text();
    } catch (e) { if (i === tries - 1) throw e; await sleep(1500 * (i + 1)); }
  }
}
const N = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const SMP = /SANTA MAR[IÍ]A DEL PILAR/i;

// ---------- formato compacto ----------
const V = [], VI = {};
const vx = s => { s = N(s).replace(/(\(HA\))+/g, '').trim(); if (!s) return -1; if (!(s in VI)) { VI[s] = V.length; V.push(s); } return VI[s]; };
function dt(s) {
  if (!s) return ''; s = N(s); let m;
  if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/))) { const hh = m[4] + m[5]; return m[1].slice(2) + m[2] + m[3] + (hh === '0000' ? '' : hh); }
  if ((m = s.match(/^(\d\d)[\/-](\d\d)[\/-](\d{4})\s*(\d{1,2})?:?(\d\d)?/))) { const hh = m[4] ? m[4].padStart(2, '0') + m[5] : ''; return m[3].slice(2) + m[2] + m[1] + (hh === '0000' ? '' : hh); }
  return '';
}
// rec: {fed,dep,cat,comp,gr,team,link,tabla:[[pos,name,pj,g,e,p,f,c,pts]],partidos:[[j,fecha,local,visit,gl,gv,campo,extra]]}
function pack(r) {
  const names = r.tabla.map(x => N(x[1]));
  const idx = s => { s = N(s); if (!s || /descansa|no asignado/i.test(s)) return -1; let i = names.indexOf(s); if (i < 0) i = names.findIndex(n => n.toUpperCase() === s.toUpperCase()); return i < 0 ? s : i; };
  return [r.fed, r.dep, r.cat, r.comp, r.gr, idx(r.team), r.link || '',
    r.tabla.map(x => [N(x[1]), +x[2], +x[3], +x[4] || 0, +x[5], +x[6], +x[7], +x[8], +x[0]]),
    r.partidos.map(p => { const o = [p[0], dt(p[1]), idx(p[2]), idx(p[3]), p[4] ?? null, p[5] ?? null, vx(p[6])]; if (p[7]) o.push(p[7]); return o; })];
}

// ---------- Juegos Deportivos EC Madrid ----------
async function ecm() {
  const B = 'https://juegosdeportivos.ecmadrid.org';
  const list = async u => { const j = await get(B + u); return (j.data || j).filter(x => x.Id); };
  const page = await get(B + '/Clasificacion/ClasificacionTemporada', 'text', 1);
  const temp = +((page.match(/onClasificacionTemporadaValueChanged,"value":(\d+)/) || [])[1] || 12);
  const cl = async (g, dep, j = 0) => JSON.parse(await get(`${B}/Clasificaciones/ObtenerClasificacionJornadaGrupo?IdGrupo=${g}&IdJornada=${j}&IdDeporte=${dep}&IdEquipo=0`));
  const DN = { 1: 'Baloncesto', 2: 'Fútbol sala', 3: 'Voleibol' };
  const out = [];
  for (const dep of [1, 2, 3]) {
    for (const c of await list(`/api/CompeticionesPorDeporte?action=ObtenerCompeticionesDeporteListado&IdDeporte=${dep}&IdTemporada=${temp}&soloActivas=true`))
      for (const cat of await list(`/api/CategoriasPorCompeticion?action=ObtenerCategoriasCompeticionListado&IdCompeticion=${c.Id}&IdDeporte=${dep}`))
        for (const gr of await list(`/api/GruposPorCategoria?action=ObtenerGruposCategoriaListado&IdCategoria=${cat.Id}&IdCompeticion=${c.Id}&IdDeporte=${dep}`)) {
          const first = await cl(gr.Id, dep);
          const tabla = first.clasificacionJornada || [];
          const mine = tabla.filter(x => SMP.test(x.Equipo));
          if (!mine.length) continue;
          const seen = {}; const add = x => { if (x && x.Id) seen[x.Id] = x; };
          [first.previous, first.jornada, first.next].forEach(add);
          for (const dir of ['previous', 'next']) {
            let cur = first[dir], n = 0;
            while (cur && cur.Id && n++ < 40) { const r = await cl(gr.Id, dep, cur.Id); [r.previous, r.jornada, r.next].forEach(add); if (!r[dir] || !r[dir].Id || r[dir].Id === cur.Id) break; cur = r[dir]; }
          }
          const ms = Object.values(seen).flatMap(j => j.Enfrentamientos || []);
          for (const me of mine) {
            out.push({ fed: 'ECM', dep: DN[dep], cat: cat.Nombre, comp: 'Juegos Deportivos EC Madrid', gr: gr.Nombre, team: me.Equipo, link: '',
              tabla: tabla.map(x => [x.Posicion, x.Equipo, x.Disputados, x.Ganados, x.Empatados, x.Perdidos, x.Favor, x.Contra, x.Puntos]),
              partidos: ms.filter(e => e.EquipoLocal === me.Equipo || e.EquipoVisitante === me.Equipo).sort((a, b) => a.NumeroJornada - b.NumeroJornada).map(e => {
                const played = /^Disputado/.test(e.EstadoPartido || '');
                return [e.NumeroJornada, e.FechaHora, e.EquipoLocal, e.EquipoVisitante, played ? e.ResultadoEquipoLocal : null, played ? e.ResultadoEquipoVisitante : null,
                  [e.CampoJuego?.Nombre, e.CampoJuego?.Direccion].filter(Boolean).join(' · '), /^(Disputado|Pendiente)/.test(e.EstadoPartido || '') ? '' : e.EstadoPartido];
              }) });
          }
        }
  }
  return out;
}

// ---------- RFFM (fútbol 11 y fútbol 7) ----------
async function rffm() {
  const B = 'https://www.rffm.es';
  const club = await get(B + '/fichaclub/3634', 'text');
  const nd = JSON.parse(club.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]);
  const bid = nd.buildId;
  const season = (await get(B + '/api/seasons'))?.find?.(s => s.activa === '1' || s.actual === '1')?.cod_temporada || '22';
  const out = [];
  const CAT = n => /AFICIONADO|SENIOR|SÉNIOR/i.test(n) ? 'SÉNIOR (AFICIONADO)' : (n.match(/JUVENIL|CADETE|INFANTIL|ALEV[IÍ]N|BENJAM[IÍ]N|PREBENJAM[IÍ]N/i) || [n])[0].toUpperCase().replace('ALEVIN', 'ALEVÍN').replace('BENJAMIN', 'BENJAMÍN');
  for (const tj of [1, 2]) {
    const comps = await get(`${B}/api/competitions?temporada=${season}&tipojuego=${tj}`);
    for (const c of comps.filter(c => c.Activa === '1')) {
      const groups = await get(`${B}/api/groups?competicion=${c.codigo}`);
      for (const g of groups || []) {
        let d;
        try { d = await get(`${B}/_next/data/${bid}/competicion/calendario.json?temporada=${season}&competicion=${c.codigo}&grupo=${g.codigo}&tipojuego=${tj}`); } catch { continue; }
        const cal = d.pageProps?.calendar; if (!cal || !cal.rounds) continue;
        const teams = new Set(); cal.rounds.forEach(r => r.equipos.forEach(e => { if (SMP.test(e.equipo_local)) teams.add(e.equipo_local); if (SMP.test(e.equipo_visitante)) teams.add(e.equipo_visitante); }));
        if (!teams.size) continue;
        let last = 0; for (const r of cal.rounds) for (const e of r.equipos) if (e.goles_casa !== '' && e.goles_casa != null) last = Math.max(last, +r.codjornada);
        const st = await get(`${B}/api/standings?idGroup=${g.codigo}&round=${last || 1}`);
        const link = `${B}/competicion/clasificaciones?temporada=${season}&competicion=${c.codigo}&grupo=${g.codigo}&tipojuego=${tj}`;
        for (const team of teams)
          out.push({ fed: 'RFFM', dep: tj === 2 ? 'Fútbol 7' : 'Fútbol 11', cat: CAT(c.nombre), comp: N(c.nombre), gr: N(g.nombre), team, link,
            tabla: (st?.clasificacion || []).map(x => [x.posicion, x.nombre, x.jugados, x.ganados, x.empatados, x.perdidos, x.goles_a_favor, x.goles_en_contra, x.puntos]),
            partidos: cal.rounds.flatMap(r => r.equipos.filter(e => e.equipo_local === team || e.equipo_visitante === team).map(e =>
              [+r.codjornada, (e.fecha || '') + ' ' + (e.hora || ''), e.equipo_local, e.equipo_visitante, e.goles_casa === '' ? null : +e.goles_casa, e.goles_visitante === '' ? null : +e.goles_visitante, e.campo])) });
        await sleep(200);
      }
    }
  }
  return out;
}

// ---------- FBM (baloncesto) ----------
async function fbm() {
  const html = await get('https://www.fbm.es/resultados-club-6298/santa-maria-del-pilar-cd-', 'text');
  const $ = cheerio.load(html);
  const T = el => N($(el).text());
  const cls = {}, cal = {};
  $('#resultadosClasificaciones header.pestana-subdesplegable').each((_, h) => {
    const title = T($(h).find('h4')); const cap = $(h).next();
    cls[title] = cap.find('tbody.listado_resultados tr').map((_, tr) => { const c = $(tr).find('td').map((_, td) => T(td)).get(); return [[+c[0], c[1], +c[2], +c[3], 0, +c[4], +c[5], +c[6], +c[7]]]; }).get();
  });
  $('#calendarios header.pestana-subdesplegable').each((_, h) => {
    const title = T($(h).find('h4')); const cap = $(h).next(); const ms = [];
    cap.find('.capa_cien_cinco').each((_, d) => {
      const n = +((T($(d).find('h6')).match(/Jornada (\d+)/) || [])[1]);
      $(d).find('tbody tr').each((_, tr) => {
        const c = $(tr).find('td'); if (c.length < 6) return;
        const l = T(c[0]), v = T(c[3]); if (!SMP.test(l + v)) return;
        const fecha = $(c[4]).html().split(/<br\s*\/?>/i).map(s => N(cheerio.load(s).text())).join(' ');
        const campo = $(c[5]).html().split(/<br\s*\/?>/i).map(s => N(cheerio.load(s).text())).filter(Boolean).join(' · ');
        ms.push([n, fecha, l, v, T(c[1]) === '' ? null : +T(c[1]), T(c[2]) === '' ? null : +T(c[2]), campo]);
      });
    });
    cal[title] = ms;
  });
  const catOf = t => { if (/Ginos/.test(t)) return 'SÉNIOR MASCULINO'; if (/2ª Div Aut Fem/.test(t)) return 'SÉNIOR FEMENINO'; if (/Sub 22/.test(t)) return 'SUB-22 MASCULINO';
    for (const [k, v] of [['Junior Masc', 'JÚNIOR MASCULINO'], ['Junior Fem', 'JÚNIOR FEMENINO'], ['Cadete Masc', 'CADETE MASCULINO'], ['Cadete Fem', 'CADETE FEMENINO'], ['Infantil Masc', 'INFANTIL MASCULINO'], ['Infantil Fem', 'INFANTIL FEMENINO'], ['Alv Mas 1', 'ALEVÍN MASCULINO 1er AÑO'], ['Alv Mas 2', 'ALEVÍN MASCULINO 2º AÑO'], ['Alv Fem 1', 'ALEVÍN FEMENINO 1er AÑO'], ['Alv Fem 2', 'ALEVÍN FEMENINO 2º AÑO'], ['Benj Mas 2', 'BENJAMÍN MASCULINO 2º AÑO'], ['Benj Mas 1', 'BENJAMÍN MASCULINO 1er AÑO'], ['Benj F.2', 'BENJAMÍN FEMENINO 2º AÑO'], ['Benj F.1', 'BENJAMÍN FEMENINO 1er AÑO']]) if (t.startsWith(k)) return v; return t; };
  return Object.keys(cal).filter(t => cls[t]).map(t => { const parts = t.split(' - '); const tb = cls[t];
    return { fed: 'FBM', dep: 'Baloncesto', cat: catOf(t), comp: parts[0] + ' · ' + (parts[1] || ''), gr: (parts[2] || '').replace('GRUPO', 'Grupo'), team: (tb.find(r => SMP.test(r[1])) || [])[1], link: '', tabla: tb, partidos: cal[t] }; })
    .filter(r => r.team);
}

// ---------- FMVB (voleibol federado) ----------
async function fmvb() {
  const B = 'https://intranet.fmvoley.com/api/competiciones/';
  const J = async (p, q) => (await get(B + p + '?' + new URLSearchParams(q))).content;
  const out = [];
  const comps = Object.values(await J('getCompeticiones', { tipoCompeticionId: 1 }) || {});
  for (const c of comps) for (const d of Object.values(await J('getCompeticionesTemporada', { competicionId: c.id }) || {}))
    for (const f of Object.values(await J('getFasesCompeticion', { competicionTemporadaId: d.id }) || {}))
      for (const g of Object.values(await J('getGruposCompeticion', { faseId: f.id }) || {})) {
        const cl = await J('getClasificacionGrupo', { grupoId: g.id }); if (!Array.isArray(cl)) continue;
        const mine = cl.filter(x => SMP.test(x.nombre)); if (!mine.length) continue;
        const jors = await J('getJornadasCalendario', { grupoId: g.id }) || [];
        for (const me of mine) {
          const ps = [];
          for (const j of jors) {
            if (!j.partidos.some(p => SMP.test(p.equipo_local + p.equipo_visitante))) continue;
            for (const p of await J('getPartidosByJornada', { grupoId: g.id, jornadaId: j.id }) || []) {
              if (!SMP.test(p.equipo_local + p.equipo_visitante)) continue;
              const played = (+p.sets_local + +p.sets_visitante) > 0;
              const sets = [1, 2, 3, 4, 5].map(i => [p['puntos_local_juego_' + i], p['puntos_visitante_juego_' + i]]).filter(x => +x[0] || +x[1]).map(x => x.join('-')).join(', ');
              ps.push([+j.numero, p.fecha_hora, p.equipo_local, p.equipo_visitante, played ? +p.sets_local : null, played ? +p.sets_visitante : null, [p.pabellon, p.direccion].filter(Boolean).join(' · '), sets]);
            }
          }
          out.push({ fed: 'FMVB', dep: 'Voleibol', cat: c.nombre_comp, comp: N(d.nombre) + ' · ' + N(f.nombre), gr: /^grupo/i.test(g.nombre) ? N(g.nombre) : 'Grupo ' + N(g.nombre), team: me.nombre, link: '',
            tabla: cl.map(x => [x.posicion, x.nombre, x.jugados, x.ganados, 0, x.perdidos, x.sets_a_favor, x.sets_en_contra, x.puntos]), partidos: ps });
        }
      }
  return out;
}

// ---------- main ----------
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const all = [], errors = [];
for (const [name, fn] of [['ECM', ecm], ['RFFM', rffm], ['FBM', fbm], ['FMVB', fmvb]]) {
  try { const recs = await fn(); console.log(name, recs.length, 'equipos'); if (!recs.length) throw new Error('0 equipos'); all.push(...recs.map(pack)); }
  catch (e) {
    console.error('Fallo en', name, e.message, e.cause?.code || '', e.cause?.message || ''); errors.push(name);
    // si una fuente falla, se conservan sus datos anteriores
    if (prev) for (const r of prev.r.filter(r => r[0] === name)) { for (const m of r[8]) if (m[6] >= 0) m[6] = vx(prev.v[m[6]]); all.push(r); }
  }
}
if (!all.length) { console.error('Sin datos, no se escribe nada'); process.exit(1); }
const now = new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
writeFileSync(OUT, JSON.stringify({ updated: now, errors, v: V, r: all }));
console.log('OK', all.length, 'equipos', errors.length ? 'errores: ' + errors.join(',') : '');
