// Écran « Joueurs » : mes comptes, recherche, historique des joueurs cherchés, sauvegarde.
import { esc, toast } from './util.js';
import { clsIcon } from './icons.js';
import { mem, savePlayer, deletePlayer, exportBlob, importFile, usageMb } from './db.js';
import { brillOfSum } from './summary.js';

export const myAccounts = () => [...mem.players.values()].filter(p => p.mine).sort((a, b) => a.u.localeCompare(b.u));

const ago = t => {
  if (!t) return '';
  const d = Math.floor((Date.now() - t) / 86400000);
  if (d <= 0) return 'aujourd’hui';
  if (d === 1) return 'hier';
  if (d < 7) return `il y a ${d} j`;
  if (d < 30) return `il y a ${Math.floor(d / 7)} sem.`;
  return `il y a ${Math.floor(d / 30)} mois`;
};
const RT = [['rapid', 'Rapide'], ['blitz', 'Blitz'], ['bullet', 'Bullet']];
const ratingsText = p => RT.filter(([k]) => p.ratings?.[k]).map(([k, l]) => `${l} ${p.ratings[k]}${p.best?.[k]?.r > p.ratings[k] ? ` (record ${p.best[k].r})` : ''}`).join(' · ');

// parties analysées et coups brillants d'un pseudo, d'après les résumés enregistrés
function analysedOf(u) {
  let n = 0, br = 0, gr = 0;
  for (const s of mem.sums.values()) {
    if (!s.meta) continue;
    const c = s.meta.w.n?.toLowerCase() === u ? 'w' : s.meta.b.n?.toLowerCase() === u ? 'b' : null;
    if (!c) continue;
    n++; br += brillOfSum(s, c); gr += s.counts?.[c]?.great || 0;
  }
  return { n, br, gr };
}

const avatar = (p, cls = '') => (p.avatar ? `<img class="pava ${cls}" src="${esc(p.avatar)}" alt="">` : `<span class="pava ini ${cls}">${esc((p.name || p.u)[0].toUpperCase())}</span>`);

export async function renderPlayersView(el, { onOpen, onSearch, current }) {
  const mine = myAccounts();
  const others = [...mem.players.values()].filter(p => !p.mine).sort((a, b) => (b.fav - a.fav) || (b.lastSeen || 0) - (a.lastSeen || 0));
  let me = '';
  if (mine.length) {
    const tot = mine.reduce((acc, p) => { const a = analysedOf(p.u); acc.n += a.n; acc.br += a.br; acc.gr += a.gr; return acc; }, { n: 0, br: 0, gr: 0 });
    me = `<div class="pcard me${current === 'me' ? ' cur' : ''}">
      <button class="pmain" data-open="me">
        <span class="pavas">${mine.map(p => avatar(p)).join('')}</span>
        <span class="pinfo"><b>${mine.length > 1 ? 'Moi' : esc(mine[0].name)}</b>
          ${mine.map(p => `<span class="sub">${esc(p.name)}${ratingsText(p) ? ' · ' + esc(ratingsText(p)) : ''}</span>`).join('')}
          <span class="pills">${tot.br ? `<span class="pill">${clsIcon('brilliant', 16)}${tot.br} brillant${tot.br > 1 ? 's' : ''}</span>` : ''}${tot.gr ? `<span class="pill">${clsIcon('great', 16)}${tot.gr} très bon${tot.gr > 1 ? 's' : ''}</span>` : ''}</span>
          <span class="sub">${tot.n} partie${tot.n > 1 ? 's' : ''} analysée${tot.n > 1 ? 's' : ''}</span></span>
      </button>
      <div class="pacts">
        <button class="btn green small" data-open="me">Mes parties</button>
        <button class="btn dark small" data-open="me" data-tab="stats">Mes stats</button>
      </div>
      <p class="muted small">${mine.map(p => `<button class="linkish" data-unmine="${esc(p.u)}">Retirer ${esc(p.name)} de mes comptes</button>`).join(' · ')}</p>
    </div>`;
  } else {
    me = `<div class="pcard empty"><p><b>Ajoute ton compte Chess.com</b> : coche « C’est mon compte » en le cherchant ci-dessus. Tu peux en ajouter plusieurs, leurs parties seront réunies.</p></div>`;
  }
  const row = p => {
    const a = analysedOf(p.u);
    return `<li class="prow${current === p.u ? ' cur' : ''}">
      <button class="pmain" data-open="${esc(p.u)}">${avatar(p, 's')}
        <span class="pinfo"><b>${esc(p.name)}</b><span class="sub">${[ratingsText(p), a.n ? `${a.n} analysée${a.n > 1 ? 's' : ''}` : 'aucune analyse', ago(p.lastSeen)].filter(Boolean).map(esc).join(' · ')}</span></span>
      </button>
      <button class="icon-btn star${p.fav ? ' on' : ''}" data-fav="${esc(p.u)}" aria-label="${p.fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${!!p.fav}">${p.fav ? '★' : '☆'}</button>
      <button class="icon-btn" data-mine="${esc(p.u)}" aria-label="C’est mon compte" title="C’est mon compte">👤</button>
      <button class="icon-btn" data-del="${esc(p.u)}" aria-label="Supprimer de l’historique">×</button>
    </li>`;
  };
  const nAn = mem.analysed.size;
  el.innerHTML = `<div class="pview">
    <form class="psearch" id="psearch" autocomplete="on">
      <label class="sr" for="pInput">Pseudo Chess.com</label>
      <input id="pInput" name="username" placeholder="Pseudo Chess.com" autocomplete="username" autocapitalize="off" spellcheck="false" enterkeyhint="go">
      <button class="btn blue" type="submit">Ouvrir</button>
      <label class="pmine"><input type="checkbox" id="pMine"${mine.length ? '' : ' checked'}> C’est mon compte</label>
    </form>
    <h3 class="psec">${mine.length > 1 ? 'Mes comptes' : 'Mon compte'}</h3>
    ${me}
    ${others.length ? `<h3 class="psec">Joueurs cherchés</h3><ul class="plist">${others.map(row).join('')}</ul>` : ''}
    <h3 class="psec">Sauvegarde</h3>
    <div class="pcard save">
      <p><b>Sur cet appareil</b> : ${nAn} partie${nAn > 1 ? 's' : ''} analysée${nAn > 1 ? 's' : ''}<span id="usage"></span>. Rien n’est envoyé en ligne.</p>
      <div class="pacts"><button class="btn dark small" data-export>Exporter</button><label class="btn dark small">Importer<input type="file" id="importFile" accept=".gz,.json,application/json,application/gzip" hidden></label></div>
      <p class="muted small">Exporte de temps en temps : le fichier sert de copie de secours, et à retrouver tes analyses sur un autre appareil (téléphone ↔ ordinateur).</p>
    </div>
  </div>`;
  usageMb().then(mb => { const u = el.querySelector('#usage'); if (u && mb) u.textContent = ` · ${mb < 1 ? '<1' : Math.round(mb)} Mo`; });

  el.querySelector('#psearch').addEventListener('submit', async e => {
    e.preventDefault();
    const input = el.querySelector('#pInput');
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    const btn = el.querySelector('#psearch button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Recherche…';
    const ok = await onSearch(name, el.querySelector('#pMine').checked);
    btn.disabled = false; btn.textContent = 'Ouvrir';
    if (!ok) input.select();
  });
  el.onclick = async e => {
    const t = e.target.closest('[data-open],[data-fav],[data-del],[data-mine],[data-unmine],[data-export]');
    if (!t) return;
    const d = t.dataset;
    if (d.open) { onOpen(d.open, d.tab); return; }
    if (d.fav) { const p = mem.players.get(d.fav); await savePlayer({ u: p.u, fav: !p.fav }); }
    if (d.mine) { await savePlayer({ u: d.mine, mine: true, fav: false }); toast(`${mem.players.get(d.mine).name} ajouté à tes comptes.`); }
    if (d.unmine) await savePlayer({ u: d.unmine, mine: false });
    if (d.del) { const p = mem.players.get(d.del); await deletePlayer(d.del); toast(`${p?.name || d.del} retiré de l’historique (ses analyses restent).`); }
    if (d.export !== undefined) {
      t.disabled = true;
      try {
        const { blob, ext } = await exportBlob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `bilan-echecs-sauvegarde-${new Date().toISOString().slice(0, 10)}.${ext}`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } catch (err) { toast('Export impossible : ' + (err.message || err)); }
      t.disabled = false;
      return;
    }
    renderPlayersView(el, { onOpen, current });
  };
  el.querySelector('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const n = await importFile(f);
      toast(n.analyses + n.sums + n.players ? `Sauvegarde importée : ${n.analyses} analyse${n.analyses > 1 ? 's' : ''}, ${n.players} joueur${n.players > 1 ? 's' : ''}.` : 'Rien de nouveau : cet appareil a déjà tout ce que contient la sauvegarde.', 5000);
      renderPlayersView(el, { onOpen, current });
    } catch (err) { toast(err.message || String(err), 5000); }
  });
}
