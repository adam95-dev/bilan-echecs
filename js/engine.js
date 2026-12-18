// Pilote de Stockfish (WebAssembly, dans un Web Worker) + analyse cloud Lichess.

export class Engine {
  constructor(url) {
    this.url = url;
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.mpv = 1;
    this.name = 'Stockfish 19';
  }

  _line(line) { for (const l of [...this.listeners]) l(line); }
  _wait(pred) {
    return new Promise(res => {
      const l = line => { if (pred(line)) { this.listeners.delete(l); res(line); } };
      this.listeners.add(l);
    });
  }
  send(cmd) { this.worker.postMessage(cmd); }

  init() {
    if (!this.readyP) {
      this.readyP = new Promise((resolve, reject) => {
        try {
          this.worker = new Worker(this.url);
        } catch (e) { reject(e); return; }
        this.worker.onmessage = e => this._line(typeof e.data === 'string' ? e.data : String(e.data));
        this.worker.onerror = e => reject(new Error('Impossible de démarrer Stockfish : ' + (e.message || 'erreur inconnue')));
        (async () => {
          const uciok = this._wait(l => l === 'uciok');
          this.send('uci');
          await uciok;
          this.send('setoption name Hash value 32');
          const ready = this._wait(l => l === 'readyok');
          this.send('isready');
          await ready;
          resolve();
        })();
      });
      this.readyP.catch(() => { this.readyP = null; });
    }
    return this.readyP;
  }

  newGame() {
    const run = async () => {
      await this.init();
      this.send('ucinewgame');
      const ready = this._wait(l => l === 'readyok');
      this.send('isready');
      await ready;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  // Lance une analyse. Renvoie { promise, cancel }.
  // promise -> { lines: [{uci, pv, cp|mate, depth}], depth }
  analyse(fen, { depth = 16, multipv = 1, movetime = 0, onInfo } = {}) {
    const job = { cancelled: false };
    const turn = fen.split(' ')[1];
    const run = async () => {
      await this.init();
      if (job.cancelled) return { lines: [], depth: 0, cancelled: true };
      this.busy = job;
      if (this.mpv !== multipv) { this.send(`setoption name MultiPV value ${multipv}`); this.mpv = multipv; }
      this.send('position fen ' + fen);
      const lines = [];
      let maxDepth = 0;
      const listener = l => {
        if (!l.startsWith('info ') || !l.includes(' pv ') || l.includes('bound')) return;
        const t = l.split(' ');
        const g = k => { const i = t.indexOf(k); return i >= 0 ? t[i + 1] : null; };
        const d = +g('depth');
        const k = +(g('multipv') || 1);
        const type = g('score');
        const si = t.indexOf('score');
        let v = +t[si + 2];
        if (turn === 'b') v = -v;
        const pv = t.slice(t.indexOf('pv') + 1);
        const line = { uci: pv[0], pv, depth: d };
        if (type === 'mate') line.mate = v; else line.cp = v;
        lines[k - 1] = line;
        if (k === 1) maxDepth = d;
        onInfo?.(lines.filter(Boolean), d);
      };
      this.listeners.add(listener);
      const done = this._wait(l => l.startsWith('bestmove'));
      this.send(`go depth ${depth}` + (movetime ? ` movetime ${movetime}` : ''));
      if (job.cancelled) this.send('stop');
      await done;
      this.listeners.delete(listener);
      this.busy = null;
      return { lines: lines.filter(Boolean), depth: maxDepth, cancelled: job.cancelled };
    };
    job.promise = this.queue.then(run, run);
    this.queue = job.promise.catch(() => {});
    job.cancel = () => {
      if (job.cancelled) return;
      job.cancelled = true;
      if (this.busy === job) this.send('stop');
    };
    return job;
  }
}

// Analyse cloud de Lichess : très rapide pour les positions connues (ouvertures).
export async function cloudEval(fen, multiPv = 2) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=${multiPv}`, { signal: ctl.signal });
    if (r.status === 404) return { miss: true };
    if (!r.ok) return { error: r.status };
    const j = await r.json();
    if (!j.pvs?.length) return { miss: true };
    return {
      depth: j.depth,
      lines: j.pvs.map(p => {
        const pv = p.moves.split(' ');
        const o = { uci: pv[0], pv, depth: j.depth };
        if (p.mate != null) o.mate = p.mate; else o.cp = p.cp;
        return o;
      }),
    };
  } catch {
    return { error: 'net' };
  } finally {
    clearTimeout(timer);
  }
}
