// Textes du coach : explications des coups et résumé de la partie (en français).
import { CLS, BAD } from './icons.js';
import { sanFr, PIECE, evalText, winFor, colorName } from './util.js';
import { pvToSan, boardOf, hanging, threats, material, sqName } from './analysis.js';
import { Chess } from './chess.js';

export const moveNo = (ply, color) => `${Math.ceil(ply / 2)}${color === 'w' ? '.' : '...'}`;

function sideWord(color, userColor) {
  if (!userColor) return colorName(color) === 'Blancs' ? 'Les Blancs' : 'Les Noirs';
  return color === userColor ? 'Vous' : "L'adversaire";
}
function standing(w, color, userColor) {
  const who = sideWord(color, userColor);
  const you = who === 'Vous';
  const plural = who.startsWith('Les');
  const etre = you ? 'êtes' : plural ? 'sont' : 'est';
  const avoir = you ? 'avez' : plural ? 'ont' : 'a';
  if (w >= 90) return `${who} ${etre} en position gagnante.`;
  if (w >= 70) return `${who} ${avoir} un net avantage.`;
  if (w >= 57) return `${who} ${avoir} un léger avantage.`;
  if (w > 43) return 'La position est équilibrée.';
  if (w > 30) return `${who} ${etre} un peu moins bien.`;
  if (w > 10) return `${who} ${etre} en difficulté.`;
  return `${who} ${etre} en position perdante.`;
}

function describe(m, ply) {
  if (m.san.includes('#')) return 'Échec et mat !';
  if (m.flags.includes('k')) return 'Ce coup met le roi à l’abri grâce au petit roque.';
  if (m.flags.includes('q')) return 'Ce coup met le roi à l’abri grâce au grand roque.';
  const check = m.san.includes('+');
  if (m.captured) return `Ce coup prend ${PIECE[m.captured].le} en ${m.to}${check ? ', et met le roi adverse en échec' : ''}.`;
  if (m.promotion) return `Le pion est promu en ${PIECE[m.promotion].nom}${check ? ' avec échec' : ''}.`;
  if (check) return 'Ce coup met le roi adverse en échec.';
  const back = m.color === 'w' ? '1' : '8';
  if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === back && ply <= 24) return `Ce coup développe ${PIECE[m.piece].le} en ${m.to}.`;
  if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5', 'c4', 'c5'].includes(m.to) && ply <= 16) return 'Ce coup prend de l’espace au centre.';
  return null;
}

function lostText(n) {
  if (n >= 8) return 'la dame';
  if (n >= 5) return 'une tour';
  if (n >= 3) return 'une pièce';
  if (n === 2) return 'la qualité';
  return 'du matériel';
}

// Explication complète d'un coup du bilan.
export function explainMove(r, positions, userColor) {
  const m = r.move, c = m.color, i = r.ply;
  const P = positions[i - 1], A = positions[i];
  const meta = CLS[r.cls];
  const title = `${moveNo(i, c)} ${sanFr(m.san)} ${meta.phrase}`;
  const sub = userColor ? (c === userColor ? 'Votre coup' : 'Coup de l’adversaire') : `Coup des ${colorName(c)}`;
  const paras = [];
  const bad = BAD.has(r.cls);
  const d = describe(m, i);
  const youMove = userColor && c === userColor;

  if (r.cls === 'book') paras.push('Coup connu de la théorie des ouvertures.');
  if (r.cls === 'forced') paras.push('C’était le seul coup légal.');
  if (r.cls === 'brilliant' && r.sac) {
    const fem = 'rq'.includes(r.sac.piece);
    if (r.sac.taken) paras.push(`Un sacrifice brillant : ${PIECE[r.sac.piece].le} est sacrifié${fem ? 'e' : ''}, et la suite montre que ça vaut largement le matériel donné.`);
    else paras.push(`Un sacrifice brillant : ${PIECE[r.sac.piece].le} en ${r.sac.sq} est offert${fem ? 'e' : ''}, mais ${fem ? 'la' : 'le'} prendre coûterait cher à l’adversaire.`);
  }
  if (r.cls === 'great') {
    if (r.punish && r.wA >= 60) paras.push('C’était le seul bon coup : il punit l’erreur de l’adversaire. Les autres coups laissaient filer l’avantage.');
    else if (r.wA >= 60) paras.push('C’était le seul bon coup ! Les autres coups laissaient filer l’avantage.');
    else paras.push('C’était le seul bon coup ! Les autres coups compromettaient nettement la position.');
  }
  if (d && r.cls !== 'book') paras.push(d);

  const evA = A.ev;
  const mateFor = ev => ev?.mate != null && (c === 'w' ? ev.mate > 0 : ev.mate < 0);
  const mateAgainst = ev => ev?.mate != null && (c === 'w' ? ev.mate < 0 : ev.mate > 0);

  if (!evA.term) {
    if (mateFor(evA)) paras.push(`Il mène à un mat en ${Math.abs(evA.mate)} si l’adversaire ne trouve rien de mieux.`);
    else if (mateAgainst(evA)) {
      const n = Math.abs(evA.mate);
      if (bad) paras.push(`Ce coup permet à l’adversaire de mater en ${n}.`);
      else paras.push(userColor && c !== userColor ? `Vous avez maintenant un mat en ${n}.` : `L’adversaire a un mat en ${n}.`);
    }
  }

  // menaces créées par un bon coup
  if (!bad && !evA.term && !m.san.includes('#')) {
    const t = threats(boardOf(m.after), c);
    if (t.gain >= 2) {
      const p = boardOf(m.after)[t.sq];
      paras.push(`Il attaque ${PIECE[p.t].le} en ${sqName(t.sq)}.`);
    }
  }

  let line = null, alt = null;
  if (bad) {
    let lost = 0;
    if (A.lines[0] && !mateAgainst(evA)) {
      const seq = pvToSan(m.after, A.lines[0].pv, 4);
      if (seq.length) lost = material(m.before, c) - material(seq[seq.length - 1].after, c);
    }
    if (lost >= 2) {
      const reply = pvToSan(m.after, A.lines[0].pv, 1)[0];
      const trade = reply?.captured && m.captured && reply.to === m.to && PIECE[m.captured].val >= PIECE[m.piece].val;
      if (reply?.captured && !trade) {
        const p = PIECE[reply.captured];
        paras.push(`L’adversaire peut maintenant prendre ${youMove ? p.votre : p.le} en ${reply.to} avec ${sanFr(reply.san)}.`);
      } else {
        const h = hanging(boardOf(m.after), c);
        if (h.gain >= 2) {
          const p = boardOf(m.after)[h.sq];
          paras.push(`${youMove ? 'Votre' : 'Le'} ${PIECE[p.t].nom} en ${sqName(h.sq)} n’est plus assez protégé${p.t === 'r' || p.t === 'q' ? 'e' : ''}.`);
        }
      }
      const who = youMove ? 'vous perdez' : userColor ? 'l’adversaire perd' : `les ${colorName(c)} perdent`;
      paras.push(`Dans la meilleure suite, ${who} ${lostText(lost)}.`);
    } else if (!mateAgainst(evA) && !evA.term) {
      paras.push(standing(winFor(evA, c), c, userColor));
    }
    if (r.best) {
      const bm = pvToSan(m.before, [r.best.uci], 1)[0];
      if (bm) {
        let why = '';
        if (r.best.mate != null && mateFor(r.evBefore)) why = `, qui menait à un mat en ${Math.abs(r.best.mate)}`;
        else if (bm.captured) why = `, qui prenait ${PIECE[bm.captured].le} en ${bm.to}`;
        paras.push(`Le meilleur coup était ${sanFr(bm.san)}${why}.`);
      }
    }
    if (r.cls === 'miss') paras.push(mateFor(r.evBefore) ? 'Vous aviez un mat forcé : une belle occasion manquée !' : r.punish ? 'Il y avait mieux à faire pour profiter de l’erreur adverse.' : 'Vous aviez l’avantage, mais vous avez laissé passer un coup bien plus fort.');
    if (P.lines[0]) alt = { label: 'Meilleur coup', fromPly: i - 1, pv: P.lines[0].pv };
    if (A.lines[0]) line = { label: 'Réfutation', fromPly: i, pv: A.lines[0].pv };
  } else if (!evA.term && r.cls !== 'book') {
    if (!mateFor(evA) && !mateAgainst(evA)) paras.push(standing(winFor(evA, c), c, userColor));
    if (A.lines[0]) {
      const winning = mateFor(evA) || r.wA >= 80;
      line = { label: winning ? 'Suite gagnante' : 'Suite principale', fromPly: i, pv: A.lines[0].pv };
      if (r.cls !== 'best' && r.cls !== 'brilliant' && r.cls !== 'great' && r.cls !== 'forced' && P.lines[0]) alt = { label: 'Meilleur coup', fromPly: i - 1, pv: P.lines[0].pv };
    }
  }

  const src = A.src === 'c' ? `Analyse cloud de Lichess (Stockfish, profondeur ${A.depth})` : A.src === 't' ? 'Position finale' : `Stockfish 19, profondeur ${A.depth}`;
  return { title, sub, paras, line, alt, evalLabel: evalText(evA), src };
}

export function lineText(fen, fromPly, pv, max = 8) {
  const mv = pvToSan(fen, pv, max);
  return mv.map((m, k) => {
    const ply = fromPly + k + 1;
    const num = m.color === 'w' ? `${Math.ceil(ply / 2)}. ` : k === 0 ? `${Math.ceil(ply / 2)}... ` : '';
    return num + sanFr(m.san);
  }).join(' ');
}

// Résumé du coach pour l'écran « Bilan ».
export function summaryText(review, game, userColor) {
  const { moves, phases } = review;
  const me = userColor || 'w';
  const result = game.result;
  const won = (result === '1-0' && me === 'w') || (result === '0-1' && me === 'b');
  const lost = (result === '1-0' && me === 'b') || (result === '0-1' && me === 'w');
  const parts = [];
  const myWorst = moves.filter(x => x.move.color === me && BAD.has(x.cls)).sort((a, b) => b.loss - a.loss)[0];
  const oppWorst = moves.filter(x => x.move.color !== me && BAD.has(x.cls)).sort((a, b) => b.loss - a.loss)[0];
  const brill = moves.find(x => x.move.color === me && x.cls === 'brilliant') || moves.find(x => x.move.color === me && x.cls === 'great');
  if (!userColor) parts.push('Voici le bilan de cette partie.');
  else if (won) parts.push(oppWorst && oppWorst.loss >= 20 ? `Belle victoire ! Votre adversaire a craqué avec ${moveNo(oppWorst.ply, oppWorst.move.color)} ${sanFr(oppWorst.move.san)}, et vous en avez profité.` : 'Belle victoire, bien maîtrisée !');
  else if (lost) parts.push(myWorst ? `La partie a basculé sur ${moveNo(myWorst.ply, myWorst.move.color)} ${sanFr(myWorst.move.san)} (${CLS[myWorst.cls].label.toLowerCase()}).` : 'Votre adversaire a été plus précis aujourd’hui.');
  else if (result === '1/2-1/2') parts.push('Partie nulle : chaque camp a eu ses chances.');
  if (brill && userColor) parts.push(`Bravo pour ${moveNo(brill.ply, brill.move.color)} ${sanFr(brill.move.san)}, ${CLS[brill.cls].label.toLowerCase()} !`);
  const ph = phases[me] || {};
  const rank = { best: 0, excellent: 1, good: 2, inaccuracy: 3, mistake: 4, blunder: 5 };
  const worst = Object.entries(ph).sort((a, b) => rank[b[1]] - rank[a[1]])[0];
  const NAMES = { opening: 'L’ouverture', middlegame: 'Le milieu de jeu', endgame: 'La finale' };
  if (worst && rank[worst[1]] >= 3) parts.push(`${NAMES[worst[0]]} a été la phase la plus difficile : révisons-la ensemble pour faire mieux la prochaine fois.`);
  else if (userColor) parts.push('Révisons les moments clés pour comprendre ce qui a fait la différence.');
  return parts.join(' ');
}

// Question prête à coller dans Claude.
export function claudePrompt({ game, parsed, r, positions, userColor, opening }) {
  const m = r.move, i = r.ply;
  const P = positions[i - 1], A = positions[i];
  const ch = new Chess(parsed.startFen);
  const sans = [];
  parsed.moves.slice(0, i).forEach((x, k) => { sans.push((k % 2 === 0 ? `${k / 2 + 1}. ` : '') + x.san); ch.move(x.san); });
  const bestSan = r.best ? pvToSan(m.before, [r.best.uci], 1)[0]?.san : null;
  const bestLine = P.lines[0] ? lineText(m.before, i - 1, P.lines[0].pv, 8) : '';
  const after = A.lines[0] ? lineText(m.after, i, A.lines[0].pv, 6) : '';
  const me = userColor ? (m.color === userColor ? 'moi' : 'mon adversaire') : `les ${colorName(m.color)}`;
  return [
    'Tu es un coach d’échecs bienveillant. Explique-moi en français, simplement, ce coup de ma partie.',
    '',
    `Partie : ${game.white.name} (${game.white.rating ?? '?'}) – ${game.black.name} (${game.black.rating ?? '?'})${opening ? `, ouverture : ${opening}` : ''}.`,
    userColor ? `Je joue les ${colorName(userColor)}.` : null,
    `Coups joués : ${sans.join(' ')}`,
    `Position avant le coup (FEN) : ${m.before}`,
    `Coup joué par ${me} : ${moveNo(i, m.color)} ${m.san} — classé « ${CLS[r.cls].label} » par Stockfish.`,
    `Évaluation avant : ${evalText(r.evBefore)} ; après : ${evalText(A.ev)} (point de vue des Blancs).`,
    bestSan ? `Meilleur coup selon Stockfish : ${bestSan} (suite : ${bestLine}).` : null,
    after ? `Suite principale après le coup joué : ${after}.` : null,
    '',
    'Questions : pourquoi ce coup est-il classé ainsi ? Quelle idée aurait dû me guider ? Quel plan suivre dans ce type de position ?',
  ].filter(x => x != null).join('\n');
}
