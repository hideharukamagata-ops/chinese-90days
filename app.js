/* 画面と操作。
   st  … 学習の記録(Claudeのページではアカウントにも保存し、端末間で合わせる)
   dev … この端末だけの設定と、途中のレッスンの状態 */
(() => {
  'use strict';
  const C = window.Core, L = window.LESSONS || [], S = window.SOUNDS || [], TW = window.TONE_WORDS || [];
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => C.ymd(), now = () => Date.now();
  if (!L.length) return; // 教材が読み込めなければ、最初の案内を出したままにする

  // ---------- 図記号 ----------
  const ICON = {
    today: '<path d="M4 6h16v14H4zM4 10.5h16M8 3.5V7M16 3.5V7"/><path d="m9 15.2 2.2 2.1 4-4"/>',
    course: '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/><path stroke-dasharray="1.5 2.5" d="m4 4 16 16M20 4 4 20"/>',
    book: '<path d="M5 6.5A2.5 2.5 0 0 1 7.5 4H19v16H7.5A2.5 2.5 0 0 1 5 17.5z"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H19M9 8h6"/>',
    wave: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>',
    set: '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
    play: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.3a8 8 0 0 1 0 11.4"/>',
    stop: '<path d="M7 7h10v10H7z"/>',
    mic: '<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
    star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', next: '<path d="m9 5 7 7-7 7"/>',
  };
  const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  // ---------- 記録 ----------
  const KEY = 'zh90.v1', DKEY = 'zh90.device';
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  let st = C.clean(read(KEY)) || C.blank();
  let dev = Object.assign({ voice: '', run: null, mic: false }, read(DKEY));
  const localOk = write(DKEY, dev);
  const saveDev = () => write(DKEY, dev);
  function save() { write(KEY, st); cloud.push(); }
  const pf = () => Object.assign({ speed: 'normal', pinyin: true, mic: true, cap: 30 }, st.prefs);
  function setPref(k, v) { st.prefs = Object.assign({}, st.prefs, { [k]: v, t: now() }); save(); }
  const rec = n => st.days[n] || (st.days[n] = { s: {}, t: 0 });
  const isDone = n => !!(st.days[n] && st.days[n].done);
  const curDay = () => { for (let i = 1; i <= L.length; i++) if (!isDone(i)) return i; return 0; };
  const doneCount = () => Object.keys(st.days).filter(isDone).length;
  const dueIds = () => C.due(st.cards, today());
  const phraseOf = id => { const [d, i] = id.split('.').map(Number); return L[d - 1].phrases[i]; };
  const logDay = () => st.log[today()] || (st.log[today()] = { sec: 0, rev: 0, ok: 0 });

  const norm = () => C.stable(C.clean(JSON.parse(JSON.stringify(st)))); // 保存した記録と同じ形にそろえて比べる
  /* アカウントへの保存。Claudeのページとして開いたときだけ働く。
     先に保存済みの記録を読み、合わせてから書く(読めるまでは書かない)。 */
  const cloud = {
    state: 'local', ref: null, ready: false, busy: false, last: '', timer: 0, wait: 2000,
    push(delay) {
      if (!cloud.ready) return;
      clearTimeout(cloud.timer);
      cloud.timer = setTimeout(cloud.flush, delay ?? cloud.wait);
    },
    async flush() {
      clearTimeout(cloud.timer);
      if (!cloud.ready || cloud.busy) return;
      const s = norm();
      if (s === cloud.last) return;
      cloud.busy = true;
      try {
        await cloud.ref.set({ v: 1, body: JSON.stringify(st), at: now() });
        cloud.last = s; cloud.state = 'ok'; cloud.wait = 2000;
      } catch (e) {
        const code = e && e.code;
        cloud.state = 'error';
        if (['revoked', 'not_granted', 'invalid_argument', 'quota_exceeded', 'capability_disabled', 'capability_removed'].includes(code)) cloud.ready = false;
        else cloud.wait = Math.min(120000, cloud.wait * 3 + Math.random() * 1000);
      } finally {
        cloud.busy = false;
        if (cloud.ready && norm() !== cloud.last) cloud.push();
        syncNote();
      }
    },
    async start() {
      const use = window.claude && window.claude.use;
      if (typeof use !== 'function') return;
      cloud.state = 'wait'; syncNote();
      try {
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        const id = user && await user.id();
        if (!db || !id) { cloud.state = 'local'; return syncNote(); }
        const late = setTimeout(() => { cloud.state = 'late'; syncNote(); }, 10000);
        cloud.ref = db.doc(`data/users/${id}/progress`);
        cloud.ref.onSnapshot(snap => {
          if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          let far = null;
          try { far = snap.exists ? C.clean(JSON.parse(snap.data().body)) : null; } catch { far = null; }
          clearTimeout(late); cloud.ready = true; cloud.state = 'ok';
          cloud.last = far ? C.stable(far) : '';
          if (far) {
            const m = C.merge(st, far);
            if (C.stable(m) !== C.stable(st)) { st = m; write(KEY, st); applyPrefs(); if (!P) draw(); }
          }
          if (norm() !== cloud.last && (st.start || st.epoch || st.prefs.t || Object.keys(st.cards).length)) cloud.push();
          syncNote();
        }, () => { clearTimeout(late); cloud.ready = false; cloud.state = 'error'; syncNote(); });
      } catch { cloud.state = 'local'; syncNote(); }
    },
  };
  const SYNC = {
    local: () => localOk ? 'この端末のブラウザに保存しています。ブラウザの履歴やデータを消すと記録も消えるので、ときどきバックアップをコピーしてください。' : 'このブラウザでは記録を保存できません。プライベートモードなら通常の画面で開いてください。',
    wait: () => 'アカウントの記録を確かめています。',
    late: () => 'アカウントの記録をまだ読み込めていません。記録はこの端末に残っていて、つながりしだい合わせます。',
    ok: () => 'この端末と、あなたの Claude アカウントに保存しています。別の端末で開いても続きから学べます。',
    error: () => 'アカウントに保存できていません。記録はこの端末には残っています。通信状態を確かめて開き直してください。',
  };
  function syncNote() { const e = $('#sync'); if (e) e.textContent = SYNC[cloud.state](); }

  // ---------- 読み上げ ----------
  const synth = window.speechSynthesis;
  const tts = { ok: !!(synth && window.SpeechSynthesisUtterance), list: [], none: false, id: 0, u: null, btn: null, fails: 0 };
  function loadVoices() {
    if (!tts.ok) return;
    let all = [];
    try { all = synth.getVoices() || []; } catch { /* 声の一覧が取れない環境 */ }
    const lang = v => String(v.lang).replace(/_/g, '-').toLowerCase();
    const cn = all.filter(v => /^(zh-cn|zh-hans|cmn-cn|cmn-hans)/.test(lang(v)) || lang(v) === 'zh' || lang(v) === 'cmn');
    const tw = all.filter(v => /^(zh-tw|zh-hant|cmn-tw|cmn-hant)/.test(lang(v)) && !/hk/.test(lang(v)));
    const rank = v => /xiaoxiao|yunxi|xiaoyi|yunyang|tingting|婷婷|google|premium|enhanced|natural|siri|lili|li-mu|yu-shu/i.test(v.name) ? 0 : /eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i.test(v.name) ? 2 : 1;
    tts.list = (cn.length ? cn : tw).slice().sort((a, b) => rank(a) - rank(b));
    tts.none = all.length > 0 && !tts.list.length;
    tts.rank = rank;
  }
  if (tts.ok) {
    loadVoices();
    try { synth.addEventListener('voiceschanged', onVoices); } catch { synth.onvoiceschanged = onVoices; }
    setTimeout(onVoices, 1200);
  }
  function onVoices() { const b = tts.none, n = tts.list.length; loadVoices(); if ((b !== tts.none || n !== tts.list.length) && !P && ui.tab === 'prefs' && !document.activeElement?.closest('#view')) draw(); }
  const canHear = () => tts.ok && !tts.none;
  const SPEED = { slow: 0.7, normal: 0.88, fast: 1.05 };
  function hush() {
    tts.id++;
    if (tts.btn) { tts.btn.classList.remove('playing'); tts.btn = null; }
    if (tts.ok && (synth.speaking || synth.pending)) { try { synth.cancel(); } catch { /* 止められなくても続ける */ } return true; }
    return false;
  }
  // 話し終えると true、途中で止められると null、鳴らせないと false を返す
  function say(text, { slow = false, who = '', btn = null } = {}) {
    const busy = hush();
    if (!canHear()) { voiceHelp(); return Promise.resolve(false); }
    const id = tts.id;
    return new Promise(res => {
      const u = new SpeechSynthesisUtterance(String(text).replace(/、/g, '，').replace(/…/g, '。'));
      const main = tts.list.find(v => v.voiceURI === dev.voice) || tts.list[0];
      let v = main, pitch = 1;
      if (who === 'a' && main) { // 会話の相手は別の声にする。声が1つしかなければ高さを変える
        const o = tts.list.find(x => x !== main && x.lang === main.lang && tts.rank(x) < 2);
        if (o) v = o; else pitch = 0.82;
      }
      u.lang = 'zh-CN';
      if (v) { u.voice = v; u.lang = String(v.lang).replace(/_/g, '-'); }
      u.pitch = pitch;
      u.rate = slow ? 0.55 : SPEED[pf().speed];
      let over = false, began = false;
      const end = r => {
        if (over) return;
        over = true; clearTimeout(tm);
        if (tts.id === id && tts.btn) { tts.btn.classList.remove('playing'); tts.btn = null; }
        if (r === false && ++tts.fails === 1) toast('音声を再生できませんでした。「設定」の「音が出ないとき」をご覧ください。');
        res(r);
      };
      const tm = setTimeout(() => end(began ? true : false), 3500 + [...String(text)].length * 520 / u.rate);
      u.onstart = () => { began = true; tts.fails = 0; };
      u.onend = () => end(tts.id === id ? true : null);
      u.onerror = e => end(tts.id !== id || e.error === 'interrupted' || e.error === 'canceled' ? null : false);
      tts.u = u; // 途中で捨てられて終了の通知が来なくなるのを防ぐ
      if (btn) { tts.btn = btn; btn.classList.add('playing'); }
      const go = () => { if (tts.id !== id) return end(null); try { synth.speak(u); } catch { end(false); } };
      if (busy) setTimeout(go, 90); else go(); // 止めた直後の再生は、少し待たないと鳴らない端末がある
    });
  }
  let helped = false;
  function voiceHelp() {
    if (helped) return toast('この画面では中国語の音声を再生できません。');
    helped = true;
    openDlg('音声を再生できません', `<p>${tts.ok ? 'この端末に、中国語の読み上げ音声が入っていないようです。' : 'いま開いている画面は、音声の読み上げに対応していません。Safari か Chrome でこのページを開いてください。'}</p>${tts.ok ? HELP_VOICE : ''}<p class="small">音声がなくても、文字を見ながらレッスンを進められます。</p>`);
  }
  const HELP_VOICE = `<ul class="dot"><li>iPhone・iPad: 「設定」→「アクセシビリティ」→「読み上げコンテンツ」→「声」→「中国語」で声を追加します。</li><li>Android: 「設定」で「テキスト読み上げ」を検索し、「Google の音声サービス」の「音声データをインストール」から「中国語（中国）」を追加します。</li><li>パソコン: Microsoft Edge か Google Chrome で開くと、追加なしで使えることが多いです。</li></ul><p class="small">項目の名前は、機種や版によって少し違うことがあります。</p>`;

  // ---------- 聞き取り(発話チェック) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const ear = { ok: !!SR, rec: null, miss: 0 };
  function listen(onPart) {
    return new Promise(res => {
      hush();
      let r;
      try { r = new SR(); } catch { return res({ heard: [], err: 'unsupported' }); }
      r.lang = 'zh-CN'; r.interimResults = true; r.maxAlternatives = 5; r.continuous = false;
      let best = [], part = '', over = false, tm = 0;
      const end = err => {
        if (over) return;
        over = true; clearTimeout(tm); ear.rec = null;
        try { r.abort(); } catch { /* すでに終わっている */ }
        res({ heard: best.length ? best : part ? [part] : [], err });
      };
      r.onresult = e => {
        const all = [...e.results], n = Math.max(1, ...all.map(x => x.length));
        const c = Array.from({ length: n }, (_, k) => all.map(x => (x[k] || x[0]).transcript).join(''));
        part = c[0];
        if (all.every(x => x.isFinal)) best = [...new Set(c.filter(Boolean))];
        onPart(part);
      };
      r.onerror = e => end(e.error || 'error');
      r.onend = () => end('');
      tm = setTimeout(() => { try { r.stop(); } catch { /* 止められなくても次で終える */ } tm = setTimeout(() => end(''), 1500); }, 9000);
      ear.rec = r;
      try { r.start(); } catch { end('start'); }
    });
  }
  const READ = new Map(); // 漢字 → 読み(音＋声調番号)
  for (const g of String(window.READINGS || '').split(' ')) { const m = g.match(/^([a-zü]+\d)(.+)$/); if (m) for (const c of m[2]) READ.set(c, [m[1]]); }
  for (const d of L) for (const w of [...d.phrases.map(p => p.w), ...d.talk.lines.map(l => l.w), d.plus.w]) for (const u of C.units(w)) {
    if (!u.b) continue;
    const k = u.b + (u.t || 5), a = READ.get(u.c) || [];
    if (!a.includes(k)) READ.set(u.c, [...a, k]);
  }

  // ---------- 部品 ----------
  const GRID = 'M0 4H40M0 9.5H40M0 15H40M0 20.5H40M0 26H40';
  const line = v => `<svg class="m" viewBox="0 0 40 30" preserveAspectRatio="none" aria-hidden="true"><path class="g" d="${GRID}"/>${v ? `<path class="l" d="${C.curve(v)}"/>` : ''}</svg>`;
  function zh(w, { cls = '', lines = true, marks = null } = {}) {
    const us = C.units(w), pt = lines ? C.pitch(us) : [];
    let h = '', k = -1, open = false;
    us.forEach((u, i) => {
      if (u.p) { h += `<span class="q">${esc(u.c)}</span>`; return; }
      if (u.k !== k) { if (open) h += '</span>'; h += '<span class="w">'; open = true; k = u.k; }
      h += `<span class="c${u.latin ? ' lat' : ''}${marks && marks[i] != null ? ' m' + marks[i] : ''}">${lines ? line(pt[i]) : ''}<i>${esc(u.s) || '&nbsp;'}</i><b>${esc(u.c)}</b></span>`;
    });
    if (open) h += '</span>';
    return `<span class="zh ${cls}" lang="zh-CN" role="img" aria-label="${esc(C.plain(w))}">${h}</span>`;
  }
  const rich = s => esc(s).replace(/\{([^{}|]+)\|([^{}|]+)\}/g, (_, z, p) => `<button class="zi" data-act="say" data-t="${z}"><ruby lang="zh-CN">${z}<rt>${p}</rt></ruby></button>`);
  const pyText = w => w.map(t => typeof t === 'string' ? t : t[1] === t[0] ? t[0] : t[1].replace(/ r(?= |$)/g, 'r')).join(' ').replace(/ ([，。？！、：；…])/g, '$1');
  const sayBtns = (t, id) => `<div class="btns"><button class="btn" id="hear" data-act="say" data-t="${esc(t)}">${ic('play')}聞く</button><button class="btn" id="slow" data-act="say" data-slow="1" data-t="${esc(t)}">ゆっくり聞く</button>${id ? star(id) : ''}</div>`;
  const star = id => `<button class="rnd" id="star" data-act="star" data-id="${id}" aria-pressed="${!!(st.cards[id] && st.cards[id].f)}" aria-label="お気に入り">${ic('star')}</button>`;
  const wordList = w => `<ul class="words">${[...new Map(C.words(w).map(t => [t[0] + t[2], t])).values()].map(t => `<li><button data-act="say" data-t="${esc(t[0])}"><span class="z" lang="zh-CN">${esc(t[0])}</span><span class="y">${esc(t[1] === t[0] ? '' : t[1].replace(/ r$/, 'r'))}</span><span class="j">${esc(t[2])}</span></button></li>`).join('')}</ul>`;
  const exCard = x => `<button data-act="say" data-t="${esc(x[0])}">${zh([x])}<span class="j">${esc(x[2])}</span></button>`;
  const stampOf = s => s >= 0.9 ? '优' : s >= 0.7 ? '良' : '阅';
  let toastT = 0;
  function toast(m) { const e = $('#toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 4200); }
  function noToast() { clearTimeout(toastT); $('#toast').classList.remove('on'); }
  const dlg = $('#dlg');
  function openDlg(title, body) {
    dlg.innerHTML = `<div class="dl"><div class="dlh"><h2 id="dlg-t">${title}</h2><button data-act="dlgx" aria-label="閉じる">${ic('x')}</button></div>${body}</div>`;
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  }
  function closeDlg() { if (dlg.open) { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); } }
  dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });
  dlg.addEventListener('close', () => { hush(); });

  // ---------- 各画面 ----------
  const TABS = [['today', 'きょう', 'today'], ['course', 'コース', 'course'], ['phrases', 'フレーズ', 'book'], ['sounds', '発音', 'wave'], ['prefs', '設定', 'set']];
  const STEPS = [['review', '復習', 5], ['learn', '新しいフレーズ', 10], ['talk', '会話', 6], ['speak', '発話チェック', 5], ['quiz', '確認クイズ', 4]];
  const ui = { tab: 'today', month: 0, mode: 'phrase', f: '', q: '', open: '', more: 40 };
  let P = null; // 開いているレッスン

  const todo = n => STEPS.map(s => s[0]).filter(s => !(st.days[n] && st.days[n].s[s]) && (s !== 'review' || dueIds().length > 0));
  function heroPhrase(d) { // 1行に収まる長さのフレーズを選ぶ
    const len = p => C.units(p.w).filter(u => !u.p).length;
    return d.phrases.slice().sort((a, b) => Math.abs(len(a) - 4.5) - Math.abs(len(b) - 4.5))[0];
  }
  function sheet(d) {
    const p = heroPhrase(d), us = C.units(p.w), pt = C.pitch(us);
    return `<button class="sheet" data-act="say" data-t="${esc(C.plain(p.w))}" aria-label="${esc(p.ja)} の中国語を聞く"><span class="row" lang="zh-CN" aria-hidden="true">${us.map((u, i) => u.p ? '' : `<span class="c">${line(pt[i])}<i>${esc(u.s) || '&nbsp;'}</i><b>${esc(u.c)}</b></span>`).join('')}</span><span class="cap">${ic('play')}<span>${esc(p.ja)}</span></span></button>`;
  }
  const hours = s => s < 3600 ? [Math.round(s / 60), '分'] : [(s / 3600).toFixed(1).replace(/\.0$/, ''), '時間'];

  const V = {
    today() {
      const t = today(), n = curDay(), cnt = doneCount(), str = C.streak(st.log, t), dues = dueIds().length;
      const fin = Object.keys(st.days).filter(k => st.days[k].done === t).map(Number).sort((a, b) => b - a)[0];
      const top = `<div class="top"><span class="brand">90日中国語会話</span><span>${str ? `連続 ${str}日` : `1日 約30分`}</span></div>`;
      let hero, main = '';
      if (!n) {
        hero = `${top}<div class="fin"><span class="stamp" lang="zh-CN" aria-hidden="true">优</span><div><h1>90日、完走です</h1><p class="goal">ここからは復習で忘れないようにしながら、実際の会話で使っていきましょう。</p></div></div>`;
        main = `<button class="btn go wide" id="cta" data-act="review" ${dues ? '' : 'disabled'}>${dues ? `復習する（${dues}フレーズ）` : '今日の復習はありません'}</button><a class="btn wide" href="#course">好きな日をもう一度学ぶ</a>`;
      } else if (fin) {
        const e = st.days[fin];
        hero = `${top}<div class="fin"><span class="stamp" lang="zh-CN" aria-hidden="true">${stampOf(e.score ?? 1)}</span><div><h1>きょうの分は終わりました</h1><p class="goal">${fin}日目「${esc(L[fin - 1].title)}」まで進みました。</p></div></div>`;
        main = `${dues ? `<button class="btn go wide" id="cta" data-act="review">復習する（${dues}フレーズ）</button>` : ''}<button class="btn wide ${dues ? '' : 'fill'}" id="more" data-act="lesson" data-day="${n}">つぎの${n}日目「${esc(L[n - 1].title)}」へ進む</button><p class="small">あした続きから始めても、いま進んでもかまいません。</p>`;
      } else {
        const d = L[n - 1], left = todo(n), began = st.days[n] && Object.keys(st.days[n].s).length;
        hero = `${top}<p class="day">${n}日目</p><h1>${esc(d.title)}</h1><p class="goal">${esc(d.goal)}</p>${sheet(d)}`;
        const rows = STEPS.map(([id, name, min], i) => {
          const on = !!(st.days[n] && st.days[n].s[id]), none = id === 'review' && !on && !dues;
          const sub = { review: none ? (n === 1 && !cnt ? 'あしたから始まります' : 'きょうはありません') : on ? '終わりました' : `${Math.min(dues, pf().cap)}フレーズ`, learn: '5つのフレーズと、入れ替えに使える語', talk: esc(d.talk.title), speak: 'マイクに向かって話す', quiz: '聞き取り・並べ替え・声調' }[id];
          return `<li><button class="${on ? 'on' : id === left[0] ? 'now' : ''}" data-act="step" data-day="${n}" data-step="${id}" ${none ? 'disabled' : ''}><span class="n">${on ? ic('ok') : i + 1}</span><span><strong>${name}</strong><small>${sub}</small></span><span class="t">${on ? '済み' : none ? '' : `約${min}分`}</span></button></li>`;
        }).join('');
        main = `<button class="btn go wide" id="cta" data-act="lesson" data-day="${n}">${began ? 'つづきから始める' : 'レッスンを始める'}</button>${cnt || began ? '' : '<p class="small">音声が流れます。音量を上げてから始めてください。</p>'}<ol class="steps">${rows}</ol>`;
      }
      const total = Object.values(st.log).reduce((a, x) => a + (x.sec || 0), 0), [h, u] = hours(total), left = L.length - cnt;
      const goal = C.addDays(t, fin ? left : left - 1);
      return `<div class="hero"><div class="in">${hero}</div></div><div class="wrap"><section class="stack">${main}</section>
        <section class="stack"><div class="bar2"><h2>90日の道のり</h2><a href="#course" class="btn text">コースを見る</a></div>
        <div class="map" role="img" aria-label="90日のうち${cnt}日が終わりました">${L.map((_, i) => `${i && i % 30 === 0 ? '<i class="gap"></i>' : ''}<i class="${isDone(i + 1) ? 'on' : i + 1 === n ? 'now' : ''}"></i>`).join('')}</div>
        ${n ? `<p class="small">毎日1レッスンずつ進むと、${C.jaDate(goal)}に90日目が終わります。</p>` : ''}</section>
        <dl class="nums"><div><dt>終えた日数</dt><dd>${cnt}<small>日</small></dd></div><div><dt>フレーズ</dt><dd>${Object.values(st.cards).filter(c => c.d).length}<small>個</small></dd></div><div><dt>学習時間</dt><dd>${h}<small>${u}</small></dd></div></dl></div>`;
    },

    course() {
      const n = curDay(), m = ui.month || Math.min(3, Math.ceil((n || 90) / 30));
      const about = ['発音と最初の会話。あいさつ、自己紹介、買い物、食事を身につけます。', '外へ出て使う会話。移動、約束、ホテル、体調、困りごとを扱います。', '自分の言葉で話す会話。趣味、意見、誘いと断り、仕事を扱います。'][m - 1];
      let h = '';
      const weeks = [];
      for (let d = (m - 1) * 30; d < m * 30 && d < L.length; d++) { const w = Math.floor((d - (m - 1) * 30) / 7); (weeks[Math.min(w, 3)] ||= []).push(d + 1); }
      weeks.forEach((ds, i) => {
        h += `<section class="week"><h2>${(m - 1) * 4 + i + 1}週目 <small>${ds[0]}〜${ds[ds.length - 1]}日目</small></h2><ol class="days">${ds.map(d => {
          const e = st.days[d], on = isDone(d), part = e && !on && Object.keys(e.s).length;
          return `<li><button data-act="day" data-day="${d}"><span class="tile ${on ? 'on' : d === n ? 'now' : ''}" lang="zh-CN">${on ? stampOf(e.score ?? 1) : d}</span><span><strong>${on ? `<span class="small">${d}日目</span> ` : ''}${esc(L[d - 1].title)}</strong><small>${esc(L[d - 1].goal)}</small></span><span class="t small">${on ? '' : part ? '途中' : d === n ? 'つぎ' : ''}</span></button></li>`;
        }).join('')}</ol></section>`;
      });
      return `<div class="hero slim"><div class="in"><h1>コース</h1><p>${about}</p></div></div><div class="wrap"><div class="seg" role="group" aria-label="月の切り替え">${[1, 2, 3].map(k => `<button id="mon${k}" data-act="month" data-m="${k}" aria-pressed="${k === m}">${k}か月目</button>`).join('')}</div>${h}</div>`;
    },

    phrases() {
      const dues = dueIds().length, known = Object.values(st.cards).some(c => c.d), f = ui.f || (known ? 'known' : 'all');
      const chips = ui.mode === 'phrase' ? [['known', '習った'], ['weak', '苦手'], ['star', 'お気に入り'], ['all', '全部']] : [['known', '習った'], ['all', '全部']];
      return `<div class="hero slim"><div class="in"><h1>フレーズ帳</h1><p>${dues ? `今日復習するフレーズが${dues}個あります。` : known ? '今日の復習はありません。' : 'レッスンで習ったフレーズが、ここに集まります。'}</p>${dues ? `<div class="btns" style="margin-top:14px"><button class="btn white" id="cta" data-act="review">復習を始める</button></div>` : ''}</div></div>
        <div class="wrap"><div class="stack"><div class="seg" role="group" aria-label="表示する内容"><button id="mp" data-act="mode" data-m="phrase" aria-pressed="${ui.mode === 'phrase'}">フレーズ</button><button id="mw" data-act="mode" data-m="word" aria-pressed="${ui.mode === 'word'}">単語</button></div>
        <input class="search" id="q" type="search" placeholder="日本語・漢字・ピンインで探す" aria-label="フレーズと単語を探す" value="${esc(ui.q)}" autocomplete="off" autocapitalize="off" spellcheck="false">
        <div class="chips" role="group" aria-label="絞り込み">${chips.map(([k, l]) => `<button id="f-${k}" data-act="filter" data-f="${k}" aria-pressed="${k === f}">${l}</button>`).join('')}</div></div><div id="found">${found()}</div></div>`;
    },

    sounds() {
      return `<div class="hero slim"><div class="in"><h1>発音</h1><p>日本語話者がつまずきやすい点を、12のテーマに分けました。1〜12日目のレッスンにも1つずつ出てきます。</p></div></div>
        <div class="wrap"><section class="stack"><h2>声調あてドリル</h2><p>1つの音を聞いて、第何声かを当てます。10問で約2分です。毎日続けると、耳が声調に慣れていきます。</p><button class="btn go wide" id="cta" data-act="tone">ドリルを始める</button></section>
        <section><h2>12のテーマ</h2><ol class="sounds">${S.map((s, i) => `<li><button data-act="topic" data-i="${i}"><span class="n">${i + 1}</span><span><strong>${esc(s.title)}</strong><small>${esc(s.sub)}</small></span>${ic('next')}</button></li>`).join('')}</ol></section></div>`;
    },

    prefs() {
      const p = pf(), seg = (act, list, cur) => `<div class="seg" role="group">${list.map(([k, l]) => `<button id="${act}-${k}" data-act="${act}" data-v="${k}" aria-pressed="${String(k) === String(cur)}">${l}</button>`).join('')}</div>`;
      const sw = (act, on, l) => `<div class="opt"><span id="${act}-l">${l}</span><button class="sw" id="${act}" role="switch" data-act="${act}" aria-checked="${on}" aria-labelledby="${act}-l"></button></div>`;
      return `<div class="hero slim"><div class="in"><h1>設定</h1></div></div><div class="wrap">
        <section class="set"><h2>音声</h2><div class="stack tight"><span>読み上げの速さ</span>${seg('speed', [['slow', 'ゆっくり'], ['normal', 'ふつう'], ['fast', '速め']], p.speed)}</div>
        ${tts.list.length > 1 ? `<label class="stack tight" for="voice"><span>声</span><select id="voice">${tts.list.map((v, i) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === dev.voice || (!dev.voice && i === 0) ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>` : ''}
        ${canHear() ? '' : `<p class="warn">${tts.ok ? 'この端末に中国語の音声が見つかりません。下の「音が出ないとき」をご覧ください。' : 'いま開いている画面は音声の読み上げに対応していません。Safari か Chrome で開いてください。'}</p>`}
        <button class="btn" id="try" data-act="say" data-t="你好！很高兴认识你。">${ic('play')}試しに聞く</button></section>
        <section class="set"><h2>レッスン</h2>${sw('mic', p.mic, '発話チェックでマイクを使う')}<p class="small">話した声は、文字に変えるためにブラウザの提供元（Google や Apple など）へ送られます。切ると、お手本と聞き比べて自分で確かめる方式になります。このアプリが声を保存することはありません。</p>
        ${sw('pinyin', p.pinyin, 'ピンインと声の高さの線を表示する')}<p class="small">切ると漢字だけになります。漢字を押すと、その文だけ表示できます。</p>
        <div class="stack tight"><span>1回の復習で出す数</span>${seg('cap', [[10, '10'], [20, '20'], [30, '30'], [50, '50']], p.cap)}</div></section>
        <section class="set"><h2>学習の記録</h2><p id="sync">${SYNC[cloud.state]()}</p><div class="btns"><button class="btn" id="bk" data-act="backup">バックアップをコピー</button><button class="btn" id="rs" data-act="restore">バックアップを読み込む</button></div><button class="btn text" id="wipe" data-act="wipe" style="justify-self:start;color:var(--seal-ink)">記録をすべて消す</button></section>
        <section class="set"><h2>困ったとき</h2>
        <details><summary>音が出ないとき</summary><div class="stack" style="padding-bottom:16px;font-size:15px"><ul class="dot"><li>音量を上げ、iPhone は消音モードを解除してください。</li><li>Claude アプリの中では、音やマイクが使えないことがあります。Safari か Chrome で開いてください。</li></ul><p>中国語の声が入っていないときは、次の方法で追加できます。</p>${HELP_VOICE}</div></details>
        <details><summary>マイクが使えないとき</summary><ul class="dot"><li>Safari か Chrome で開いてください。Claude アプリの中や、ホーム画面に置いたアイコンから開いた画面では、使えないことがあります。</li><li>iPhone は「設定」→「一般」→「キーボード」→「音声入力」をオンにしてください。</li><li>初めて使うときはマイクの許可を求められます。許可するとページが読み込み直されることがありますが、同じところから再開できます。</li><li>静かな場所で、スマホの下側に向かって話すと聞き取られやすくなります。</li></ul></details>
        <details><summary>漢字の上の線と、教材について</summary><ul class="dot"><li>漢字の上の線は、声の高さの動きです。第3声の連続や軽声など、実際に話すときの変化まで描いています。</li><li>フレーズ・会話・解説は AI が作成し、辞書との照合と複数回の点検をしていますが、中国語話者による校正は受けていません。大事な場面で使う前には、詳しい人に確かめてください。</li></ul></details></section></div>`;
    },
  };

  // フレーズ帳の検索結果
  const flat = s => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/v/g, 'u').replace(/[\s。、，？！?!,.’'・（）()〜~「」：；…-]/g, '');
  const BOOK = [], LEX = new Map();
  L.forEach((d, k) => {
    d.phrases.forEach((p, i) => BOOK.push({ id: `${k + 1}.${i}`, day: k + 1, p, key: [p.ja, C.plain(p.w), pyText(p.w)].map(flat).join('|') }));
    for (const t of [...d.phrases.flatMap(p => C.words(p.w)), ...d.plus.w, ...d.talk.lines.flatMap(l => C.words(l.w))]) {
      const e = LEX.get(t[0]) || { zh: t[0], py: t[1], ja: [], day: k + 1 };
      if (e.ja.length < 3 && !e.ja.includes(t[2])) e.ja.push(t[2]);
      LEX.set(t[0], e);
    }
  });
  const WORDS = [...LEX.values()].map(e => Object.assign(e, { key: [e.zh, e.py, ...e.ja].map(flat).join('|') }));
  function found() {
    const known = Object.values(st.cards).some(c => c.d), f = ui.f || (known ? 'known' : 'all'), q = flat(ui.q);
    const more = (n) => n > ui.more ? `<button class="btn wide" id="more" data-act="more">もっと見る（残り${n - ui.more}）</button>` : '';
    if (ui.mode === 'word') {
      const top = Math.max(0, ...Object.keys(st.cards).filter(id => st.cards[id].d).map(id => +id.split('.')[0]));
      const r = WORDS.filter(e => (f === 'all' || e.day <= top) && (!q || e.key.includes(q)));
      if (!r.length) return `<p class="empty">${q ? '見つかりませんでした。別の言葉で探すか、「全部」に切り替えてください。' : 'まだ習った単語はありません。「全部」に切り替えると、これから習う単語も見られます。'}</p>`;
      return `<p class="small">${r.length}語</p><ul class="list">${r.slice(0, ui.more).map(e => `<li class="r"><div><span class="z" lang="zh-CN">${esc(e.zh)}</span><span class="y">${esc(e.py === e.zh ? '' : e.py.replace(/ r$/, 'r'))}</span><span class="j">${esc(e.ja.join(' / '))}</span></div><button class="rnd" data-act="say" data-t="${esc(e.zh)}" aria-label="${esc(e.zh)} を聞く">${ic('play')}</button></li>`).join('')}</ul>${more(r.length)}`;
    }
    const r = BOOK.filter(b => { const c = st.cards[b.id]; return (f === 'all' || (f === 'known' && c && c.d) || (f === 'weak' && C.weak(c)) || (f === 'star' && c && c.f)) && (!q || b.key.includes(q)); });
    if (!r.length) return `<p class="empty">${q ? '見つかりませんでした。別の言葉で探すか、「全部」に切り替えてください。' : { known: 'まだ習ったフレーズはありません。1日目のレッスンを終えると、ここに並びます。', weak: '苦手なフレーズはありません。復習やクイズで間違えたものが、ここに集まります。', star: 'お気に入りはまだありません。フレーズの星を押すと、ここに集まります。', all: '' }[f]}</p>`;
    return `<p class="small">${r.length}フレーズ</p><ul class="list">${r.slice(0, ui.more).map(b => {
      const t = C.plain(b.p.w), op = ui.open === b.id;
      return `<li><div class="r"><button class="o" id="o-${b.id}" data-act="open" data-id="${b.id}" aria-expanded="${op}"><span class="z" lang="zh-CN">${esc(t)}</span><span class="y">${esc(pyText(b.p.w))}</span><span class="j">${esc(b.p.ja)}</span></button><button class="rnd" data-act="say" data-t="${esc(t)}" aria-label="${esc(b.p.ja)} の中国語を聞く">${ic('play')}</button></div>${op ? `<div class="more stack">${zh(b.p.w, { cls: 'sm' })}<div class="btns"><button class="btn" data-act="say" data-slow="1" data-t="${esc(t)}">ゆっくり聞く</button>${star(b.id)}</div><p class="tip">${rich(b.p.tip)}</p>${wordList(b.p.w)}<p class="small">${b.day}日目「${esc(L[b.day - 1].title)}」${st.cards[b.id] && st.cards[b.id].d ? `、次の復習は${C.jaDate(st.cards[b.id].d)}` : ''}</p></div>` : ''}</li>`;
    }).join('')}</ul>${more(r.length)}`;
  }

  // ---------- レッスンの各段階 ----------
  const seed = () => (now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const lessonItems = n => [...(S[n - 1] ? ['sound', ...(drillOf(S[n - 1]) ? ['drill'] : [])] : []), 0, 1, 2, 3, 4, 'plus'];
  const drillOf = s => s.pick || (s.pairs && canHear());
  function makeDrill(s, n) {
    const r = C.rng(seed());
    if (s.pick) return { qs: C.shuffle(s.pick, r).slice(0, n).map(([z, ok, ng]) => { const o = C.shuffle([ok, ng], r); return { show: z, after: z, opts: o.map(y => ({ y })), ans: o.indexOf(ok) }; }), i: 0, sel: null, right: 0 };
    return { qs: C.shuffle(s.pairs, r).slice(0, n).map(([a, b, c, d]) => { const k = r() < 0.5 ? 0 : 1; return { say: k ? c : a, opts: [{ z: a, y: b }, { z: c, y: d }], ans: k }; }), i: 0, sel: null, right: 0 };
  }
  function makeTone() {
    const r = C.rng(seed()), pick = TW.flatMap((g, t) => C.shuffle(g, r).slice(0, 3).map(w => ({ say: w[0], w, ans: t, tone: true })));
    return { qs: C.shuffle(pick, r).slice(0, 10), i: 0, sel: null, right: 0 };
  }
  const INIT = {
    review: () => ({ ids: dueIds().slice(0, pf().cap), i: 0, open: false, re: {} }),
    learn: () => ({ i: 0, q: null }),
    talk: () => ({ mode: 'read', me: 'b', i: -1, open: false }),
    speak: () => ({ i: 0, r: {}, self: false }),
    quiz: n => ({ qs: C.buildQuiz(L, n, seed(), { audio: canHear() }), i: 0, sel: null, put: [], right: 0, total: 0, wrong: [], round: 1 }),
    done: () => ({}), topic: () => ({}), tone: () => makeTone(),
  };
  const nextLabel = () => P.queue && P.queue.length ? `${STEPS.find(s => s[0] === P.queue[0])[1]}へ進む` : '終わる';

  // それぞれ { title, cnt, v(進み具合0〜1), body, foot, key(変わると先頭に戻る), auto(表示と同時に鳴らす文) } を返す
  const W = {
    review(d) {
      if (!d.ids.length) return { title: '復習', body: `<p class="empty">いま復習するフレーズはありません。</p>`, foot: `<button class="btn go" id="go" data-act="close">閉じる</button>`, key: 'r0' };
      const id = d.ids[d.i], p = phraseOf(id), c = st.cards[id] || C.newCard(today(), 0), t = C.plain(p.w), hear = canHear() && c.l >= 2 && c.n % 2 === 1;
      const g = k => { const x = C.grade(c, k, today(), 0), n = Math.round((C.toDate(x.d) - C.toDate(today())) / 864e5); return n === 1 ? 'あした' : `${n}日後`; };
      const body = d.open ? `<p class="ja l">${esc(p.ja)}</p>${zh(p.w, { cls: 'big' })}${sayBtns(t, id)}<p class="note tip">${rich(p.tip)}</p>`
        : hear ? `<p class="ask">聞いて、意味を思い出しましょう。</p><button class="ear" id="hear" data-act="say" data-t="${esc(t)}" aria-label="もう一度聞く">${ic('play')}</button><button class="btn" style="justify-self:center" id="slow" data-act="say" data-slow="1" data-t="${esc(t)}">ゆっくり聞く</button>`
          : `<p class="ask">中国語で言ってみましょう。</p><p class="ja l">${esc(p.ja)}</p>`;
      return {
        title: '復習', cnt: `${d.i + 1} / ${d.ids.length}`, v: d.i / d.ids.length, key: `r${d.i}${d.open}`, auto: d.open || hear ? t : '', body,
        foot: d.open ? `<div class="g3"><button class="btn" id="g0" data-act="grade" data-g="0">出てこない<small>${d.re[id] ? 'もう一度' : 'このあともう一度'}</small></button><button class="btn" id="g1" data-act="grade" data-g="1">あやふや<small>${d.re[id] ? 'あした' : g(1)}</small></button><button class="btn fill" id="g2" data-act="grade" data-g="2">${hear ? 'わかった' : '言えた'}<small>${d.re[id] ? 'あした' : g(2)}</small></button></div>` : `<button class="btn go" id="go" data-act="reveal">答えを見る</button>`,
      };
    },

    learn(d) {
      const items = lessonItems(P.day), x = items[d.i], day = L[P.day - 1], o = { title: '新しいフレーズ', cnt: `${d.i + 1} / ${items.length}`, v: d.i / items.length, key: 'l' + d.i };
      const back = d.i ? `<button class="btn" id="back" data-act="back">もどる</button>` : '';
      if (x === 'sound') return Object.assign(o, { title: 'きょうの発音', body: topicBody(S[P.day - 1]), foot: `${back}<button class="btn go" id="go" data-act="next">次へ</button>` });
      if (x === 'drill') { d.q ||= makeDrill(S[P.day - 1], 5); return Object.assign(o, drillView(d.q), { title: 'きょうの発音', cnt: `${d.q.i + 1} / ${d.q.qs.length}`, v: (d.i + d.q.i / d.q.qs.length) / items.length }); }
      if (x === 'plus') return Object.assign(o, { title: '入れ替えに使える語', body: `<p class="say-p">${rich(day.plus.note)}</p><div class="ex">${day.plus.w.map(exCard).join('')}</div>`, foot: `${back}<button class="btn go" id="go" data-act="next">${nextLabel()}</button>` });
      const p = day.phrases[x], t = C.plain(p.w);
      return Object.assign(o, {
        cnt: `${x + 1} / 5`, auto: t,
        body: `<p class="ja">${esc(p.ja)}</p>${zh(p.w, { cls: 'big' })}${sayBtns(t, `${P.day}.${x}`)}<p class="note tip">${rich(p.tip)}</p><section><h3>語の意味</h3>${wordList(p.w)}</section>`,
        foot: `${back}<button class="btn go" id="go" data-act="next">まねして言えたら次へ</button>`,
      });
    },

    talk(d) {
      const k = L[P.day - 1].talk, n = k.lines.length, me = d.me, name = s => s === me ? 'あなた' : esc(s === 'a' ? k.a : k.b === 'あなた' ? '相手' : k.b);
      const play = d.mode === 'play', shown = play ? k.lines.slice(0, d.i + 1) : k.lines;
      const li = shown.map((l, i) => {
        const mine = l.s === me, hide = play && mine && i === d.i && !d.open, cur = (play && i === d.i) || (!play && d.i === i);
        return `<li class="${mine ? 'me' : ''}" ${cur ? 'id="cur"' : ''}><span class="who">${name(l.s)}</span>${hide ? `<div class="bub ask-me"><span class="t">${esc(l.ja)}</span></div>` : `<button class="bub ${cur ? 'cur' : ''}" data-act="line" data-i="${i}">${zh(l.w, { cls: 'sm', lines: false })}<span class="t">${esc(l.ja)}</span></button>`}</li>`;
      }).join('');
      const mine = play && k.lines[d.i] && k.lines[d.i].s === me;
      const head = `<div class="stack tight"><h2>${esc(k.title)}</h2><p>${esc(k.setting)}</p>${play ? `<p class="ask">${!mine ? '相手のせりふを聞きましょう。' : d.open ? 'お手本と聞き比べて、もう一度言ってみましょう。' : 'あなたの番です。日本語を見て、中国語で言ってみましょう。'}</p>` : d.mode === 'end' ? `<p class="ask">最後まで話せました。役を入れ替えると、相手のせりふも練習できます。</p>` : '<p class="ask">まず通して聞き、次に「あなた」の役で話します。ふきだしを押すと、その文だけ聞けます。</p>'}</div>`;
      return {
        title: '会話', cnt: play ? `${d.i + 1} / ${n}` : '', v: play ? (d.i + 1) / (n + 1) : d.mode === 'end' ? 1 : 0, key: `t${d.mode}`, body: `${head}<ol class="talk">${li}</ol>${d.mode === 'end' ? `<button class="btn" id="swap" data-act="swap">役を入れ替えて練習する</button>` : ''}`,
        foot: play ? (mine ? (d.open ? `<button class="btn" id="hear" data-act="line" data-i="${d.i}">${ic('play')}もう一度</button><button class="btn go" id="go" data-act="tnext">次へ</button>` : `<button class="btn go" id="go" data-act="topen">答えを見る</button>`) : `<button class="btn" id="hear" data-act="line" data-i="${d.i}">${ic('play')}もう一度</button><button class="btn go" id="go" data-act="tnext">次へ</button>`)
          : d.mode === 'end' ? `<button class="btn" id="again" data-act="role">もう一度</button><button class="btn go" id="go" data-act="next">${nextLabel()}</button>`
            : `<button class="btn" id="all" data-act="all">${talkRun ? ic('stop') + 'とめる' : ic('play') + '通しで聞く'}</button><button class="btn go" id="go" data-act="role">役になって話す</button>`,
        extra: d.mode === 'read' ? `<button class="btn text" id="skip" data-act="next">話す練習をとばして進む</button>` : '',
      };
    },

    speak(d) {
      const p = L[P.day - 1].phrases[d.i], t = C.plain(p.w), r = d.r[d.i], self = d.self || !ear.ok || !pf().mic;
      const why = !ear.ok ? 'いま開いている画面では音声認識を使えないため、自分で確かめる方式にしています。Safari か Chrome で開くと、マイクで判定できることがあります。' : !pf().mic ? 'マイクを使わない設定です。お手本と聞き比べて、自分で確かめましょう。' : 'マイクを使わずに進めます。お手本と聞き比べて、自分で確かめましょう。';
      let mid;
      if (self) mid = `<p class="note">${why}</p>`;
      else {
        const msg = !r ? '' : r.err ? `<div class="judge bad" role="status"><p class="v">${esc(r.msg)}</p>${r.deny ? '<p class="small">許可したのに使えないときは、Safari か Chrome で開いてください。</p>' : ''}${r.self ? `<button class="btn" id="self" data-act="self">マイクを使わずに進める</button>` : ''}</div>`
          : `<div class="judge ${r.ratio < 0.6 ? 'bad' : ''}" role="status"><p class="v">${r.ratio >= 0.85 ? ic('ok') + 'しっかり伝わりました' : r.ratio >= 0.6 ? 'だいたい伝わりました' : 'うまく聞き取れませんでした'}</p><p>聞き取られた言葉: <span class="z" lang="zh-CN" style="font-size:20px">${esc(r.heard)}</span></p>${r.ratio < 0.85 ? '<p class="small">下線の字が、違う音に聞こえたところです。お手本を聞いて、その部分だけ言い直してから続けて言ってみましょう。</p>' : ''}</div>`;
        mid = `<button class="mic ${d.live ? 'live' : ''}" id="mic" data-act="mic" aria-label="${d.live ? '話し終わったら押す' : '話す'}">${ic(d.live ? 'stop' : 'mic')}</button><p class="ask" style="text-align:center" id="part" aria-live="polite">${d.live ? '聞いています。話し終わったら押してください。' : r ? 'もう一度話すときは、ボタンを押します。' : 'ボタンを押して、話してください。'}</p>${msg}`;
      }
      return {
        title: '発話チェック', cnt: `${d.i + 1} / 5`, v: d.i / 5, key: 's' + d.i, auto: '',
        body: `<p class="ja">${esc(p.ja)}</p>${zh(p.w, { cls: 'big', marks: r && r.marks })}<div class="btns"><button class="btn" id="hear" data-act="say" data-t="${esc(t)}">${ic('play')}お手本</button><button class="btn" id="slow" data-act="say" data-slow="1" data-t="${esc(t)}">ゆっくり聞く</button></div>${mid}`,
        foot: self ? `<button class="btn go" id="go" data-act="next">${d.i === 4 ? nextLabel() : '言えたら次へ'}</button>` : `<button class="btn ${r && r.ratio >= 0.6 ? 'go' : ''}" id="go" data-act="next">${d.i === 4 ? nextLabel() : r && !r.err ? '次へ' : 'とばして次へ'}</button>`,
      };
    },

    quiz(d) {
      const q = d.qs[d.i], done = d.sel != null, again = d.round > 1 && d.i === 0 && !done ? '<p class="note">さっき間違えた問題です。もう一度やってみましょう。</p>' : '', o = { title: d.round > 1 ? '間違えた問題' : '確認クイズ', cnt: `${d.i + 1} / ${d.qs.length}`, v: d.i / d.qs.length, key: `q${d.round}.${d.i}` };
      const right = done && (q.kind === 'order' ? d.sel === true : d.sel === q.ans), foot = done ? `<button class="btn go" id="go" data-act="qnext">次へ</button>` : '';
      const ans = () => { // 答え合わせ
        if (!done) return '';
        if (q.kind === 'tone') return verdict(right, zh([[q.zh, q.opts[q.ans], q.ja]]), q.ja, q.zh);
        const p = phraseOf(q.id);
        return verdict(right, zh(p.w, { cls: 'sm', lines: false }), p.ja, C.plain(p.w));
      };
      const opts = f => `<div class="opts" role="group" aria-label="選択肢">${q.opts.map((x, i) => `<button id="a${i}" data-act="pick" data-i="${i}" ${done ? 'disabled' : ''} class="${!done ? '' : i === q.ans ? 'ok' : i === d.sel ? 'ng' : 'dim'}">${f(x)}${done && i === q.ans ? ic('ok') : done && i === d.sel ? ic('x') : ''}</button>`).join('')}</div>`;
      o.res = ans();
      if (q.kind === 'listen') return Object.assign(o, { auto: done ? '' : q.zh, body: `${again}<p class="ask">聞こえた文の意味はどれですか。</p><button class="ear" id="hear" data-act="say" data-t="${esc(q.zh)}" aria-label="もう一度聞く">${ic('play')}</button><button class="btn" style="justify-self:center" id="slow" data-act="say" data-slow="1" data-t="${esc(q.zh)}">ゆっくり聞く</button>${opts(x => `<span>${esc(x)}</span>`)}`, foot: foot || skip() });
      if (q.kind === 'pick') return Object.assign(o, { body: `${again}<p class="ask">中国語で何と言いますか。</p><p class="ja l">${esc(phraseOf(q.id).ja)}</p>${opts(x => zh(x, { cls: 'sm', lines: false }))}`, foot: foot || skip() });
      if (q.kind === 'tone') return Object.assign(o, { auto: done || !canHear() ? '' : q.zh, body: `${again}<p class="ask">正しい声調はどれですか。</p><div class="stack center"><span lang="zh-CN" style="font-size:52px;line-height:1.2">${esc(q.zh)}</span><span>${esc(q.ja)}</span>${canHear() ? `<button class="btn" id="hear" data-act="say" data-t="${esc(q.zh)}">${ic('play')}聞く</button>` : ''}</div>${opts(x => `<span class="y">${esc(x)}</span>`)}`, foot: foot || skip() });
      return Object.assign(o, {
        body: `${again}<p class="ask">語を順に押して、文を作りましょう。</p><p class="ja l">${esc(phraseOf(q.id).ja)}</p><div class="slot" aria-label="作った文">${d.put.map((k, i) => `<button class="tk" lang="zh-CN" data-act="unput" data-i="${i}" ${done ? 'disabled' : ''}>${esc(q.ts[k])}</button>`).join('')}</div><div class="pool" aria-label="使える語">${q.mix.map(k => `<button class="tk ${d.put.includes(k) ? 'used' : ''}" lang="zh-CN" id="tk${k}" data-act="put" data-i="${k}" ${done || d.put.includes(k) ? 'disabled' : ''}>${esc(q.ts[k])}</button>`).join('')}</div>`,
        foot: foot || `<button class="btn" id="giveup" data-act="qskip">わからない</button><button class="btn go" id="go" data-act="check" ${d.put.length === q.ts.length ? '' : 'disabled'}>答え合わせ</button>`,
      });
    },

    done() {
      const e = rec(P.day), sc = e.score ?? 1, s = stampOf(sc), n = curDay(), dues = dueIds().length, str = C.streak(st.log, today());
      const say = `「<span lang="zh-CN">${s}</span>」` + { 优: 'は、中国の先生がよくできた宿題に付ける評価です。', 良: 'は「よくできました」にあたる評価です。間違えたフレーズは、あしたの復習でもう一度出ます。', 阅: 'は「見ました」のしるしです。間違えたフレーズは復習で戻ってくるので、安心して先へ進めます。' }[s];
      return {
        title: `${P.day}日目`, v: 1, key: 'done', body: `<div class="stack center" style="padding-top:12px;gap:22px"><span class="stamp" lang="zh-CN" aria-hidden="true">${s}</span><h1>${P.day}日目が終わりました</h1><p>${say}</p></div>
          <dl class="nums"><div><dt>クイズの正解</dt><dd>${Math.round(sc * 100)}<small>%</small></dd></div><div><dt>連続日数</dt><dd>${str}<small>日</small></dd></div><div><dt>きょうの学習</dt><dd>${Math.max(1, Math.round((logDay().sec || 0) / 60))}<small>分</small></dd></div></dl>
          <div class="note"><p><strong>きょう言えるようになったこと</strong></p><p>${esc(L[P.day - 1].goal)}</p></div>${n ? `<p>つぎは${n}日目「${esc(L[n - 1].title)}」です。</p>` : '<p>これで90日のレッスンがすべて終わりました。おつかれさまでした。</p>'}`,
        foot: `<button class="btn go" id="go" data-act="close">ホームへ戻る</button>`,
      };
    },

    topic(d) {
      const s = S[d.i];
      if (d.q) return Object.assign(drillView(d.q), { title: s.title, cnt: `${Math.min(d.q.i + 1, d.q.qs.length)} / ${d.q.qs.length}`, v: d.q.i / d.q.qs.length });
      const k = drillOf(s);
      return { title: '発音', cnt: `${d.i + 1} / ${S.length}`, key: 'topic' + d.i, body: topicBody(s), foot: `<button class="btn" id="back" data-act="close">閉じる</button>${k ? `<button class="btn go" id="go" data-act="drill">${s.pick ? '読みのクイズ' : '聞き分けに挑戦'}</button>` : ''}` };
    },
    tone(d) { return Object.assign(drillView(d), { title: '声調あてドリル', cnt: `${Math.min(d.i + 1, d.qs.length)} / ${d.qs.length}`, v: d.i / d.qs.length }); },
  };
  const skip = () => `<button class="btn" id="giveup" data-act="qskip">わからない</button>`;
  const verdict = (ok, z, ja, t) => `<div class="judge ${ok ? '' : 'bad'}" role="status"><p class="v">${ok ? ic('ok') + '正解です' : '正しくはこちらです'}</p>${t ? `<button class="rnd" data-act="say" data-t="${esc(t)}" aria-label="もう一度聞く">${ic('play')}</button>` : ''}<div class="a">${z}${ja ? `<p>${esc(ja)}</p>` : ''}</div></div>`;
  const topicBody = s => `<div class="stack tight"><h2>${esc(s.title)}</h2><p class="ask">${esc(s.sub)}</p></div>` + s.body.map(b => b.p ? `<p class="${b.p.includes('{') ? 'say-p' : ''}">${rich(b.p)}</p>` : b.ls ? `<ul class="ls">${b.ls.map(([a, t]) => `<li><b>${esc(a)}</b><span>${esc(t)}</span></li>`).join('')}</ul>` : `<div class="ex ${b.ex.some(x => [...x[0]].length > 3) ? 'long' : ''}">${b.ex.map(exCard).join('')}</div>`).join('');
  function drillView(q) {
    if (q.i >= q.qs.length) {
      const r = q.right / q.qs.length;
      return { key: 'dend', body: `<div class="stack center" style="padding-top:20px"><h2>${q.qs.length}問中 ${q.right}問 正解</h2><p>${r >= 0.9 ? '耳がよく慣れています。' : r >= 0.6 ? 'だいぶ聞き分けられています。間違えた音を、声に出してまねしてみましょう。' : '最初は聞き分けられなくて当然です。毎日少しずつ聞くと、違いがわかるようになります。'}</p></div>`, foot: `<button class="btn" id="again" data-act="dagain">もう一度</button><button class="btn go" id="go" data-act="close">閉じる</button>` };
    }
    const x = q.qs[q.i], done = q.sel != null, ok = q.sel === x.ans;
    const cls = i => !done ? '' : i === x.ans ? 'ok' : i === q.sel ? 'ng' : 'dim';
    const opts = x.tone ? [1, 2, 3, 4].map((t, i) => `<button class="tn ${cls(i)}" id="a${i}" data-act="dpick" data-i="${i}" ${done ? 'disabled' : ''}>${line([[5, 5], [3, 5], [2, 1, 4], [5, 1]][i])}<span>第${t}声</span></button>`).join('')
      : x.opts.map((o, i) => `<button class="${cls(i)}" id="a${i}" data-act="dpick" data-i="${i}" ${done ? 'disabled' : ''}>${o.z ? zh([[o.z, o.y, '']]) : `<span class="y">${esc(o.y)}</span>`}</button>`).join('');
    return {
      key: 'd' + q.i, auto: done ? '' : x.say || '',
      body: `<p class="ask">${x.tone ? '何声に聞こえますか。' : x.show ? '正しい読みはどちらですか。' : 'どちらが聞こえましたか。'}</p>${x.show ? `<p class="center" lang="zh-CN" style="font-size:52px;line-height:1.2;text-align:center">${esc(x.show)}</p>` : `<button class="ear" id="hear" data-act="say" data-t="${esc(x.say)}" aria-label="もう一度聞く">${ic('play')}</button>`}<div class="opts two">${opts}</div>`,
      res: !done ? '' : x.tone ? verdict(ok, zh([x.w]), x.w[2], x.say) : x.show ? verdict(ok, zh([[x.show, x.opts[x.ans].y, '']]), '', x.show) : verdict(ok, `<div class="btns">${x.opts.map(o => `<button class="btn" data-act="say" data-t="${esc(o.z)}">${ic('play')}<span lang="zh-CN" style="font-size:22px">${esc(o.z)}</span> ${esc(o.y)}</button>`).join('')}</div>`, '', ''),
      foot: done ? `<button class="btn go" id="go" data-act="dnext">次へ</button>` : `<button class="btn" id="giveup" data-act="dskip">わからない</button>`,
    };
  }

  // ---------- 描画 ----------
  function applyPrefs() { document.documentElement.classList.toggle('nopy', !pf().pinyin); }
  let drawnOn = '';
  function draw() {
    drawnOn = today();
    const v = $('#view'), id = document.activeElement && v.contains(document.activeElement) ? document.activeElement.id : '';
    v.innerHTML = V[ui.tab]();
    $('#tabs').innerHTML = TABS.map(([k, l, i]) => `<a href="#${k}" ${k === ui.tab ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span></a>`).join('');
    if (id && document.getElementById(id)) document.getElementById(id).focus({ preventScroll: true });
  }
  function drawP(quiet) {
    const el = $('#player'), v = W[P.step](P.d), same = P.key === P.step + v.key, act = document.activeElement, id = act && el.contains(act) ? act.id : '';
    const old = $('.body', el), top = same && old ? old.scrollTop : 0;
    const segs = P.steps && P.steps.length > 1 ? P.steps : [P.step], at = P.step === 'done' ? segs.length : segs.indexOf(P.step);
    el.innerHTML = `<header class="head"><button class="x" data-act="close" aria-label="中断して戻る">${ic('x')}</button><span class="ttl">${P.day && P.step !== 'done' ? `${P.day}日目 ` : ''}${esc(v.title)}</span><span class="cnt">${v.cnt || ''}</span><div class="prog" aria-hidden="true">${segs.map((_, i) => `<i style="--v:${i < at ? 100 : i === at ? Math.round((v.v || 0) * 100) : 0}%"></i>`).join('')}</div></header><div class="body" tabindex="-1"><div class="page">${v.body}${v.extra || ''}</div></div><footer class="foot">${v.res || ''}<div class="bar">${v.foot}</div></footer>`;
    P.key = P.step + v.key;
    const b = $('.body', el);
    b.scrollTop = top;
    const f = same && id && document.getElementById(id);
    if (f && !f.disabled) f.focus({ preventScroll: true }); else b.focus({ preventScroll: true });
    if (!same && v.auto && !quiet && canHear()) say(v.auto, { btn: document.getElementById('hear') });
    if (P.kind === 'lesson' && P.step !== 'done') { dev.run = { day: P.day, step: P.step, steps: P.steps, queue: P.queue, date: P.date, d: Object.assign({}, P.d, { live: false }) }; saveDev(); }
  }
  const showCur = () => { const c = $('#player #cur'); if (c) c.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

  // ---------- レッスンの進行 ----------
  let tabBack = 'today', clock = 0;
  function tick(stop) { // 操作の間隔を学習時間に足す(1回の空きは最大60秒まで)
    const t = now();
    if (P && clock) { const e = logDay(); e.sec = Math.round((e.sec || 0) + Math.min(60, (t - clock) / 1000)); }
    clock = P && !stop ? t : 0;
  }
  function openP(p) {
    hush(); stopTalk(); closeDlg(); noToast();
    P = p; clock = now();
    if (location.hash !== '#lesson') { tabBack = ui.tab; location.hash = 'lesson'; }
    $('#app').inert = true; $('#player').hidden = false;
    drawP();
  }
  function startStep(day, steps, queue) {
    const step = queue[0], s = dev.run, reuse = s && s.day === day && s.step === step && s.date === today() && s.d && valid(step, day, s.d);
    openP({ kind: 'lesson', day, step, steps, queue: queue.slice(1), date: today(), d: reuse ? s.d : INIT[step](day) });
  }
  // 途中の状態が、いまの教材で開けるかを確かめる
  function valid(step, day, d) {
    try {
      if (step === 'review') return Array.isArray(d.ids) && d.i < d.ids.length && d.ids.every(id => phraseOf(id) && st.cards[id]);
      if (step === 'learn') return d.i < lessonItems(day).length;
      if (step === 'talk') return ['read', 'play', 'end'].includes(d.mode) && d.i < L[day - 1].talk.lines.length;
      if (step === 'speak') return d.i < 5 && !!d.r;
      if (step === 'quiz') return Array.isArray(d.qs) && d.i < d.qs.length && d.qs.every(q => q.kind === 'tone' || phraseOf(q.id)) && (canHear() || d.qs.every(q => q.kind !== 'listen'));
    } catch { /* 壊れていれば最初から */ }
    return false;
  }
  function lesson(day) {
    const t = todo(day), q = t.length && !isDone(day) ? t : ['learn', 'talk', 'speak', 'quiz'];
    startStep(day, isDone(day) ? q : STEPS.map(s => s[0]).filter(s => s !== 'review' || q.includes('review') || (st.days[day] && st.days[day].s.review)), q);
  }
  function finish() { // いまの段階を終える
    hush(); stopTalk();
    if (P.kind !== 'lesson') { save(); return closeP(); }
    const e = rec(P.day), was = !!e.done, t = today();
    e.s[P.step] = 1; e.t = now();
    if (!st.start) st.start = t;
    logDay().ok = 1;
    if (P.step === 'learn') L[P.day - 1].phrases.forEach((_, i) => { const id = `${P.day}.${i}`, c = st.cards[id]; if (!c || !c.d) st.cards[id] = Object.assign(C.newCard(t, now()), c && c.f ? { f: 1 } : {}); });
    const all = ['learn', 'talk', 'speak', 'quiz'].every(k => e.s[k]);
    if (all && !was) e.done = t;
    dev.run = null; saveDev(); tick(); save();
    if (P.queue.length) { const q = P.queue; P = Object.assign(P, { step: q[0], queue: q.slice(1), d: INIT[q[0]](P.day), key: '' }); drawP(); }
    else if (all && (!was || P.steps.length > 1)) { P.step = 'done'; P.d = {}; P.key = ''; drawP(); }
    else { const name = STEPS.find(s => s[0] === P.step)[1]; closeP(); toast(`「${name}」が終わりました。`); }
  }
  function closeP(fromHash) {
    if (!P) return;
    hush(); stopTalk(); if (ear.rec) { try { ear.rec.abort(); } catch { /* 終わっていれば何もしない */ } }
    tick(true); P = null; save();
    $('#player').hidden = true; $('#player').innerHTML = ''; $('#app').inert = false;
    if (!fromHash && location.hash === '#lesson') location.hash = tabBack;
    ui.month = 0; draw(); $('#view').scrollTop = 0;
    const c = $('#cta') || $('#view'); c.focus({ preventScroll: true });
  }

  // 会話を続けて再生する
  let talkRun = 0;
  function stopTalk() { talkRun = 0; }
  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function playAll() {
    const id = talkRun = Math.random(), k = L[P.day - 1].talk;
    for (let i = 0; i < k.lines.length; i++) {
      if (talkRun !== id || !P || P.step !== 'talk') return;
      P.d.i = i; drawP(true); showCur();
      const r = await say(C.plain(k.lines[i].w), { who: k.lines[i].s });
      if (talkRun !== id || !P || P.step !== 'talk') return;
      if (r !== true) break;
      await pause(260);
    }
    if (talkRun === id && P && P.step === 'talk') { talkRun = 0; P.d.i = -1; drawP(true); }
  }
  // 役の練習: 相手の番は自動で話し、自分の番で止まる
  async function roleStep() {
    const d = P.d, k = L[P.day - 1].talk, l = k.lines[d.i];
    drawP(true); showCur();
    if (l.s === d.me) return;
    const id = talkRun = Math.random(), r = await say(C.plain(l.w), { who: l.s });
    if (talkRun !== id || !P || P.step !== 'talk' || P.d !== d || d.mode !== 'play') return;
    if (r === true) { await pause(350); if (talkRun === id && P && P.d === d && d.mode === 'play') roleNext(); }
  }
  function roleNext() {
    const d = P.d; stopTalk(); hush();
    if (d.i + 1 >= L[P.day - 1].talk.lines.length) { d.mode = 'end'; d.i = -1; d.open = false; return drawP(true); }
    d.i++; d.open = false; roleStep();
  }

  async function doMic() {
    const p = P, d = P.d, i = d.i, w = L[P.day - 1].phrases[i].w;
    if (d.live) { if (ear.rec) { try { ear.rec.stop(); } catch { /* 自動で終わる */ } } return; }
    d.live = true; delete d.r[i];
    const wait = listen(t => { const e = $('#part'); if (e && P === p) e.textContent = t; });
    drawP(true);
    const { heard, err } = await wait;
    d.live = false;
    if (P !== p || p.d !== d || d.i !== i) return;
    if (heard.length) {
      const j = C.judge(w, heard, c => READ.get(c));
      d.r[i] = { ratio: j.ratio, marks: j.ratio >= 0.999 ? null : j.marks, heard: j.heard }; ear.miss = 0;
    } else {
      const no = err === 'not-allowed' || err === 'service-not-allowed';
      d.r[i] = { err: err || 'none', deny: no, self: no || ++ear.miss > 1 || ['audio-capture', 'network', 'language-not-supported', 'unsupported'].includes(err), msg: no ? 'マイクを使えませんでした。' : err === 'audio-capture' ? 'マイクが見つかりません。' : err === 'network' ? '通信できず、聞き取れませんでした。' : err === 'language-not-supported' ? 'この端末は中国語の聞き取りに対応していません。' : '声を聞き取れませんでした。もう少し大きな声で話してみましょう。' };
    }
    tick(); drawP(true);
    const m = $('#player .judge'); if (m) m.scrollIntoView({ block: 'nearest' });
  }
  function mark(q, ok) { // クイズの結果を記録する(最初の1回だけ)
    const d = P.d;
    if (d.round === 1) {
      d.total++; if (ok) d.right++;
      if (!ok && q.id && st.cards[q.id] && st.cards[q.id].d) { st.cards[q.id] = C.grade(st.cards[q.id], 0, today(), now()); save(); }
    }
    if (!ok) d.wrong.push(d.i);
  }

  // ---------- 操作 ----------
  const A = {
    say(b) { stopTalk(); say(b.dataset.t, { slow: !!b.dataset.slow, btn: b }); },
    dlgx: closeDlg,
    lesson(b) { lesson(+b.dataset.day); },
    step(b) { const n = +b.dataset.day, s = b.dataset.step; startStep(n, [s], [s]); },
    review() { openP({ kind: 'review', step: 'review', steps: null, d: INIT.review(), date: today() }); },
    close() { closeP(); },
    month(b) { ui.month = +b.dataset.m; draw(); },
    day(b) {
      const n = +b.dataset.day, d = L[n - 1], on = isDone(n), cur = curDay();
      openDlg(`${n}日目 ${esc(d.title)}`, `<p>${esc(d.goal)}</p><ul class="list">${d.phrases.map(p => `<li class="r"><div><span class="z" lang="zh-CN">${esc(C.plain(p.w))}</span><span class="y">${esc(pyText(p.w))}</span><span class="j">${esc(p.ja)}</span></div><button class="rnd" data-act="say" data-t="${esc(C.plain(p.w))}" aria-label="${esc(p.ja)} の中国語を聞く">${ic('play')}</button></li>`).join('')}</ul>${cur && n > cur ? `<p class="small">まだ先のレッスンです。先に学んでも、「きょう」の画面では飛ばした日から順に進めます。</p>` : ''}<button class="btn go wide" id="go" data-act="lesson" data-day="${n}">${on ? 'もう一度学ぶ' : st.days[n] && Object.keys(st.days[n].s).length ? 'つづきから始める' : 'このレッスンを始める'}</button>`);
    },
    mode(b) { ui.mode = b.dataset.m; if (ui.mode === 'word' && (ui.f === 'weak' || ui.f === 'star')) ui.f = ''; ui.more = 40; ui.open = ''; draw(); },
    filter(b) { ui.f = b.dataset.f; ui.more = 40; ui.open = ''; draw(); },
    more() { ui.more += 60; $('#found').innerHTML = found(); },
    open(b) { ui.open = ui.open === b.dataset.id ? '' : b.dataset.id; $('#found').innerHTML = found(); const e = document.getElementById('o-' + b.dataset.id); if (e) e.focus({ preventScroll: true }); },
    star(b) {
      const id = b.dataset.id, c = Object.assign({ l: 1, n: 0, x: 0 }, st.cards[id]);
      if (c.f) delete c.f; else c.f = 1;
      c.t = now(); st.cards[id] = c; save();
      b.setAttribute('aria-pressed', !!c.f);
    },
    tone() { openP({ kind: 'tone', step: 'tone', d: makeTone() }); if (!canHear()) voiceHelp(); },
    topic(b) { openP({ kind: 'topic', step: 'topic', d: { i: +b.dataset.i, q: null } }); },
    drill() { P.d.q = makeDrill(S[P.d.i], 6); drawP(); },
    dagain() { if (P.kind === 'tone') P.d = makeTone(); else P.d.q = makeDrill(S[P.d.i], 6); P.key = ''; drawP(); },
    dpick(b) { const q = P.d.q || P.d, x = q.qs[q.i]; q.sel = +b.dataset.i; if (q.sel === x.ans) q.right++; hush(); drawP(true); if ((x.after || q.sel !== x.ans) && canHear()) say(x.after || x.say); },
    dskip() { const q = P.d.q || P.d, x = q.qs[q.i]; q.sel = -1; hush(); drawP(true); if (canHear()) say(x.after || x.say); },
    dnext() { const q = P.d.q || P.d; q.i++; q.sel = null; if (P.step === 'learn' && q.i >= q.qs.length) { P.d.q = null; return A.next(); } if (q.i >= q.qs.length) { logDay().ok = 1; save(); } drawP(); },
    // 進む・戻る
    next() {
      const d = P.d; stopTalk(); hush();
      if (P.step === 'learn') { if (d.i + 1 >= lessonItems(P.day).length) return finish(); d.i++; }
      else if (P.step === 'speak') { if (d.i >= 4) return finish(); d.i++; }
      else return finish();
      drawP();
    },
    back() { const d = P.d; if (d.i > 0) { d.i--; d.q = null; if (lessonItems(P.day)[d.i] === 'drill') d.i--; } drawP(); },
    // 復習
    reveal() { P.d.open = true; drawP(); },
    grade(b) {
      const d = P.d, id = d.ids[d.i], g = +b.dataset.g;
      if (!d.re[id]) { st.cards[id] = C.grade(st.cards[id] || C.newCard(today(), 0), g, today(), now()); const e = logDay(); e.rev = (e.rev || 0) + 1; }
      if (g === 0 && (d.re[id] || 0) < 2) { d.re[id] = (d.re[id] || 0) + 1; d.ids.push(id); }
      save(); d.open = false; d.i++;
      if (d.i >= d.ids.length) { logDay().ok = 1; const n = new Set(d.ids).size, free = P.kind === 'review'; finish(); if (free) toast(`${n}フレーズを復習しました。`); return; }
      drawP();
    },
    // 会話
    line(b) {
      const i = +b.dataset.i, l = L[P.day - 1].talk.lines[i];
      if (talkRun && P.d.mode === 'read') { P.d.i = -1; stopTalk(); drawP(true); b = $(`#player [data-act=line][data-i="${i}"]`); }
      stopTalk(); say(C.plain(l.w), { who: l.s, btn: b });
    },
    all() { if (talkRun) { stopTalk(); hush(); P.d.i = -1; drawP(true); } else if (!canHear()) voiceHelp(); else playAll(); },
    role() { stopTalk(); hush(); Object.assign(P.d, { mode: 'play', i: 0, open: false }); roleStep(); $('#player .body').scrollTop = 0; },
    swap() { P.d.me = P.d.me === 'b' ? 'a' : 'b'; A.role(); },
    topen() { const l = L[P.day - 1].talk.lines[P.d.i]; P.d.open = true; drawP(true); showCur(); if (canHear()) say(C.plain(l.w), { who: l.s }); },
    tnext() { roleNext(); },
    // 発話チェック
    mic() {
      if (dev.mic || P.d.live) return doMic();
      openDlg('マイクの使い方', `<p>お手本をまねて話すと、どう聞き取られたかを文字で確かめられます。</p><p class="note">話した声は、文字に変えるためにブラウザの提供元（Google や Apple など）へ送られます。このアプリが声を保存することはありません。</p><p class="small">次の画面で許可を求められたら「許可」を選んでください。ページが読み込み直されたときは、同じところから再開できます。</p><div class="btns"><button class="btn" data-act="micno">使わない</button><button class="btn go" data-act="micyes">マイクを使う</button></div>`);
    },
    micyes() { dev.mic = true; saveDev(); closeDlg(); doMic(); },
    micno() { closeDlg(); A.self(); },
    self() { P.d.self = true; drawP(true); },
    // クイズ
    pick(b) { const d = P.d, q = d.qs[d.i], i = +b.dataset.i; if (d.sel != null) return; d.sel = i; mark(q, i === q.ans); hush(); drawP(true); after(q); },
    qskip() { const d = P.d, q = d.qs[d.i]; if (d.sel != null) return; d.sel = q.kind === 'order' ? false : -1; mark(q, false); hush(); drawP(true); after(q); },
    put(b) { const d = P.d; d.put.push(+b.dataset.i); drawP(true); },
    unput(b) { const d = P.d; d.put.splice(+b.dataset.i, 1); drawP(true); },
    check() { const d = P.d, q = d.qs[d.i]; if (d.sel != null || d.put.length !== q.ts.length) return; d.sel = q.ok.includes(d.put.map(k => q.ts[k]).join('|')); mark(q, d.sel); hush(); drawP(true); after(q); },
    qnext() {
      const d = P.d; d.i++; d.sel = null; d.put = [];
      if (d.i >= d.qs.length) {
        if (d.round === 1) { const e = rec(P.day); e.score = Math.max(e.score ?? 0, d.total ? d.right / d.total : 1); e.t = now(); }
        if (!d.wrong.length || d.round >= 3) return finish();
        d.qs = d.wrong.map(k => d.qs[k]); d.wrong = []; d.i = 0; d.round++;
      }
      drawP();
    },
    // 設定
    speed(b) { setPref('speed', b.dataset.v); draw(); say('我们说中文吧！'); },
    cap(b) { setPref('cap', +b.dataset.v); draw(); },
    pinyin() { setPref('pinyin', !pf().pinyin); applyPrefs(); draw(); },
    async backup() {
      const t = JSON.stringify(st);
      let ok = false;
      try { await navigator.clipboard.writeText(t); ok = true; } catch { /* 下で手動のコピーを案内する */ }
      openDlg(ok ? 'コピーしました' : 'バックアップ', `<p>${ok ? 'メモアプリや自分宛てのメールなどに貼り付けて、保管してください。' : '下の文字をすべて選んでコピーし、メモアプリなどに保管してください。'}</p><textarea id="bktext" readonly aria-label="バックアップの文字">${esc(t)}</textarea>`);
      if (!ok) $('#bktext').select();
    },
    restore() { openDlg('バックアップを読み込む', `<p>保管しておいたバックアップの文字を貼り付けてください。いまの記録と置き換わります。</p><textarea id="rstext" aria-label="バックアップの文字" autocomplete="off" spellcheck="false"></textarea><p class="small" id="rsmsg" role="status"></p><button class="btn go wide" id="go" data-act="restore2">内容を確かめる</button>`); },
    restore2(b) {
      let s = null;
      try { s = C.clean(JSON.parse($('#rstext').value.trim())); } catch { s = null; }
      if (!s) { $('#rsmsg').textContent = '読み込めませんでした。文字が途中で切れていないか確かめてください。'; return; }
      const n = Object.values(s.days).filter(e => e.done).length, m = Object.values(s.cards).filter(c => c.d).length;
      if (b.dataset.sure !== JSON.stringify([n, m])) { $('#rsmsg').textContent = `終えた日数 ${n}日、習ったフレーズ ${m}個の記録です。いまの記録（${doneCount()}日）と置き換えてよければ、もう一度押してください。`; b.dataset.sure = JSON.stringify([n, m]); b.textContent = '置き換える'; return; }
      s.epoch = now(); st = s; dev.run = null; saveDev(); save(); applyPrefs(); closeDlg(); draw(); toast('バックアップを読み込みました。');
    },
    wipe() { openDlg('記録をすべて消す', `<p>終えた日数（${doneCount()}日）、復習の予定、お気に入りがすべて消えます。${cloud.ready ? 'アカウントに保存した記録も消えます。' : ''}元に戻せません。</p><div class="btns"><button class="btn" data-act="backup">先にバックアップ</button><button class="btn go" data-act="wipe2">すべて消す</button></div>`); },
    wipe2() { const p = st.prefs; st = C.blank(); st.epoch = now(); st.prefs = p; dev.run = null; saveDev(); save(); closeDlg(); ui.tab = 'today'; if (location.hash !== '#today') location.hash = 'today'; draw(); toast('記録を消しました。'); },
  };
  function after(q) { if (canHear()) say(q.kind === 'tone' ? q.zh : C.plain(phraseOf(q.id).w)); }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (P) tick();
    if (b && !b.disabled) {
      if (b.dataset.act === 'mic' && b.getAttribute('role') === 'switch') { setPref('mic', !pf().mic); return draw(); }
      return A[b.dataset.act](b);
    }
    if (!pf().pinyin) { const z = e.target.closest('.zh'); if (z) z.classList.toggle('peek'); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; ui.more = 40; ui.open = ''; $('#found').innerHTML = found(); } });
  document.addEventListener('change', e => { if (e.target.id === 'voice') { dev.voice = e.target.value; saveDev(); say('你好！很高兴认识你。'); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && P && !dlg.open) { e.preventDefault(); closeP(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { tick(true); stopTalk(); hush(); write(KEY, st); cloud.flush(); } else if (P) clock = now(); else if (drawnOn !== today()) draw(); });
  addEventListener('pagehide', () => { tick(true); write(KEY, st); });
  addEventListener('hashchange', route);
  function route() {
    const h = location.hash.slice(1);
    if (h === 'lesson') { if (!P) location.replace('#today'); return; }
    if (P) { tabBack = TABS.some(t => t[0] === h) ? h : 'today'; ui.tab = tabBack; return closeP(true); }
    const t = TABS.some(x => x[0] === h) ? h : 'today';
    if (t !== ui.tab) { hush(); noToast(); ui.month = 0; }
    ui.tab = t; draw(); $('#view').scrollTop = 0;
  }

  // ---------- 起動 ----------
  function boot(data) {
    applyPrefs();
    const run = (data && data.run) || dev.run, resume = location.hash === '#lesson' && run && run.date === today() && valid(run.step, run.day, run.d || {});
    if (resume) { // マイクの許可などで読み込み直されたときは、同じところから続ける
      ui.tab = 'today'; draw();
      P = { kind: 'lesson', day: run.day, step: run.step, steps: run.steps, queue: run.queue || [], date: run.date, d: run.d };
      if (P.step === 'talk') Object.assign(P.d, { mode: P.d.mode === 'end' ? 'end' : 'read', i: -1, open: false });
      clock = now(); $('#app').inert = true; $('#player').hidden = false; drawP(true);
    } else { if (location.hash === '#lesson') history.replaceState(null, '', '#today'); route(); }
    cloud.start();
  }
  const hot = window.claude && window.claude.hot;
  try { if (hot && hot.snapshot) hot.snapshot(() => ({ run: dev.run })); } catch { /* なくても動く */ }
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);

  // 漢字の書体は、画面を出したあとで読み込む(読めなければ端末の書体で表示する)
  const f = document.createElement('link');
  f.rel = 'stylesheet'; f.href = 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/lxgwwenkai-regular.css';
  document.head.append(f);
})();
