/* 画面に依存しない処理。ピンインと声調の線、復習の間隔、発音の照合、クイズ、記録の統合。
   ブラウザでは window.Core、Node では globalThis.Core として使う。 */
(function (root) {
  'use strict';

  // ---------- 日付(すべて端末の現地日付。文字列 YYYY-MM-DD) ----------
  const p2 = n => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
  const jaDate = s => { const d = toDate(s); return `${d.getMonth() + 1}月${d.getDate()}日`; };

  // ---------- ピンイン ----------
  const MARK = {};
  ['āáǎà', 'ēéěè', 'īíǐì', 'ōóǒò', 'ūúǔù', 'ǖǘǚǜ'].forEach((g, i) =>
    [...g].forEach((c, t) => { MARK[c] = ['aeiouü'[i], t + 1]; }));
  function syl(s) {
    let base = '', tone = 0;
    for (const c of s) if (MARK[c]) { base += MARK[c][0]; tone = MARK[c][1]; } else base += c;
    return { base, tone };
  }
  // 声調を付け替える(クイズの選択肢を作る)
  function retone(s, tone) {
    const { base } = syl(s);
    if (!tone) return base;
    let at = base.indexOf('a');
    if (at < 0) at = base.indexOf('e');
    if (at < 0 && base.includes('ou')) at = base.indexOf('o');
    if (at < 0) for (let i = base.length - 1; i >= 0; i--) if ('iouü'.includes(base[i])) { at = i; break; }
    if (at < 0) return base;
    const row = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' }[base[at]];
    return base.slice(0, at) + row[tone - 1] + base.slice(at + 1);
  }
  const isHan = c => c >= '\u4e00' && c <= '\u9fff';
  const plain = w => w.map(t => typeof t === 'string' ? t : t[0]).join('');

  /* 語の並び w を1字ずつにほどく。
     {c 字, s ピンイン, b 母音子音, t 声調, k 何番目の語か, p 句読点か, latin 英字か, r 儿化か} */
  function units(w) {
    const out = [];
    w.forEach((x, k) => {
      if (typeof x === 'string') { out.push({ c: x, p: true, k }); return; }
      if (!isHan(x[0][0])) { out.push({ c: x[0], s: '', k, latin: true }); return; }
      const ss = x[1].split(' ');
      [...x[0]].forEach((c, i) => {
        const s = ss[i] || '', y = syl(s);
        out.push(s === 'r' ? { c, s, k, r: true } : { c, s, b: y.base, t: y.tone, k });
      });
    });
    return out;
  }

  /* 実際に話すときの音の高さ(5が高い、1が低い)。
     第3声の連続は前が第2声に、文の途中の第3声は低いまま、軽声の高さは直前の声調で決まる。 */
  const PAIR2 = new Set(['想想', '走走', '等等', '洗洗', '找找', '写写', '哪里', '小姐', '想一想']);
  function pitch(us) {
    const res = us.map(() => null);
    let g = [];
    const flush = () => {
      const t = g.map(i => us[i].t);
      for (let i = g.length - 2; i >= 0; i--) {
        if (t[i] !== 3) continue;
        if (t[i + 1] === 3 || (t[i + 1] === 0 && PAIR2.has(us[g[i]].c + us[g[i + 1]].c))) t[i] = 2;
      }
      let last = 0, low = 3;
      g.forEach((ui, i) => {
        const end = i === g.length - 1, nx = t[i + 1];
        let v;
        if (t[i] === 1) v = [5, 5];
        else if (t[i] === 2) v = [3, 5];
        else if (t[i] === 3) v = end ? [2, 1, 4] : [2, 1];
        else if (t[i] === 4) v = nx === 4 ? [5, 3] : [5, 1];
        else { low = last === 0 && i > 0 ? Math.max(1, low - 1) : { 0: 3, 1: 2, 2: 3, 3: 4, 4: 1 }[last]; v = [low]; }
        last = t[i];
        res[ui] = v;
      });
      g = [];
    };
    us.forEach((u, i) => { if (u.p) flush(); else if (!u.latin && !u.r) g.push(i); });
    flush();
    return res;
  }
  // 高さの並びを、幅40・高さ30の枠に描く線にする
  const Y = l => +(4 + (5 - l) * 5.5).toFixed(1);
  function curve(v) {
    if (!v) return '';
    if (v.length === 1) return `M17 ${Y(v[0])}H23`;
    if (v.length === 3) return `M6 ${Y(2)}Q11 ${Y(1)} 18 ${Y(1)}T34 ${Y(4)}`;
    const [a, b] = v;
    if (a === b) return `M5 ${Y(a)}H35`;
    if (b > a) return `M6 ${Y(a)}Q22 ${Y(a)} 34 ${Y(b)}`;
    if (a === 2) return `M6 ${Y(2)}Q12 ${Y(1)} 34 ${Y(1)}`;
    return `M6 ${Y(a)}Q22 ${Y(a - 0.4)} 34 ${Y(b)}`;
  }

  // ---------- 復習の間隔 ----------
  const GAP = [1, 1, 3, 7, 14, 30, 60]; // 段階ごとの次回までの日数
  const newCard = (today, now) => ({ l: 1, d: addDays(today, 1), n: 1, x: 0, t: now });
  // g: 0 出てこない / 1 あやふや / 2 言えた
  function grade(card, g, today, now) {
    const c = Object.assign({ l: 1, n: 0, x: 0 }, card);
    c.n++; c.t = now;
    if (g === 2) { c.l = Math.min(GAP.length - 1, c.l + 1); c.d = addDays(today, GAP[c.l]); }
    else if (g === 1) c.d = addDays(today, Math.max(1, Math.ceil(GAP[c.l] / 2)));
    else { c.x++; c.l = Math.max(1, c.l - 2); c.d = addDays(today, 1); }
    return c;
  }
  const due = (cards, today) => Object.keys(cards)
    .filter(id => cards[id].d && cards[id].d <= today)
    .sort((a, b) => cards[a].d < cards[b].d ? -1 : cards[a].d > cards[b].d ? 1 : cards[a].l - cards[b].l || idNum(a) - idNum(b));
  const idNum = id => { const [d, i] = id.split('.').map(Number); return d * 10 + i; };
  const weak = c => !!c && c.x > 0 && c.l < 4;

  // ---------- 発音の照合 ----------
  const DIG = '零一二三四五六七八九';
  function num(n) { // 0〜99999999 を漢数字に
    n = Math.floor(n);
    if (n < 10) return DIG[n];
    if (n < 20) return '十' + (n % 10 ? DIG[n % 10] : '');
    let s = '';
    const part = (v, u) => { const q = Math.floor(n / v); if (q) { s += num(q) + u; n %= v; if (n && n < v / 10) s += '零'; } };
    part(10000, '万'); part(1000, '千'); part(100, '百');
    if (n >= 10) { s += DIG[Math.floor(n / 10)] + '十'; n %= 10; }
    if (n) s += DIG[n];
    return s;
  }
  const digits = s => [...s].map(d => DIG[+d]).join('');
  // 音声認識の文字列を、比べやすい字の並びにする(数字の読み方は2通り試す)
  function readings(text) {
    const t = String(text).normalize('NFKC').replace(/(\d{1,2}):(\d{2})/g, (_, h, m) =>
      num(+h) + '点' + (m === '00' ? '' : m === '30' ? '半' : num(+m) + '分')).replace(/(\d),(?=\d{3})/g, '$1');
    const a = t.replace(/\d+/g, m => m.length > 8 ? digits(m) : num(+m)), b = t.replace(/\d+/g, digits);
    return a === b ? [a] : [a, b];
  }
  const SAME = { 她: '他', 它: '他', 牠: '他', 妳: '你', 两: '二', 〇: '零', 幺: '一', 兩: '二' };
  function atoms(s) { // 漢字は1字、英字はひとまとまり
    const out = [];
    for (const m of s.toLowerCase().replace(/[-\s]/g, '').matchAll(/[a-z]+|[\u4e00-\u9fff〇]/g)) out.push(SAME[m[0]] || m[0]);
    return out;
  }
  // read(字) → ["shi4", ...] の形の読み
  function judge(w, heard, read) {
    const us = units(w), tg = [];
    us.forEach((u, i) => { if (!u.p && !u.r) tg.push({ i, c: SAME[u.c] || u.c.toLowerCase().replace(/-/g, ''), b: u.b, t: u.t, free: u.c === '不' || u.c === '一' }); });
    let best = { ratio: 0, marks: us.map(() => null), heard: '' };
    for (const raw of heard) for (const v of readings(raw)) {
      const h = atoms(v).filter((c, i, a) => c !== '儿' || tg.some(x => x.c === '儿') || i === 0);
      const n = tg.length, m = h.length, S = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
      const sc = (x, c) => {
        if (x.c === c) return 2;
        if (!x.b) return 0;
        const rs = read(c) || [];
        if (rs.some(r => r.slice(0, -1) === x.b && (x.free || x.t === 0 || +r.slice(-1) === x.t))) return 2;
        return rs.some(r => r.slice(0, -1) === x.b) ? 1 : 0;
      };
      for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
        S[i][j] = Math.max(S[i - 1][j], S[i][j - 1], S[i - 1][j - 1] + sc(tg[i - 1], h[j - 1]));
      const marks = us.map(() => null);
      tg.forEach(x => { marks[x.i] = 0; });
      for (let i = n, j = m; i > 0 && j > 0;) {
        const k = sc(tg[i - 1], h[j - 1]);
        if (k && S[i][j] === S[i - 1][j - 1] + k) { marks[tg[i - 1].i] = k; i--; j--; }
        else if (S[i][j] === S[i - 1][j]) i--; else j--;
      }
      const ok = tg.filter(x => marks[x.i] === 2).length, near = tg.filter(x => marks[x.i] === 1).length;
      const extra = Math.max(0, m - n - 2); // 余計な語が多いときは少し下げる
      const ratio = n ? Math.max(0, (ok + near * 0.6) / n - extra * 0.05) : 0;
      if (ratio > best.ratio || !best.heard) best = { ratio, marks, heard: String(raw) };
    }
    us.forEach((u, i) => { if (u.r && i > 0) best.marks[i] = best.marks[i - 1]; });
    return best;
  }

  // ---------- クイズ ----------
  function rng(seed) { // 同じ種なら同じ並びになる乱数
    let a = seed >>> 0;
    return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function shuffle(a, r) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const key = s => s.replace(/[\s。、？！?!,.「」（）()・…〜～]/g, '');
  function alike(a, b) { // 2字ずつの重なりで似ている度合いを見る
    a = key(a); b = key(b);
    if (a === b || a.includes(b) || b.includes(a)) return true;
    const g = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const x = g(a), y = g(b); let c = 0;
    for (const [k, v] of x) c += Math.min(v, y.get(k) || 0);
    return 2 * c / Math.max(1, a.length + b.length - 2) > 0.55;
  }
  const TIME = new Set('今天 明天 昨天 后天 周末 最近 现在 刚才 每天 晚上 早上 下次 今年 明年 去年 下个月 上午 下午 有时候 平时'.split(' '));
  const WHO = new Set('我 你 您 他 她 我们 你们 他们 咱们 大家'.split(' '));
  // 時間の語と主語は入れ替えても正しいので、両方を正解にする
  function orders(ts) {
    const out = [ts.join('|')];
    for (let i = 0; i < ts.length - 1; i++)
      if ((TIME.has(ts[i]) && WHO.has(ts[i + 1])) || (WHO.has(ts[i]) && TIME.has(ts[i + 1]))) {
        const s = ts.slice(); [s[i], s[i + 1]] = [s[i + 1], s[i]]; out.push(s.join('|'));
      }
    return out;
  }
  const words = w => w.filter(t => typeof t !== 'string');
  function buildQuiz(L, day, seed, opt = {}) {
    const r = rng(seed), audio = opt.audio !== false, d = L[day - 1], qs = [];
    const all = [];
    for (let k = Math.max(0, day - 8); k < day; k++) L[k].phrases.forEach((p, i) => all.push({ p, id: `${k + 1}.${i}` }));
    if (all.length < 12) for (let k = day; k < Math.min(L.length, day + 2); k++) L[k].phrases.forEach((p, i) => all.push({ p, id: `${k + 1}.${i}`, ahead: true }));
    // まぎらわしすぎない別のフレーズを3つ選ぶ
    const others = (p, f) => {
      const pick = [];
      for (const x of [...shuffle(all.filter(x => !x.ahead), r), ...shuffle(all.filter(x => x.ahead), r)]) {
        if (pick.length === 3) break;
        if (x.p === p || alike(x.p.ja, p.ja) || pick.some(y => alike(y.ja, x.p.ja))) continue;
        if (f === 'zh' && plain(x.p.w) === plain(p.w)) continue;
        pick.push(x.p);
      }
      return pick;
    };
    const choice = (kind, p, id) => {
      const o = shuffle([p, ...others(p, kind === 'listen' ? 'ja' : 'zh')], r);
      return { kind, id, zh: plain(p.w), opts: o.map(x => kind === 'listen' ? x.ja : x.w), ans: o.indexOf(p) };
    };
    const order = (p, id) => {
      const ts = words(p.w).map(t => t[0]);
      const ok = [...orders(ts), ...(p.alt || [])]; // alt: 同じ意味になる別の語順
      let mix = shuffle(ts.map((_, i) => i), r);
      for (let k = 0; k < 9 && ok.includes(mix.map(i => ts[i]).join('|')); k++) mix = shuffle(mix, r);
      return { kind: 'order', id, ts, mix, ok };
    };
    const canOrder = p => { const n = words(p.w).length; return n >= 3 && n <= 9; };
    const own = shuffle(d.phrases.map((p, i) => ({ p, id: `${day}.${i}` })), r);
    let ord = 0, lis = 0;
    own.forEach(({ p, id }) => {
      if (canOrder(p) && ord < 2) { ord++; qs.push(order(p, id)); }
      else if (audio && lis < 2) { lis++; qs.push(choice('listen', p, id)); }
      else qs.push(choice('pick', p, id));
    });
    // 声調: 今日の語から2問
    const seen = new Set(), tw = [];
    for (const t of [...d.phrases.flatMap(p => words(p.w)), ...(d.plus ? d.plus.w : [])]) {
      if (seen.has(t[0]) || !isHan(t[0][0]) || /[不一儿]/.test(t[0]) || [...t[0]].length > 3) continue;
      seen.add(t[0]);
      const tones = t[1].split(' ').map(s => syl(s).tone);
      if (!tones.some(Boolean) || tones.some((x, i) => x === 3 && tones[i + 1] === 3)) continue;
      tw.push(t);
    }
    shuffle(tw, r).sort((a, b) => ([...b[0]].length > 1) - ([...a[0]].length > 1)).slice(0, 2).forEach(t => {
      const ss = t[1].split(' '), opts = new Set([t[1]]);
      for (let k = 0; k < 999 && opts.size < 4; k++)
        opts.add(ss.map(s => syl(s).tone && (ss.length === 1 || r() < 0.6) ? retone(s, 1 + Math.floor(r() * 4)) : s).join(' '));
      const o = shuffle([...opts], r);
      qs.push({ kind: 'tone', zh: t[0], ja: t[2], opts: o, ans: o.indexOf(t[1]) });
    });
    // 前の日のフレーズを1問
    const back = [1, 3, 7, 2].map(n => day - n).filter(n => n > 0);
    if (back.length) {
      const k = back[Math.floor(r() * Math.min(3, back.length))], i = Math.floor(r() * 5), p = L[k - 1].phrases[i], id = `${k}.${i}`;
      qs.push(audio ? choice('listen', p, id) : canOrder(p) ? order(p, id) : choice('pick', p, id));
    }
    return shuffle(qs, r);
  }

  // ---------- 記録 ----------
  const blank = () => ({ v: 1, epoch: 0, start: null, days: {}, cards: {}, log: {}, prefs: { t: 0 } });
  function clean(s) { // 外から来た記録を安全な形に整える(壊れていれば null)
    if (!s || typeof s !== 'object' || Array.isArray(s) || s.v !== 1) return null;
    const o = blank(), date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x), n = (x, d = 0) => Number.isFinite(x) ? x : d;
    o.epoch = n(s.epoch); o.start = date(s.start) ? s.start : null;
    for (const [k, v] of Object.entries(s.days || {})) if (/^\d{1,2}$/.test(k) && +k >= 1 && +k <= 90 && v && typeof v === 'object') {
      const e = { s: {}, t: n(v.t) };
      for (const q of ['review', 'learn', 'talk', 'speak', 'quiz']) if (v.s && v.s[q]) e.s[q] = 1;
      if (date(v.done)) e.done = v.done;
      if (Number.isFinite(v.score)) e.score = Math.min(1, Math.max(0, v.score));
      o.days[+k] = e;
    }
    for (const [k, v] of Object.entries(s.cards || {})) if (/^\d{1,2}\.[0-4]$/.test(k) && v && typeof v === 'object') {
      const c = { l: Math.min(6, Math.max(0, n(v.l, 1))), n: n(v.n), x: n(v.x), t: n(v.t) };
      if (date(v.d)) c.d = v.d;
      if (v.f) c.f = 1;
      o.cards[k] = c;
    }
    for (const [k, v] of Object.entries(s.log || {})) if (date(k) && v && typeof v === 'object') o.log[k] = { sec: n(v.sec), rev: n(v.rev), ok: v.ok ? 1 : 0 };
    const p = s.prefs || {};
    o.prefs = { t: n(p.t) };
    if (['slow', 'normal', 'fast'].includes(p.speed)) o.prefs.speed = p.speed;
    if (typeof p.pinyin === 'boolean') o.prefs.pinyin = p.pinyin;
    if (typeof p.mic === 'boolean') o.prefs.mic = p.mic;
    if ([10, 20, 30, 50].includes(p.cap)) o.prefs.cap = p.cap;
    return o;
  }
  // 2つの端末の記録を合わせる。どちらの進み具合も失わない
  function merge(a, b) {
    if (a.epoch !== b.epoch) return a.epoch > b.epoch ? a : b; // 消去・読み込みのあとの新しい記録を優先
    const o = blank(), min = (x, y) => !x ? y : !y ? x : x < y ? x : y;
    o.epoch = a.epoch; o.start = min(a.start, b.start) || null;
    for (const k of new Set([...Object.keys(a.days), ...Object.keys(b.days)])) {
      const x = a.days[k], y = b.days[k];
      if (!x || !y) { o.days[k] = x || y; continue; }
      const e = { s: Object.assign({}, x.s, y.s), t: Math.max(x.t || 0, y.t || 0) }, dn = min(x.done, y.done), sc = Math.max(x.score ?? -1, y.score ?? -1);
      if (dn) e.done = dn;
      if (sc >= 0) e.score = sc;
      o.days[k] = e;
    }
    for (const k of new Set([...Object.keys(a.cards), ...Object.keys(b.cards)])) {
      const x = a.cards[k], y = b.cards[k];
      o.cards[k] = !x ? y : !y ? x : (y.t || 0) > (x.t || 0) ? y : x;
    }
    for (const k of new Set([...Object.keys(a.log), ...Object.keys(b.log)])) {
      const x = a.log[k] || {}, y = b.log[k] || {};
      o.log[k] = { sec: Math.max(x.sec || 0, y.sec || 0), rev: Math.max(x.rev || 0, y.rev || 0), ok: x.ok || y.ok ? 1 : 0 };
    }
    o.prefs = (b.prefs.t || 0) > (a.prefs.t || 0) ? b.prefs : a.prefs;
    return o;
  }
  // 比較用に、キーの順番に左右されない文字列にする
  const stable = v => v && typeof v === 'object' && !Array.isArray(v)
    ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : JSON.stringify(v);
  function streak(log, today) {
    let d = log[today] && log[today].ok ? today : addDays(today, -1), n = 0;
    while (log[d] && log[d].ok) { n++; d = addDays(d, -1); }
    return n;
  }

  root.Core = { ymd, toDate, addDays, jaDate, syl, retone, isHan, plain, units, pitch, curve, words, GAP, newCard, grade, due, weak, idNum, num, readings, atoms, judge, rng, shuffle, alike, orders, buildQuiz, blank, clean, merge, stable, streak };
})(typeof window !== 'undefined' ? window : globalThis);
