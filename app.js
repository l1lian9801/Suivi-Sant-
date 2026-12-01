/* Mon suivi poids et mensurations */
(function () {
  'use strict';

  const MESURES = [
    { id: 'poids',    nom: 'Poids',            court: 'Poids',    unite: 'kg', ico: '⚖️' },
    { id: 'poitrine', nom: 'Tour de poitrine', court: 'Poitrine', unite: 'cm', ico: '👚' },
    { id: 'taille',   nom: 'Tour de taille',   court: 'Taille',   unite: 'cm', ico: '📏' },
    { id: 'ventre',   nom: 'Tour de ventre',   court: 'Ventre',   unite: 'cm', ico: '⭕' },
    { id: 'hanches',  nom: 'Tour de hanches',  court: 'Hanches',  unite: 'cm', ico: '🩱' },
    { id: 'bras',     nom: 'Tour de bras',     court: 'Bras',     unite: 'cm', ico: '💪' },
    { id: 'cuisse',   nom: 'Tour de cuisse',   court: 'Cuisse',   unite: 'cm', ico: '🦵' },
    { id: 'mollet',   nom: 'Tour de mollet',   court: 'Mollet',   unite: 'cm', ico: '🦶' },
  ];
  const VIOLET = '#242424';
  const ANIS = '#c9d87d', LAVANDE = '#a99fd8', NOIR = '#242424';
  // Petits carreaux hachurés pour les barres (comme sur la maquette)
  const tuiles = {};
  function hachure(couleur, trait) {
    const k = couleur + trait;
    if (!tuiles[k]) {
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const x = c.getContext('2d'); x.fillStyle = couleur; x.fillRect(0, 0, 12, 12);
      x.strokeStyle = trait; x.lineWidth = 1.6; x.beginPath();
      [[-3, 15, 15, -3], [-3, 3, 3, -3], [9, 15, 15, 9]].forEach(([a, b, c2, d]) => { x.moveTo(a, b); x.lineTo(c2, d); });
      x.stroke(); tuiles[k] = c;
    }
    return tuiles[k];
  }
  const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Stockage (fichier sur l'ordinateur via Electron, sinon navigateur) ----------
  const stockage = window.stockage || {
    async charger() { try { return JSON.parse(localStorage.getItem('suivi-mesures') || '[]'); } catch (e) { return []; } },
    async enregistrer(d) { localStorage.setItem('suivi-mesures', JSON.stringify(d)); return true; },
    async exporter(d) {
      const nom = `sauvegarde-mon-suivi-${new Date().toISOString().slice(0, 10)}.json`;
      const fichier = new File([JSON.stringify(d, null, 2)], nom, { type: 'application/json' });
      // Sur iPad : menu Partager (Enregistrer dans Fichiers, Mail, AirDrop…)
      if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
        try { await navigator.share({ files: [fichier], title: 'Sauvegarde Mon suivi' }); return 'partage'; }
        catch (e) { if (e && e.name === 'AbortError') return null; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(fichier); a.download = nom;
      document.body.appendChild(a); a.click(); a.remove();
      return 'Téléchargements';
    },
    async importer() {
      return new Promise((res) => {
        const i = document.createElement('input'); i.type = 'file'; i.accept = '.json';
        i.onchange = () => { const f = i.files[0]; if (!f) return res(null); f.text().then((t) => { try { res(JSON.parse(t)); } catch (e) { res('invalide'); } }); };
        i.click();
      });
    },
    async chemin() { return null; },
  };
  if (!stockage.chargerReglages) {
    stockage.chargerReglages = async () => { try { return JSON.parse(localStorage.getItem('suivi-reglages') || '{}'); } catch (e) { return {}; } };
    stockage.enregistrerReglages = async (r) => { localStorage.setItem('suivi-reglages', JSON.stringify(r)); return true; };
  }

  let donnees = [];
  let enEdition = null;
  let mesureChoisie = 'poids';
  let typeGraph = 'line';
  let graph = null;
  let pageActuelle = null;
  let reglages = {};
  let graphImc = null;
  let changeTaille = false;

  const $ = (s) => document.querySelector(s);
  const fmt = (n) => (n == null ? '' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 }));
  const fmtDate = (iso, long) => new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: '2-digit' });
  const aujourdhui = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const tri = () => donnees.sort((a, b) => a.date.localeCompare(b.date));
  const nombre = (v) => { if (v == null) return null; const s = String(v).trim().replace(',', '.'); if (s === '') return null; const n = parseFloat(s); return isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : NaN; };
  const arrondi = (x) => Math.round(x * 10) / 10;
  const signe = (d) => (d > 0 ? '+' : d < 0 ? '−' : '') + fmt(Math.abs(d));
  const classe = (d) => (d < 0 ? 'baisse' : d > 0 ? 'hausse' : '');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Petits effets ----------
  function toast(msg, erreur) {
    const t = $('#toast');
    t.hidden = true; void t.offsetWidth;
    t.textContent = msg; t.className = 'toast ' + (erreur ? 'erreur' : 'ok'); t.hidden = false;
    clearTimeout(toast.t1); clearTimeout(toast.t2);
    toast.t1 = setTimeout(() => t.classList.add('part'), 2900);
    toast.t2 = setTimeout(() => { t.hidden = true; }, 3200);
  }
  function confirmer(texte, oui) {
    return new Promise((res) => {
      $('#modal-texte').textContent = texte; $('#modal-oui').textContent = oui || 'Oui'; $('#modal').hidden = false;
      const fin = (v) => { $('#modal').hidden = true; $('#modal-oui').onclick = $('#modal-non').onclick = null; res(v); };
      $('#modal-oui').onclick = () => fin(true); $('#modal-non').onclick = () => fin(false);
    });
  }
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  function compter(el, fin, rendu) {
    const debut = el._val == null ? 0 : el._val; el._val = fin;
    cancelAnimationFrame(el._raf);
    if (reduit) { el.textContent = rendu(fin); return; }
    const t0 = performance.now(), duree = 900;
    const pas = (t) => { const p = Math.min(1, (t - t0) / duree); el.textContent = rendu(debut + (fin - debut) * ease(p)); if (p < 1) el._raf = requestAnimationFrame(pas); };
    el._raf = requestAnimationFrame(pas);
  }
  function placerIndicateur(fond, bouton, decalage) {
    if (!bouton) { fond.style.opacity = 0; return; }
    fond.style.opacity = 1;
    fond.style.width = bouton.offsetWidth + 'px';
    fond.style.transform = `translateX(${bouton.offsetLeft - (decalage || 0)}px)`;
  }
  function rejouer(el) { el.querySelectorAll('.anim').forEach((a) => { a.style.animation = 'none'; void a.offsetWidth; a.style.animation = ''; }); }

  async function sauver() {
    tri();
    try { await stockage.enregistrer(donnees); return true; }
    catch (e) { toast("Oups, l'enregistrement n'a pas marché.", true); return false; }
  }

  // ---------- Navigation ----------
  function allerA(page) {
    const ancienne = pageActuelle && $('#page-' + pageActuelle);
    const nouvelle = $('#page-' + page);
    document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('actif', b.dataset.page === page));
    const btn = document.querySelector(`.nav[data-page="${page}"]:not(.centre)`);
    placerIndicateur($('#bulle'), btn);
    const montrer = () => {
      document.querySelectorAll('.page').forEach((p) => p.classList.remove('active', 'sortie'));
      if (page === 'historique') afficherListe();
      if (page === 'saisie') preparerFormulaire();
      nouvelle.classList.add('active');
      rejouer(nouvelle);
      if (page === 'stats') afficherStats(true);
      if (page === 'imc') afficherImc();
      if (page === 'accueil') afficherAccueil();
      if (page === 'profil') preparerProfil();
      window.scrollTo({ top: 0 });
    };
    if (ancienne && ancienne !== nouvelle && !reduit) {
      ancienne.classList.add('sortie');
      setTimeout(montrer, 200);
    } else montrer();
    pageActuelle = page;
  }
  document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.page === pageActuelle && b.dataset.page !== 'saisie') return;
    enEdition = null; changeTaille = false; allerA(b.dataset.page);
  }));
  window.addEventListener('resize', () => {
    placerIndicateur($('#bulle'), document.querySelector('.nav.actif:not(.centre)'));
    placerIndicateur($('.segment-fond'), $('#seg-type .actif'), 0);
  });

  // ---------- Saisie ----------
  function construireChamps() {
    $('#champs').innerHTML = MESURES.map((m, i) => `
      <div class="champ anim" style="--i:${i + 1}">
        <label for="f-${m.id}"><span class="ico">${m.ico}</span>${m.nom}</label>
        <div class="saisie"><input id="f-${m.id}" inputmode="decimal" placeholder="—"><span class="unite">${m.unite}</span></div>
        <div class="precedent" id="p-${m.id}"></div>
      </div>`).join('');
  }
  function derniereValeur(id, avantDate, sauf) {
    for (let i = donnees.length - 1; i >= 0; i--) {
      const e = donnees[i];
      if (e === sauf || e.date > avantDate) continue;
      if (e[id] != null) return e;
    }
    return null;
  }
  function preparerFormulaire() {
    const e = enEdition;
    $('#titre-saisie').textContent = e ? 'Modifier la mesure du ' + fmtDate(e.date, true) : 'Nouvelle mesure';
    $('#btn-enregistrer').textContent = e ? '✔ Enregistrer les changements' : '✔ Enregistrer';
    $('#btn-annuler').hidden = !e;
    $('#f-date').value = e ? e.date : aujourdhui();
    $('#f-note').value = e ? (e.note || '') : '';
    MESURES.forEach((m) => { $('#f-' + m.id).value = e && e[m.id] != null ? fmt(e[m.id]) : ''; });
    rappelsPrecedents();
  }
  function rappelsPrecedents() {
    const d = $('#f-date').value || aujourdhui();
    MESURES.forEach((m) => {
      const p = derniereValeur(m.id, d, enEdition);
      $('#p-' + m.id).textContent = p ? `La dernière fois : ${fmt(p[m.id])} ${m.unite} (${fmtDate(p.date)})` : '';
    });
  }
  $('#f-date').addEventListener('change', rappelsPrecedents);
  $('#btn-annuler').addEventListener('click', () => { enEdition = null; allerA('historique'); });

  $('#form-mesure').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const date = $('#f-date').value;
    if (!date) { toast('Indiquez la date de la mesure.', true); return; }
    const entree = { date, note: $('#f-note').value.trim() };
    let rempli = 0;
    for (const m of MESURES) {
      const n = nombre($('#f-' + m.id).value);
      if (Number.isNaN(n)) { toast(`« ${m.nom} » : écrivez seulement un nombre, par exemple 72,5`, true); $('#f-' + m.id).focus(); return; }
      entree[m.id] = n; if (n != null) rempli++;
    }
    if (!rempli) { toast('Remplissez au moins une mesure.', true); return; }

    const etaitEdition = !!enEdition;
    if (enEdition) {
      Object.assign(enEdition, entree);
    } else {
      const meme = donnees.find((e) => e.date === date);
      if (meme) {
        const ok = await confirmer(`Il y a déjà une mesure le ${fmtDate(date, true)}. Voulez-vous la remplacer par celle-ci ?`, 'Oui, remplacer');
        if (!ok) return;
        Object.assign(meme, entree);
      } else {
        entree.id = Date.now().toString(36);
        donnees.push(entree);
      }
    }
    if (await sauver()) {
      enEdition = null;
      toast(etaitEdition ? 'Changements enregistrés ✔' : 'Mesure enregistrée ✔ Bravo !');
      allerA(etaitEdition ? 'historique' : 'stats');
    }
  });

  // ---------- Historique ----------
  function afficherListe() {
    const l = $('#liste');
    if (!donnees.length) {
      l.innerHTML = '<div class="vide anim">Aucune mesure pour l\'instant.<br>Touchez le bouton violet « + » en bas pour commencer.</div>';
    } else {
      l.innerHTML = donnees.slice().reverse().map((e, i) => `
        <div class="fiche c${i % 4} anim" style="--i:${Math.min(i, 8)}">
          <div class="fiche-tete">
            <div class="ico">📅</div>
            <div><div class="nom">${fmtDate(e.date, true)}</div></div>
            <div class="fiche-boutons">
              <button class="rond" title="Modifier" data-mod="${esc(e.id)}"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg></button>
              <button class="rond suppr" title="Supprimer" data-sup="${esc(e.id)}"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
            </div>
          </div>
          <div class="valeurs">${MESURES.filter((m) => e[m.id] != null).map((m) => `<span>${m.court} <b>${fmt(e[m.id])} ${m.unite}</b></span>`).join('')}</div>
          ${e.note ? `<div class="remarque">${esc(e.note)}</div>` : ''}
        </div>`).join('');
    }
    l.querySelectorAll('[data-mod]').forEach((b) => b.onclick = () => { enEdition = donnees.find((e) => e.id === b.dataset.mod); allerA('saisie'); });
    l.querySelectorAll('[data-sup]').forEach((b) => b.onclick = async () => {
      const e = donnees.find((x) => x.id === b.dataset.sup);
      if (await confirmer(`Supprimer la mesure du ${fmtDate(e.date, true)} ?`, 'Oui, supprimer')) {
        const fiche = b.closest('.fiche');
        donnees = donnees.filter((x) => x !== e);
        if (await sauver()) {
          if (!reduit) {
            fiche.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(40px) scale(.96)' }], { duration: 280, easing: 'ease-in', fill: 'forwards' });
            const h = fiche.offsetHeight;
            await new Promise((r) => setTimeout(r, 260));
            await fiche.animate([{ height: h + 'px', marginBottom: '0px' }, { height: '0px', marginBottom: '-12px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' }).finished;
          }
          toast('Mesure supprimée.'); afficherListe();
        }
      }
    });
    stockage.chemin().then((c) => { $('#info-fichier').textContent = c ? `Vos mesures sont enregistrées automatiquement dans : ${c}` : 'Vos mesures sont enregistrées automatiquement.'; });
  }
  $('#btn-export').addEventListener('click', async () => {
    const paquet = { application: 'Mon suivi', format: 2, faitLe: new Date().toISOString(), profil: reglages, mesures: donnees };
    try { const ou = await stockage.exporter(paquet); if (ou) toast('Copie de sauvegarde faite ✔'); } catch (e) { toast("La copie n'a pas pu être faite.", true); }
  });
  $('#btn-import').addEventListener('click', async () => {
    const d = await stockage.importer();
    if (!d) return;
    // Ancien format : une simple liste de mesures. Nouveau format : { profil, mesures }.
    const mesures = Array.isArray(d) ? d : d && Array.isArray(d.mesures) ? d.mesures : null;
    const profil = !Array.isArray(d) && d && d.profil && typeof d.profil === 'object' ? d.profil : null;
    if (!mesures || mesures.some((e) => !e || typeof e.date !== 'string')) { toast("Ce fichier n'est pas une sauvegarde valable.", true); return; }
    const quoi = `${mesures.length} mesure${mesures.length > 1 ? 's' : ''}${profil && profil.prenom ? ' et le profil de ' + profil.prenom : ''}`;
    if (!(await confirmer(`Remplacer ce qu'il y a ici par la sauvegarde (${quoi}) ?`, 'Oui, remplacer'))) return;
    donnees = mesures.map((e, i) => ({ ...e, id: e.id || 'r' + i }));
    if (profil) {
      reglages = { ...profil };
      try { await stockage.enregistrerReglages(reglages); } catch (e) { /* rien */ }
      majEntete();
    }
    if (await sauver()) { toast('Sauvegarde récupérée ✔'); afficherListe(); }
  });

  // ---------- Statistiques ----------
  // Révèle la courbe de gauche à droite, comme si elle se dessinait.
  const revele = {
    id: 'revele',
    beforeDatasetsDraw(c) {
      const p = c.$revele == null ? 1 : c.$revele; if (p >= 1) return;
      const a = c.chartArea; c.ctx.save(); c.ctx.beginPath();
      c.ctx.rect(a.left - 12, a.top - 30, (a.right - a.left + 24) * p, a.bottom - a.top + 60); c.ctx.clip();
    },
    afterDatasetsDraw(c) { if (c.$revele != null && c.$revele < 1) c.ctx.restore(); },
  };
  function dessiner(c) {
    if (reduit) { c.$revele = 1; c.draw(); return; }
    cancelAnimationFrame(c.$raf);
    const t0 = performance.now(), duree = 1400;
    c.$revele = 0;
    const pas = (t) => { const p = Math.min(1, (t - t0) / duree); c.$revele = ease(p); c.draw(); if (p < 1) c.$raf = requestAnimationFrame(pas); };
    c.$raf = requestAnimationFrame(pas);
  }
  // Fond gris arrondi derrière chaque barre
  const pistes = {
    id: 'pistes',
    beforeDatasetsDraw(c) {
      if (c.config.type !== 'bar') return;
      const a = c.chartArea, ctx = c.ctx, meta = c.getDatasetMeta(0);
      ctx.save(); ctx.fillStyle = ctx.createPattern(hachure('#ececec', 'rgba(0,0,0,.05)'), 'repeat');
      meta.data.forEach((b) => { const w = b.width; if (!w) return; ctx.beginPath(); ctx.roundRect(b.x - w / 2, a.top, w, a.bottom - a.top, w / 2); ctx.fill(); });
      ctx.restore();
    },
  };
  function degrade(ctx, haut, bas) {
    const c = ctx.chart, a = c.chartArea; if (!a) return haut;
    const g = c.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, haut); g.addColorStop(1, bas); return g;
  }

  function construireGraph(m, pts) {
    if (graph) { cancelAnimationFrame(graph.$raf); graph.destroy(); }
    const ligne = typeGraph === 'line';
    graph = new Chart($('#graph'), {
      type: typeGraph,
      plugins: [revele, pistes],
      data: {
        labels: pts.map((e) => fmtDate(e.date)),
        datasets: [{
          data: pts.map((e) => e[m.id]),
          borderColor: VIOLET,
          backgroundColor: ligne ? (ctx) => degrade(ctx, 'rgba(169,159,216,.55)', 'rgba(169,159,216,0)')
            : (ctx) => ctx.chart.ctx.createPattern(hachure(ctx.dataIndex === ctx.dataset.data.length - 1 ? NOIR : (ctx.dataIndex % 2 ? LAVANDE : ANIS), ctx.dataIndex === ctx.dataset.data.length - 1 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.45)'), 'repeat'),
          hoverBackgroundColor: ligne ? undefined : NOIR,
          fill: ligne, tension: 0.4, borderWidth: 4, cubicInterpolationMode: 'monotone',
          pointRadius: 7, pointHoverRadius: 11, pointBackgroundColor: '#fff', pointBorderColor: VIOLET, pointBorderWidth: 3, pointHoverBorderWidth: 4,
          borderRadius: 40, borderSkipped: false, maxBarThickness: 64, categoryPercentage: .72, barPercentage: .92, borderWidth: 0,
        }],
      },
      options: optionsGraph(m),
    });
    if (ligne) dessiner(graph);
  }
  function optionsGraph(m) {
    return {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      animation: reduit ? false : {
        duration: 900, easing: 'easeOutQuart',
        delay: (ctx) => (ctx.type === 'data' && ctx.mode === 'default' && typeGraph === 'bar' ? ctx.dataIndex * 70 : 0),
      },
      transitions: { active: { animation: { duration: 250 } } },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1f1d2e', titleFont: { family: 'Urbanist', size: 15, weight: '600' }, bodyFont: { family: 'Urbanist', size: 19, weight: '800' },
          padding: 14, cornerRadius: 16, displayColors: false, caretSize: 8,
          callbacks: { label: (c) => `${fmt(c.parsed.y)} ${m.unite}` },
        },
      },
      scales: {
        x: { ticks: { font: { family: 'Urbanist', size: 15, weight: '600' }, color: '#75718c' }, grid: { display: false }, border: { display: false } },
        y: {
          ticks: { font: { family: 'Urbanist', size: 15, weight: '600' }, color: '#75718c', callback: (v) => fmt(v) + ' ' + m.unite, maxTicksLimit: 6 },
          grid: { color: '#efedf8' }, border: { display: false, dash: [6, 6] }, grace: '12%',
          beginAtZero: typeGraph === 'bar' ? false : undefined,
        },
      },
    };
  }

  function afficherStats(entree) {
    const pil = $('#choix-mesure');
    if (!pil.children.length) {
      pil.innerHTML = MESURES.map((m) => `<button class="avec-compte" data-m="${m.id}">${m.court}<span class="compte" id="c-${m.id}">0</span></button>`).join('');
      pil.querySelectorAll('button').forEach((b) => b.onclick = () => { if (mesureChoisie === b.dataset.m) return; mesureChoisie = b.dataset.m; afficherStats(false); });
    }
    pil.querySelectorAll('button').forEach((b) => b.classList.toggle('actif', b.dataset.m === mesureChoisie));
    MESURES.forEach((mm) => { $('#c-' + mm.id).textContent = donnees.filter((e) => e[mm.id] != null).length; });
    requestAnimationFrame(() => placerIndicateur($('.segment-fond'), $('#seg-type .actif'), 0));

    const m = MESURES.find((x) => x.id === mesureChoisie);
    const pts = donnees.filter((e) => e[m.id] != null);
    const vide = !pts.length;
    $('#stats-vide').hidden = !vide; $('#stats-plein').hidden = vide;
    if (vide) {
      $('#stats-vide').innerHTML = donnees.length
        ? `Pas encore de mesure « ${m.nom} ».<br>Choisissez une autre mesure ci-dessus.`
        : 'Bienvenue ! Vos courbes apparaîtront ici.<br>Touchez le bouton violet « + » en bas pour noter vos premières mesures.';
      if (graph) { graph.destroy(); graph = null; }
      return;
    }

    const prem = pts[0], dern = pts[pts.length - 1], avant = pts[pts.length - 2];
    $('#hero-lib').textContent = `${m.nom} (${fmtDate(dern.date, true)})`;
    $('#hero-unite').textContent = m.unite;
    compter($('#hero-val'), dern[m.id], fmt);
    const total = arrondi(dern[m.id] - prem[m.id]);
    $('#hero-chip').innerHTML = pts.length > 1
      ? `<span class="${classe(total)}">${signe(total)} ${m.unite}</span> depuis le ${fmtDate(prem.date, true)}`
      : 'Première mesure enregistrée 🎉';
    const obj = reglages.objectif;
    if (m.id === 'poids' && obj && pts.length && prem.poids !== obj) {
      // Progression vers l'objectif de poids
      const prog = Math.max(0, Math.min(1, (prem.poids - dern.poids) / (prem.poids - obj)));
      compter($('#anneau-nb'), Math.round(prog * 100), (v) => Math.round(v) + ' %');
      $('#anneau-lib').textContent = `objectif ${fmt(obj)} kg`;
      $('#anneau').style.strokeDashoffset = 314.16 * (1 - prog);
    } else {
      const n = donnees.length;
      compter($('#anneau-nb'), n, (v) => Math.round(v));
      $('#anneau-lib').textContent = n > 1 ? 'mesures' : 'mesure';
      $('#anneau').style.strokeDashoffset = 314.16 * (1 - Math.min(1, n / 12));
    }

    compter($('#t-debut'), prem[m.id], (v) => fmt(arrondi(v)) + ' ' + m.unite);
    $('#t-debut-lib').textContent = 'Au début (' + fmtDate(prem.date) + ')';
    const tAvant = $('#t-avant'), tTotal = $('#t-total');
    if (avant) { const d = arrondi(dern[m.id] - avant[m.id]); tAvant.className = 'val ' + classe(d); compter(tAvant, d, (v) => signe(arrondi(v)) + ' ' + m.unite); }
    else { tAvant.className = 'val'; tAvant._val = 0; tAvant.textContent = '—'; }
    if (pts.length > 1) { tTotal.className = 'val ' + classe(total); compter(tTotal, total, (v) => signe(arrondi(v)) + ' ' + m.unite); }
    else { tTotal.className = 'val'; tTotal._val = 0; tTotal.textContent = '—'; }

    $('#titre-graph').textContent = 'Évolution · ' + m.nom;
    $('#periode').textContent = pts.length > 1 ? `${fmtDate(prem.date)} → ${fmtDate(dern.date)}` : fmtDate(dern.date);

    // Graphique : on le reconstruit en entrant sur la page, sinon on le fait glisser vers les nouvelles valeurs
    if (entree || !graph || graph.config.type !== typeGraph) {
      requestAnimationFrame(() => construireGraph(m, pts));
    } else {
      graph.data.labels = pts.map((e) => fmtDate(e.date));
      graph.data.datasets[0].data = pts.map((e) => e[m.id]);
      graph.options = optionsGraph(m);
      graph.update();
      if (typeGraph === 'line') dessiner(graph);
    }

    // Bilan
    $('#bilan').innerHTML = MESURES.map((mm) => {
      const p = donnees.filter((e) => e[mm.id] != null);
      if (!p.length) return '';
      const a = p[0][mm.id], b = p[p.length - 1][mm.id], d = arrondi(b - a);
      return { mm, a, b, d, plus: p.length > 1 };
    }).filter(Boolean).map((r, i) => `
      <div class="record anim" style="--i:${i + 6}">
        <div class="ico">${r.mm.ico}</div>
        <div><div class="nom">${r.mm.nom}</div><div class="sous">${fmt(r.a)} ${r.mm.unite} → ${fmt(r.b)} ${r.mm.unite}</div></div>
        <div class="droite"><span class="chip ${r.plus ? classe(r.d) : ''}">${r.plus ? signe(r.d) + ' ' + r.mm.unite : '—'}</span></div>
      </div>`).join('');
  }

  // ---------- IMC ----------
  const ZONES = [
    { min: 0,    max: 18.5, nom: 'Insuffisance pondérale', couleur: '#a9c4e6' },
    { min: 18.5, max: 25,   nom: 'Corpulence normale',     couleur: '#c9d87d' },
    { min: 25,   max: 30,   nom: 'Surpoids',               couleur: '#f0d48a' },
    { min: 30,   max: 35,   nom: 'Obésité modérée',        couleur: '#f2b27e' },
    { min: 35,   max: 40,   nom: 'Obésité sévère',         couleur: '#e98f84' },
    { min: 40,   max: 99,   nom: 'Obésité massive',        couleur: '#d4708a' },
  ];
  const J_MIN = 15, J_MAX = 45;
  const zone = (imc) => ZONES.find((z) => imc < z.max) || ZONES[ZONES.length - 1];
  const calcImc = (poids, cm) => Math.round((poids / Math.pow(cm / 100, 2)) * 10) / 10;
  const PHRASES = {
    'Insuffisance pondérale': "Votre IMC est un peu en dessous de la zone dite « normale ».",
    'Corpulence normale': 'Votre IMC est dans la zone dite « normale ». 👏',
    'Surpoids': "Votre IMC est un peu au-dessus de la zone dite « normale ».",
  };

  function afficherImc() {
    const cm = reglages.tailleCm;
    const demander = !cm || changeTaille;
    $('#imc-taille').hidden = !demander;
    $('#btn-taille').hidden = demander;
    $('#btn-taille-annuler').hidden = !cm;
    if (cm) $('#taille-actuelle').textContent = fmt(cm) + ' cm';
    const pts = donnees.filter((e) => e.poids != null);
    $('#imc-vide').hidden = demander || pts.length > 0;
    $('#imc-plein').hidden = demander || !pts.length;
    if (demander) { $('#f-hauteur').value = cm ? fmt(cm) : ''; setTimeout(() => $('#f-hauteur').focus(), 300); return; }
    if (!pts.length) return;

    const serie = pts.map((e) => ({ date: e.date, imc: calcImc(e.poids, cm) }));
    const dern = serie[serie.length - 1], prem = serie[0];
    const z = zone(dern.imc);

    $('#imc-lib').textContent = `Votre IMC (${fmtDate(dern.date, true)})`;
    compter($('#imc-val'), dern.imc, (v) => fmt(arrondi(v)));
    $('#imc-cat').textContent = z.nom;
    $('#imc-pastille').style.background = z.couleur;
    const pmin = arrondi(18.5 * Math.pow(cm / 100, 2)), pmax = arrondi(24.9 * Math.pow(cm / 100, 2));
    const poids = pts[pts.length - 1].poids;
    let phrase = PHRASES[z.nom] || "Votre IMC est au-dessus de la zone dite « normale ».";
    if (dern.imc >= 25) phrase += ` Pour votre taille, la zone « normale » va jusqu’à ${fmt(Math.round(pmax))} kg (vous pesez ${fmt(poids)} kg).`;
    else if (dern.imc < 18.5) phrase += ` Pour votre taille, la zone « normale » commence à ${fmt(Math.round(pmin))} kg (vous pesez ${fmt(poids)} kg).`;
    $('#imc-phrase').textContent = phrase;

    // Jauge
    const larg = (a, b) => ((Math.min(b, J_MAX) - Math.max(a, J_MIN)) / (J_MAX - J_MIN)) * 100;
    $('#jauge-barre').innerHTML = ZONES.map((zz, i) => `<span style="width:${larg(zz.min, zz.max)}%;background:${zz.couleur};animation-delay:${i * 90 + 200}ms"></span>`).join('');
    $('#jauge-legende').innerHTML = ZONES.map((zz) => `<div style="width:${larg(zz.min, zz.max)}%" class="${zz === z ? 'ici' : ''}">${zz.nom}<b>${zz.min === 0 ? 'moins de 18,5' : zz.max === 99 ? '40 et plus' : fmt(zz.min) + ' à ' + fmt(zz.max)}</b></div>`).join('');
    const pos = Math.max(0, Math.min(1, (dern.imc - J_MIN) / (J_MAX - J_MIN)));
    const cur = $('#jauge-curseur');
    const barre = $('#jauge-barre');
    cur.style.transition = 'none'; cur.style.left = '6px'; void cur.offsetWidth; cur.style.transition = '';
    setTimeout(() => { cur.style.left = `calc(6px + ${pos} * (100% - 12px))`; }, 350);
    $('#jauge-bulle').textContent = fmt(dern.imc);
    void barre;

    $('#imc-ideal').textContent = `${fmt(Math.round(pmin))} à ${fmt(Math.round(pmax))} kg`;
    compter($('#imc-debut'), prem.imc, (v) => fmt(arrondi(v)));
    $('#imc-debut-lib').textContent = `IMC au début (${fmtDate(prem.date)})`;
    const d = arrondi(dern.imc - prem.imc), td = $('#imc-diff');
    if (serie.length > 1) { td.className = 'val ' + classe(d); compter(td, d, (v) => signe(arrondi(v))); }
    else { td.className = 'val'; td._val = 0; td.textContent = '—'; }
    $('#imc-periode').textContent = serie.length > 1 ? `${fmtDate(prem.date)} → ${fmtDate(dern.date)}` : fmtDate(dern.date);

    requestAnimationFrame(() => construireGraphImc(serie));
  }

  // Bandes de couleur des zones derrière la courbe d'IMC
  const bandes = {
    id: 'bandes',
    beforeDraw(c) {
      const y = c.scales.y, a = c.chartArea; if (!y || !a) return;
      const ctx = c.ctx; ctx.save();
      ZONES.forEach((z) => {
        const haut = y.getPixelForValue(Math.min(z.max, y.max)), bas = y.getPixelForValue(Math.max(z.min, y.min));
        if (bas <= haut) return;
        ctx.fillStyle = z.couleur + '2e'; ctx.fillRect(a.left, haut, a.right - a.left, bas - haut);
        if (bas - haut > 22) { ctx.fillStyle = z.couleur; ctx.font = '700 13px Urbanist, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(z.nom, a.right - 8, haut + 17); }
      });
      ctx.restore();
    },
  };
  function construireGraphImc(serie) {
    if (graphImc) { cancelAnimationFrame(graphImc.$raf); graphImc.destroy(); }
    const vals = serie.map((s) => s.imc);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    graphImc = new Chart($('#graph-imc'), {
      type: 'line',
      plugins: [bandes, revele],
      data: {
        labels: serie.map((s) => fmtDate(s.date)),
        datasets: [{
          data: vals, borderColor: VIOLET, borderWidth: 4, tension: 0.4, cubicInterpolationMode: 'monotone', fill: false,
          pointRadius: 7, pointHoverRadius: 11, pointBackgroundColor: '#fff', pointBorderColor: VIOLET, pointBorderWidth: 3,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        animation: reduit ? false : { duration: 900, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1f1d2e', titleFont: { family: 'Urbanist', size: 15, weight: '600' }, bodyFont: { family: 'Urbanist', size: 18, weight: '800' },
            padding: 14, cornerRadius: 16, displayColors: false,
            callbacks: { label: (c) => `IMC ${fmt(c.parsed.y)} · ${zone(c.parsed.y).nom}` },
          },
        },
        scales: {
          x: { ticks: { font: { size: 15, weight: '600' }, color: '#75718c' }, grid: { display: false }, border: { display: false } },
          y: { min: Math.floor(Math.min(lo - 2, 17)), max: Math.ceil(Math.max(hi + 2, 27)), ticks: { font: { size: 15, weight: '600' }, color: '#75718c', callback: (v) => fmt(v) }, grid: { color: 'rgba(0,0,0,.04)' }, border: { display: false } },
        },
      },
    });
    dessiner(graphImc);
  }

  $('#form-taille').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const brut = parseFloat(String($('#f-hauteur').value).replace(',', '.'));
    let n = nombre($('#f-hauteur').value);
    if (brut > 0 && brut < 3) n = Math.round(brut * 100); // 1,65 m → 165 cm
    if (n == null || Number.isNaN(n) || n < 100 || n > 230) { toast('Écrivez votre taille en centimètres, par exemple 165', true); return; }
    reglages.tailleCm = n;
    try { await stockage.enregistrerReglages(reglages); } catch (e) { toast("Oups, la taille n'a pas pu être enregistrée.", true); return; }
    changeTaille = false;
    toast('Taille enregistrée ✔');
    const page = $('#page-imc'); afficherImc(); rejouer(page);
  });
  $('#btn-taille').addEventListener('click', () => { changeTaille = true; afficherImc(); rejouer($('#page-imc')); });
  $('#btn-taille-annuler').addEventListener('click', () => { changeTaille = false; afficherImc(); rejouer($('#page-imc')); });

  document.querySelectorAll('#seg-type button').forEach((b) => b.addEventListener('click', () => {
    if (typeGraph === b.dataset.type) return;
    typeGraph = b.dataset.type;
    document.querySelectorAll('#seg-type button').forEach((x) => x.classList.toggle('actif', x === b));
    placerIndicateur($('.segment-fond'), b, 0);
    afficherStats(false);
  }));

  // ---------- Profil ----------
  const age = (iso) => {
    if (!iso) return null;
    const n = new Date(iso + 'T12:00:00'), a = new Date();
    let x = a.getFullYear() - n.getFullYear();
    if (a.getMonth() < n.getMonth() || (a.getMonth() === n.getMonth() && a.getDate() < n.getDate())) x--;
    return x >= 0 && x < 130 ? x : null;
  };
  let sexeChoisi = null;
  function majEntete() {
    const p = reglages.prenom;
    $('#avatar').textContent = p ? p.trim()[0].toUpperCase() : '♡';
  }
  function preparerProfil() {
    const r = reglages, creation = !r.prenom;
    $('#titre-profil').textContent = creation ? 'Créer mon profil' : 'Mon profil';
    $('#profil-bienvenue').hidden = !creation;
    $('#profil-resume').hidden = creation;
    $('#champ-poids-depart').hidden = !creation || donnees.some((e) => e.poids != null);
    $('#btn-profil-ok').textContent = creation ? '✔ Créer mon profil' : '✔ Enregistrer';
    $('#btn-profil-plus-tard').textContent = creation ? 'Plus tard' : 'Annuler';
    $('#pr-prenom').value = r.prenom || '';
    $('#pr-naissance').value = r.naissance || '';
    $('#pr-taille').value = r.tailleCm ? fmt(r.tailleCm) : '';
    $('#pr-objectif').value = r.objectif ? fmt(r.objectif) : '';
    $('#pr-poids').value = '';
    sexeChoisi = r.sexe || null;
    majSexe(); majAge();
    if (!creation) {
      $('#resume-avatar').textContent = r.prenom.trim()[0].toUpperCase();
      $('#resume-nom').textContent = r.prenom;
      const a = age(r.naissance);
      const pts = donnees.filter((e) => e.poids != null);
      const chips = [];
      if (a != null) chips.push(`🎂 ${a} ans`);
      if (r.tailleCm) chips.push(`📏 ${fmt(r.tailleCm)} cm`);
      if (pts.length) chips.push(`⚖️ ${fmt(pts[pts.length - 1].poids)} kg`);
      if (pts.length && r.tailleCm) chips.push(`IMC ${fmt(calcImc(pts[pts.length - 1].poids, r.tailleCm))}`);
      if (r.objectif) chips.push(`🎯 objectif ${fmt(r.objectif)} kg`);
      $('#resume-chips').innerHTML = chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('');
    }
  }
  function majSexe() { document.querySelectorAll('#pr-sexe button').forEach((b) => b.classList.toggle('actif', b.dataset.v === sexeChoisi)); }
  function majAge() { const a = age($('#pr-naissance').value); $('#pr-age').textContent = a != null ? `Vous avez ${a} ans.` : ''; }
  document.querySelectorAll('#pr-sexe button').forEach((b) => b.addEventListener('click', () => { sexeChoisi = sexeChoisi === b.dataset.v ? null : b.dataset.v; majSexe(); }));
  $('#pr-naissance').addEventListener('change', majAge);
  $('#btn-profil-plus-tard').addEventListener('click', () => allerA('accueil'));
  $('#btn-avatar').addEventListener('click', () => allerA('profil'));
  $('#btn-profil').addEventListener('click', () => allerA('profil'));

  $('#form-profil').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const prenom = $('#pr-prenom').value.trim();
    if (!prenom) { toast('Écrivez votre prénom.', true); $('#pr-prenom').focus(); return; }
    const naissance = $('#pr-naissance').value || null;
    if (naissance && age(naissance) == null) { toast('La date de naissance ne semble pas correcte.', true); return; }
    const brut = parseFloat(String($('#pr-taille').value).replace(',', '.'));
    let taille = nombre($('#pr-taille').value);
    if (brut > 0 && brut < 3) taille = Math.round(brut * 100);
    if (taille != null && (Number.isNaN(taille) || taille < 100 || taille > 230)) { toast('Écrivez votre taille en centimètres, par exemple 165', true); return; }
    const objectif = nombre($('#pr-objectif').value);
    if (Number.isNaN(objectif) || (objectif != null && (objectif < 25 || objectif > 300))) { toast("L'objectif doit être un poids en kg, par exemple 68", true); return; }
    const poids = $('#champ-poids-depart').hidden ? null : nombre($('#pr-poids').value);
    if (Number.isNaN(poids) || (poids != null && (poids < 25 || poids > 300))) { toast('Le poids doit être en kg, par exemple 72,5', true); return; }

    const creation = !reglages.prenom;
    reglages = { ...reglages, prenom, naissance, sexe: sexeChoisi, tailleCm: taille, objectif };
    try { await stockage.enregistrerReglages(reglages); } catch (e) { toast("Oups, le profil n'a pas pu être enregistré.", true); return; }
    if (poids != null) {
      const vide = {}; MESURES.forEach((m) => { vide[m.id] = null; });
      donnees.push({ ...vide, id: Date.now().toString(36), date: aujourdhui(), note: '', poids });
      await sauver();
    }
    majEntete();
    toast(creation ? `Bienvenue ${prenom} ! Profil créé ✔` : 'Profil enregistré ✔');
    allerA(creation ? 'accueil' : 'profil');
  });

  // ---------- Version web (iPad) : fonctionne hors ligne et garde les données ----------
  if (!window.stockage && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }

  // ---------- Accueil ----------
  const MOIS_COURTS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  function afficherAccueil() {
    const maintenant = new Date();
    const h = maintenant.getHours();
    $('#acc-date').textContent = maintenant.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
    $('#acc-bonjour').textContent = `${h < 18 ? 'Bonjour' : 'Bonsoir'}${reglages.prenom ? ' ' + reglages.prenom : ''} ${h < 18 ? '👋' : '🌙'}`;
    const vide = !donnees.length;
    $('#acc-vide').hidden = !vide; $('#acc-plein').hidden = vide;

    const moisCle = (d) => d.slice(0, 7);
    const ceMois = aujourdhui().slice(0, 7);
    const faitCeMois = donnees.some((e) => moisCle(e.date) === ceMois);
    const pts = donnees.filter((e) => e.poids != null);
    const dern = pts[pts.length - 1], prem = pts[0];
    const obj = reglages.objectif;
    let pct = null;
    if (obj && pts.length && prem.poids !== obj) pct = Math.max(0, Math.min(1, (prem.poids - dern.poids) / (prem.poids - obj)));

    const comp = [`<span class="compteur lavande">Mesures <b>${donnees.length}</b></span>`,
      `<span class="compteur noir">Ce mois-ci <b>${faitCeMois ? '✓' : '0'}</b></span>`];
    if (pct != null) comp.push(`<span class="compteur anis">Objectif <b>${Math.round(pct * 100)} %</b></span>`);
    if (pts.length && reglages.tailleCm) comp.push(`<span class="compteur gris">IMC <b>${fmt(calcImc(dern.poids, reglages.tailleCm))}</b></span>`);
    $('#acc-compteurs').innerHTML = comp.map((c, i) => c.replace('class="compteur', `style="animation-delay:${150 + i * 80}ms" class="compteur`)).join('');
    if (vide) return;

    // Poids
    if (dern) {
      compter($('#acc-poids'), dern.poids, (v) => fmt(arrondi(v)));
      $('#acc-quand').textContent = 'Dernière pesée : ' + fmtDate(dern.date, true);
      const d = arrondi(dern.poids - prem.poids);
      $('#acc-evol').textContent = pts.length > 1 ? `${signe(d)} kg depuis le début` : 'Première pesée 🎉';
    } else {
      $('#acc-poids').textContent = '—'; $('#acc-poids')._val = 0;
      $('#acc-quand').textContent = 'Pas encore de pesée'; $('#acc-evol').textContent = 'Ajoutez votre poids';
    }

    // Objectif
    $('#acc-objectif').hidden = pct == null;
    if (pct != null) {
      $('#acc-obj-titre').textContent = `Objectif ${fmt(obj)} kg`;
      compter($('#acc-obj-pct'), Math.round(pct * 100), (v) => Math.round(v) + ' %');
      const reste = arrondi(Math.abs(dern.poids - obj));
      $('#acc-obj-lib').textContent = pct >= 1 ? 'Objectif atteint 🎉' : `Encore ${fmt(reste)} kg`;
      const barre = $('#acc-obj-barre');
      barre.style.transition = 'none'; barre.style.width = '0%'; void barre.offsetWidth; barre.style.transition = '';
      requestAnimationFrame(() => { barre.style.width = Math.max(pct * 100, 30) + '%'; });
    }

    // Mesure du mois
    const nomMois = maintenant.toLocaleDateString('fr-FR', { month: 'long' });
    $('#acc-mois-titre').textContent = faitCeMois ? `C'est fait pour ${nomMois} !` : `Mesure du mois de ${nomMois}`;
    $('#acc-mois-lib').textContent = faitCeMois ? 'Bravo ✓' : 'À faire aujourd’hui';

    // IMC
    if (dern && reglages.tailleCm) {
      const imc = calcImc(dern.poids, reglages.tailleCm);
      compter($('#acc-imc'), imc, (v) => fmt(arrondi(v)));
      $('#acc-imc-cat').textContent = zone(imc).nom;
    } else { $('#acc-imc').textContent = '—'; $('#acc-imc')._val = 0; $('#acc-imc-cat').textContent = reglages.tailleCm ? 'Ajoutez votre poids' : 'Indiquez votre taille'; }

    // Mon année : les 12 derniers mois
    const faits = new Set(donnees.map((e) => moisCle(e.date)));
    let n = 0, html = '';
    for (let i = 11; i >= 0; i--) {
      const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
      const cle = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const fait = faits.has(cle); if (fait) n++;
      html += `<div class="${fait ? 'fait' : ''} ${i === 0 ? 'courant' : ''}" title="${d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}"><span style="animation-delay:${300 + (11 - i) * 45}ms">${MOIS_COURTS[d.getMonth()]}</span></div>`;
    }
    $('#acc-mois').innerHTML = html;
    $('#acc-annee-lib').textContent = `${n} mois sur 12`;
  }
  $('#page-accueil').addEventListener('click', (ev) => { const c = ev.target.closest('[data-aller]'); if (c) allerA(c.dataset.aller); });
  $('#page-accueil').addEventListener('keydown', (ev) => { const c = ev.target.closest('[data-aller]'); if (c && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); allerA(c.dataset.aller); } });
  $('#btn-plus-tete').addEventListener('click', () => { enEdition = null; allerA('saisie'); });

  // ---------- Démarrage ----------
  const h = new Date().getHours();
  construireChamps();
  Chart.defaults.font.family = 'Urbanist, "Segoe UI", sans-serif';
  Promise.all([stockage.chargerReglages().catch(() => ({})), stockage.charger()]).then(async ([r, d]) => {
    reglages = r && typeof r === 'object' ? r : {};
    majEntete();
    donnees = Array.isArray(d) ? d : [];
    donnees.forEach((e, i) => { if (!e.id) e.id = 'r' + i; });
    tri();
    try { await document.fonts.ready; } catch (e) { /* rien */ }
    allerA(!reglages.prenom && !donnees.length ? 'profil' : 'accueil');
  });
})();
