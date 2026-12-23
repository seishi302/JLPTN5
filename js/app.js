/* 日文 N5 漸進學習 — Main Offline-First SPA Controller */
(function () {
  const Store = window.N5Store;
  const Audio = window.N5Audio;
  const Examples = window.N5_EXAMPLES || {};
  const Readings = window.N5_READINGS || [];
  const Listenings = window.N5_LISTENINGS || [];

  const SPEEDS = [0.7, 0.85, 0.9, 1.0, 1.15];
  const viewEl = document.getElementById('appView');
  const titleEl = document.getElementById('topbarTitle');
  const toastEl = document.getElementById('toast');
  const modalRoot = document.getElementById('modalRoot');

  let currentRoute = 'home';
  let toastTimer = null;

  /* View-local state */
  const ui = {
    studyMode: 'flashcard', // 'flashcard' | 'mcq' | 'reading_quiz' | 'cloze'
    studyScope: 'due',      // 'due' | 'mistakes' | 'all' | '1'..'8'
    session: null,
    readingFilter: 'all',
    activeReadingId: null,
    readingAnswers: {},
    readingSubmitted: false,
    readingShowZh: false,
    listenMode: 'dialogue', // 'dialogue' | 'word_meaning' | 'word_jp'
    listenLevel: 'all',
    listenScope: 'all',
    listenSession: null,
    vocabSearch: '',
    vocabCat: '全部',
    vocabStatus: 'all',
    vocabLimit: 60
  };

  /* Helpers */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }
  window.showToast = showToast;

  function findExample(word) {
    return Examples[word.w] || Examples[word.w + '|' + word.r] || null;
  }

  function hasKanji(str) {
    return /[\u4e00-\u9faf]/.test(str || '');
  }

  function applyPrefs() {
    const p = Store.getState().prefs;
    document.body.setAttribute('data-furi', p.furi ? 'on' : 'off');
    document.documentElement.setAttribute('data-theme', p.theme === 'dark' ? 'dark' : 'light');
    const fBtn = document.getElementById('furiToggle');
    if (fBtn) fBtn.classList.toggle('on', Boolean(p.furi));
    Audio.setRate(p.rate || 0.9);
    Audio.setVoiceURI(p.voiceURI || '');
    const rl = document.getElementById('rateLabel');
    if (rl) rl.textContent = (p.rate || 0.9) + '×';
  }

  function updateNavBadges() {
    const stats = Store.getStats();
    const sbBadge = document.getElementById('sbDueBadge');
    const bnDot = document.getElementById('bnDueDot');
    if (sbBadge) {
      sbBadge.textContent = stats.due > 99 ? '99+' : String(stats.due);
      sbBadge.hidden = stats.due === 0;
    }
    if (bnDot) bnDot.hidden = stats.due === 0;
  }

  function setRoute(route, opts) {
    opts = opts || {};
    Audio.stop();
    closeModal();
    currentRoute = route;
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-nav') === route);
    });
    const titles = {
      home: '日文 N5 漸進學習',
      study: '漸進學習與字卡',
      reading: '閱讀理解訓練',
      listening: '聽力理解測驗',
      vocab: 'N5 單字總表',
      settings: '設定與備份'
    };
    titleEl.textContent = titles[route] || titles.home;

    if (opts.studyScope) ui.studyScope = String(opts.studyScope);
    if (opts.studyMode) ui.studyMode = opts.studyMode;
    if (opts.resetSession) ui.session = null;
    if (opts.listenMode) { ui.listenMode = opts.listenMode; ui.listenSession = null; }
    if (opts.vocabStatus) ui.vocabStatus = opts.vocabStatus;
    if (route === 'reading' && opts.openReading) {
      ui.activeReadingId = opts.openReading;
      ui.readingAnswers = {};
      ui.readingSubmitted = false;
      ui.readingShowZh = false;
    }

    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function render() {
    updateNavBadges();
    if (currentRoute === 'home') renderHome();
    else if (currentRoute === 'study') renderStudy();
    else if (currentRoute === 'reading') renderReading();
    else if (currentRoute === 'listening') renderListening();
    else if (currentRoute === 'vocab') renderVocab();
    else if (currentRoute === 'settings') renderSettings();
  }

  /* Icon helper */
  const ICON_SPEAKER = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

  /* ======================================================================
     1. HOME VIEW
     ====================================================================== */
  function renderHome() {
    const s = Store.getStats();
    const goal = s.daily.goal || 20;
    const todayCount = s.daily.reviewed + s.daily.quizzes;
    const pct = Math.min(100, Math.round((todayCount / goal) * 100));
    const r = 32;
    const circ = 2 * Math.PI * r;
    const offset = circ - (pct / 100) * circ;

    // Pick recommended stage (first non-mastered stage with unseen or due words)
    let recStage = Store.STAGES[0];
    for (const st of Store.STAGES) {
      const ss = Store.getStageStats(st.id);
      if (ss.studied < ss.total || ss.due > 0) {
        recStage = st;
        break;
      }
    }

    const stagesHtml = Store.STAGES.map((st) => {
      const ss = Store.getStageStats(st.id);
      const isRec = st.id === recStage.id;
      const isDone = ss.mastered === ss.total && ss.total > 0;
      return `
        <button class="stage-card ${isDone ? 'done' : (isRec ? 'recommended' : '')}" data-start-stage="${st.id}">
          <div class="stage-num">
            <small>S${st.id}</small>
            <span>${esc(st.icon)}</span>
          </div>
          <div class="stage-body">
            <div class="stage-title-row">
              <strong>${esc(st.title)}</strong>
              ${isDone ? '<span class="tag success">已精熟</span>' : (isRec ? '<span class="tag primary">建議進度</span>' : '')}
              ${ss.due > 0 ? `<span class="tag accent">待複習 ${ss.due}</span>` : ''}
            </div>
            <div class="stage-meta">${esc(st.desc)}・${ss.total} 字（已學 ${ss.studied}／熟記 ${ss.mastered}）</div>
            <div class="progress-track">
              <div class="progress-fill ${isDone ? 'green' : ''}" style="width:${ss.pct}%"></div>
            </div>
          </div>
        </button>
      `;
    }).join('');

    viewEl.innerHTML = `
      <section class="hero-card">
        <div class="hero-top">
          <div class="hero-greeting">
            <h1>${s.due > 0 ? `今日有 ${s.due} 字待複習` : '準備好今天的小練習了嗎？'}</h1>
            <p>${s.streak > 0 ? `已連續學習 ${s.streak} 天・` : ''}目前熟記 ${s.mastered} / ${s.total} 個 N5 單字</p>
          </div>
          <div class="ring-box" aria-label="今日目標進度 ${pct}%">
            <svg viewBox="0 0 78 78">
              <circle cx="39" cy="39" r="${r}" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="6.5"/>
              <circle cx="39" cy="39" r="${r}" fill="none" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
            </svg>
            <div class="ring-label">
              <strong>${todayCount}/${goal}</strong>
              <span>今日目標</span>
            </div>
          </div>
        </div>
        <div class="hero-stats">
          <div class="hero-stat">
            <div class="val">${s.mastered}</div>
            <div class="lbl">已熟記單字</div>
          </div>
          <div class="hero-stat">
            <div class="val">${s.readingDoneCount}/${s.readingTotal}</div>
            <div class="lbl">閱讀篇數</div>
          </div>
          <div class="hero-stat">
            <div class="val">${s.listeningCorrectCount}/${s.listeningTotal}</div>
            <div class="lbl">聽力答對</div>
          </div>
        </div>
        <div class="hero-actions">
          <button class="btn btn-white" id="heroPrimaryBtn">
            ${s.due > 0 ? `立即複習 (${s.due})` : `繼續：階段 ${recStage.id}`}
          </button>
          <button class="btn btn-glass" data-nav="listening">開始聽力練習</button>
        </div>
      </section>

      <section class="quick-grid" aria-label="快捷功能">
        <button class="quick-tile" id="qtFlash">
          <div class="tile-icon indigo jp">覚</div>
          <strong>間隔字卡</strong>
          <span>依記憶曲線安排複習</span>
        </button>
        <button class="quick-tile" data-nav="reading">
          <div class="tile-icon green jp">読</div>
          <strong>閱讀理解</strong>
          <span>${s.readingTotal} 篇短文與對話</span>
        </button>
        <button class="quick-tile" data-nav="listening">
          <div class="tile-icon amber jp">聴</div>
          <strong>聽力測驗</strong>
          <span>聽句・聽詞・慢速重播</span>
        </button>
        <button class="quick-tile" id="qtMistakes">
          <div class="tile-icon red jp">復</div>
          <strong>錯題加強</strong>
          <span>${s.mistakeCount > 0 ? `目前 ${s.mistakeCount} 個待補強` : '尚無錯題紀錄'}</span>
        </button>
      </section>

      <div class="section-head">
        <h2>漸進學習路徑（8 階段）</h2>
        <span class="sub">由淺入深・共 ${s.total} 字</span>
      </div>
      <section class="stage-grid">
        ${stagesHtml}
      </section>
    `;

    document.getElementById('heroPrimaryBtn').onclick = () => {
      if (s.due > 0) setRoute('study', { studyScope: 'due', studyMode: 'flashcard', resetSession: true });
      else setRoute('study', { studyScope: String(recStage.id), studyMode: 'flashcard', resetSession: true });
    };
    document.getElementById('qtFlash').onclick = () => {
      setRoute('study', { studyScope: s.due > 0 ? 'due' : String(recStage.id), studyMode: 'flashcard', resetSession: true });
    };
    document.getElementById('qtMistakes').onclick = () => {
      if (s.mistakeCount === 0) {
        showToast('太棒了！目前沒有需要補強的錯題');
        return;
      }
      setRoute('study', { studyScope: 'mistakes', studyMode: 'mcq', resetSession: true });
    };
    viewEl.querySelectorAll('[data-start-stage]').forEach((btn) => {
      btn.onclick = () => setRoute('study', { studyScope: btn.dataset.startStage, studyMode: 'flashcard', resetSession: true });
    });
    viewEl.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => setRoute(btn.dataset.nav);
    });
  }

  /* ======================================================================
     2. STUDY VIEW (Flashcard SRS / MCQ / Kanji Reading / Cloze)
     ====================================================================== */
  function buildStudySession() {
    const scope = ui.studyScope;
    const mode = ui.studyMode;
    let pool = [];

    if (mode === 'cloze') {
      const clozeWords = Store.WORDS.filter((w) => {
        const ex = findExample(w);
        if (!ex || !ex.blank) return false;
        if (scope === 'due' || scope === 'all') return true;
        if (scope === 'mistakes') return Store.getState().wordMistakes[w.id] > 0;
        return w.stage === Number(scope);
      });
      pool = shuffle(clozeWords.length >= 4 ? clozeWords : Store.WORDS.filter((w) => {
        const ex = findExample(w);
        return ex && ex.blank;
      })).slice(0, 12);
    } else if (mode === 'reading_quiz') {
      let base = scope === 'due'
        ? Store.getDueQueue()
        : scope === 'mistakes'
        ? Store.WORDS.filter((w) => Store.getState().wordMistakes[w.id] > 0)
        : scope === 'all'
        ? Store.WORDS
        : Store.WORDS.filter((w) => w.stage === Number(scope));
      base = base.filter((w) => hasKanji(w.w) && w.r !== w.w);
      if (base.length < 4) base = Store.WORDS.filter((w) => hasKanji(w.w) && w.r !== w.w);
      pool = shuffle(base).slice(0, 15);
    } else {
      pool = Store.getStudyQueue(scope === 'all' ? null : scope, mode === 'flashcard' ? 20 : 15);
      if (scope === 'all') pool = shuffle(Store.WORDS).slice(0, 15);
    }

    ui.session = {
      mode,
      scope,
      items: pool,
      idx: 0,
      flipped: false,
      answered: false,
      picked: -1,
      correct: 0,
      totalAnswered: 0,
      wrongIds: [],
      optionsCache: {}
    };
  }

  function makeMcqOptions(item, field) {
    const cacheKey = item.id + ':' + field;
    if (ui.session.optionsCache[cacheKey]) return ui.session.optionsCache[cacheKey];

    let samePool = Store.WORDS.filter((w) => w.id !== item.id && w.cat === item.cat && w[field] !== item[field]);
    if (field === 'w') {
      const clozeSame = Store.WORDS.filter((w) => w.id !== item.id && w.pos === item.pos && findExample(w)?.blank);
      if (clozeSame.length >= 3) samePool = clozeSame;
    }
    if (field === 'r') samePool = samePool.filter((w) => hasKanji(w.w) || w.r.length >= 2);
    if (samePool.length < 6 && field !== 'w') samePool = Store.WORDS.filter((w) => w.id !== item.id && w[field] !== item[field]);

    const distractors = shuffle(samePool).slice(0, 3);
    const opts = shuffle([item, ...distractors]).map((w) => ({
      word: w,
      label: field === 'm' ? w.m : field === 'r' ? w.r : (findExample(w)?.blank || w.w),
      isCorrect: w.id === item.id
    }));
    ui.session.optionsCache[cacheKey] = opts;
    return opts;
  }

  function renderStudyControls() {
    const stats = Store.getStats();
    const scopeOptions = [
      { id: 'due', label: `待複習 (${stats.due})` },
      { id: 'mistakes', label: `錯題本 (${stats.mistakeCount})` },
      { id: 'all', label: '全部隨機' },
      ...Store.STAGES.map((st) => ({ id: String(st.id), label: `階段${st.id}` }))
    ];
    return `
      <div class="seg-tabs mb-2" role="tablist">
        <button class="seg-tab ${ui.studyMode === 'flashcard' ? 'active' : ''}" data-smode="flashcard">字卡 SRS</button>
        <button class="seg-tab ${ui.studyMode === 'mcq' ? 'active' : ''}" data-smode="mcq">單字選擇</button>
        <button class="seg-tab ${ui.studyMode === 'reading_quiz' ? 'active' : ''}" data-smode="reading_quiz">漢字讀音</button>
        <button class="seg-tab ${ui.studyMode === 'cloze' ? 'active' : ''}" data-smode="cloze">例句填空</button>
      </div>
      <div class="chip-row mb-2" aria-label="篩選學習範圍">
        ${scopeOptions.map((o) => `<button class="chip ${String(ui.studyScope) === o.id ? 'active' : ''}" data-sscope="${o.id}">${esc(o.label)}</button>`).join('')}
      </div>
    `;
  }

  function bindStudyControls() {
    viewEl.querySelectorAll('[data-smode]').forEach((b) => {
      b.onclick = () => {
        ui.studyMode = b.dataset.smode;
        ui.session = null;
        Audio.stop();
        renderStudy();
      };
    });
    viewEl.querySelectorAll('[data-sscope]').forEach((b) => {
      b.onclick = () => {
        ui.studyScope = b.dataset.sscope;
        ui.session = null;
        Audio.stop();
        renderStudy();
      };
    });
  }

  function renderStudy() {
    if (!ui.session || ui.session.mode !== ui.studyMode || ui.session.scope !== ui.studyScope) {
      buildStudySession();
    }
    const ses = ui.session;
    const controls = renderStudyControls();

    if (!ses.items.length) {
      const msg = ui.studyScope === 'due'
        ? '目前沒有到期需要複習的單字，可以先去學習新階段或做閱讀測驗！'
        : ui.studyScope === 'mistakes'
        ? '太厲害了！錯題本目前是空的。'
        : '這個範圍目前沒有可練習的題目。';
      viewEl.innerHTML = controls + `
        <div class="card empty-state">
          <div class="emoji-jp">済</div>
          <p>${esc(msg)}</p>
          <div class="row-wrap" style="justify-content:center;margin-top:14px">
            <button class="btn btn-primary" id="emptyGoStage1">學習階段 1</button>
            <button class="btn btn-soft" data-nav="reading">去做閱讀理解</button>
          </div>
        </div>
      `;
      bindStudyControls();
      const g1 = document.getElementById('emptyGoStage1');
      if (g1) g1.onclick = () => setRoute('study', { studyScope: '1', studyMode: 'flashcard', resetSession: true });
      viewEl.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => setRoute(b.dataset.nav));
      return;
    }

    // Session Complete
    if (ses.idx >= ses.items.length) {
      const acc = ses.totalAnswered ? Math.round((ses.correct / ses.totalAnswered) * 100) : 100;
      const isGood = ses.mode === 'flashcard' || acc >= 75;
      viewEl.innerHTML = controls + `
        <div class="card result-box">
          <div class="result-stamp ${isGood ? 'good' : ''}">${isGood ? '合格' : '加油'}</div>
          <h2 style="margin:0 0 6px">${ses.mode === 'flashcard' ? '本組字卡複習完成！' : `測驗完成！正確率 ${acc}%`}</h2>
          <p class="muted">${ses.mode === 'flashcard' ? `共複習了 ${ses.items.length} 個單字，進度已自動儲存。` : `答對 ${ses.correct} / ${ses.totalAnswered} 題${ses.wrongIds.length ? `，${ses.wrongIds.length} 個單字已加入錯題本` : ''}`}</p>
          <div class="row-wrap" style="justify-content:center;margin-top:18px">
            <button class="btn btn-primary" id="sesRestart">再練一組</button>
            ${ses.wrongIds.length ? '<button class="btn btn-accent" id="sesReviewWrong">立即重練錯題</button>' : ''}
            <button class="btn btn-outline" data-nav="home">回總覽</button>
          </div>
        </div>
      `;
      bindStudyControls();
      document.getElementById('sesRestart').onclick = () => { ui.session = null; renderStudy(); };
      const rw = document.getElementById('sesReviewWrong');
      if (rw) rw.onclick = () => setRoute('study', { studyScope: 'mistakes', studyMode: 'mcq', resetSession: true });
      viewEl.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => setRoute(b.dataset.nav));
      return;
    }

    const item = ses.items[ses.idx];
    const pct = Math.round((ses.idx / ses.items.length) * 100);
    const header = `
      <div class="study-header">
        <span class="study-counter">第 ${ses.idx + 1} / ${ses.items.length} 題・${esc(item.cat)}</span>
        <span class="tag primary">階段 ${item.stage}</span>
      </div>
      <div class="progress-track mb-2"><div class="progress-fill" style="width:${pct}%"></div></div>
    `;

    /* FLASHCARD MODE */
    if (ses.mode === 'flashcard') {
      const ex = findExample(item);
      const showRead = item.r && item.r !== item.w;
      const isMastered = Store.wordStatus(item.id) === 'mastered';
      viewEl.innerHTML = controls + header + `
        <div class="flashcard" id="fcCard" role="button" tabindex="0" aria-label="點擊翻開字卡">
          <div class="fc-top-badges">
            <span class="tag">${esc(item.pos)}${isMastered ? '・已熟記' : ''}</span>
            <button class="audio-btn" id="fcAudioBtn" type="button">${ICON_SPEAKER}<span>發音</span></button>
          </div>
          <div class="fc-word">${esc(item.w)}</div>
          <div class="fc-reading ${ses.flipped ? '' : 'furi-block hideable'}">${showRead ? esc(item.r) : ''}</div>
          ${item.masu && ses.flipped ? `<div class="fc-masu">ます形：${esc(item.masu)}</div>` : ''}
          ${ses.flipped ? `
            <div class="fc-divider"></div>
            <div class="fc-meaning">${esc(item.m)}</div>
            ${ex ? `
              <div class="fc-example" id="fcExBox">
                <div class="row between">
                  <span class="small" style="font-weight:700;color:var(--primary)">例句</span>
                  <button class="audio-btn" id="fcExAudio" type="button" style="padding:4px 10px;font-size:0.74rem">${ICON_SPEAKER}<span>朗讀</span></button>
                </div>
                <div class="ex-jp mt-1">${ex.furi}</div>
                <div class="ex-zh">${esc(ex.zh)}</div>
              </div>
            ` : ''}
          ` : `
            <div class="fc-hint">點擊卡片或按空白鍵顯示答案與例句</div>
          `}
        </div>
        ${ses.flipped ? `
          <div class="srs-bar">
            <button class="srs-btn again" data-grade="1"><span>忘記</span><small>${Store.previewInterval(item.id, 1)}</small></button>
            <button class="srs-btn hard" data-grade="2"><span>模糊</span><small>${Store.previewInterval(item.id, 2)}</small></button>
            <button class="srs-btn good" data-grade="3"><span>記得</span><small>${Store.previewInterval(item.id, 3)}</small></button>
            <button class="srs-btn easy" data-grade="4"><span>熟記</span><small>${Store.previewInterval(item.id, 4)}</small></button>
          </div>
        ` : `
          <button class="btn btn-primary btn-block mt-2" id="fcRevealBtn">顯示答案</button>
        `}
      `;
      bindStudyControls();
      const flip = () => { if (!ses.flipped) { ses.flipped = true; renderStudy(); } };
      document.getElementById('fcCard').onclick = (e) => {
        if (e.target.closest('button') || e.target.closest('#fcExBox')) return;
        flip();
      };
      const rb = document.getElementById('fcRevealBtn');
      if (rb) rb.onclick = flip;
      const ab = document.getElementById('fcAudioBtn');
      ab.onclick = (e) => { e.stopPropagation(); Audio.speak(item.w === item.r ? item.w : item.r, { btn: ab }); };
      const eab = document.getElementById('fcExAudio');
      if (eab && ex) eab.onclick = (e) => { e.stopPropagation(); Audio.speak(ex.jp, { btn: eab }); };
      viewEl.querySelectorAll('[data-grade]').forEach((btn) => {
        btn.onclick = () => {
          const g = Number(btn.dataset.grade);
          Store.rateWord(item.id, g);
          if (g === 1) {
            ses.items.push(item); // re-practice forgotten word at end of session
            showToast('已重新排入本組最後再練習一次');
          }
          ses.idx += 1;
          ses.flipped = false;
          renderStudy();
        };
      });
      return;
    }

    /* MCQ / READING QUIZ / CLOZE MODE */
    const isReadingQ = ses.mode === 'reading_quiz';
    const isCloze = ses.mode === 'cloze';
    const field = isReadingQ ? 'r' : (isCloze ? 'w' : 'm');
    const opts = makeMcqOptions(item, field);
    const ex = isCloze ? findExample(item) : null;

    let promptHtml = '';
    if (isCloze && ex) {
      const blanked = ex.jp.replace(ex.blank, '（　　　）');
      promptHtml = `
        <div class="q-sent">${ses.answered ? ex.furi : esc(blanked)}</div>
        <div class="q-sub">${esc(ex.zh)}</div>
        <div class="mt-2"><button class="audio-btn" id="qAudioBtn" type="button">${ICON_SPEAKER}<span>${ses.answered ? '朗讀完整例句' : '聽句子提示'}</span></button></div>
      `;
    } else if (isReadingQ) {
      promptHtml = `
        <div class="q-word">${esc(item.w)}</div>
        <div class="q-sub">請選出正確的假名讀音（意思：${esc(item.m)}）</div>
      `;
    } else {
      promptHtml = `
        <div class="q-word">${esc(item.w)}</div>
        <div class="furi-block hideable" style="margin-top:2px">${item.r !== item.w ? esc(item.r) : ''}</div>
        <div class="mt-2"><button class="audio-btn" id="qAudioBtn" type="button">${ICON_SPEAKER}<span>聽發音</span></button></div>
      `;
    }

    const pickedOpt = ses.picked >= 0 ? opts[ses.picked] : null;
    const isCorrect = pickedOpt && pickedOpt.isCorrect;

    viewEl.innerHTML = controls + header + `
      <div class="quiz-card">
        <div class="quiz-prompt">${promptHtml}</div>
        <div class="opt-list ${isReadingQ || isCloze ? 'cols-2' : ''}">
          ${opts.map((o, i) => {
            let cls = '';
            if (ses.answered) {
              if (o.isCorrect) cls = 'correct';
              else if (i === ses.picked) cls = 'wrong';
            }
            return `
              <button class="opt-btn ${cls}" data-opt="${i}" ${ses.answered ? 'disabled' : ''}>
                <span class="opt-key">${i + 1}</span>
                <span class="${field === 'm' ? '' : 'jp'}">${esc(o.label)}</span>
              </button>
            `;
          }).join('')}
        </div>
        ${ses.answered ? `
          <div class="exp-box ${isCorrect ? 'good' : 'bad'}">
            <strong>${isCorrect ? '答對了！' : '答錯了，已加入錯題本。'}</strong>
            <div class="mt-1">
              <span class="jp" style="font-weight:800">${esc(item.w)}</span>
              ${item.r !== item.w ? `<span class="jp muted">（${esc(item.r)}）</span>` : ''}
              ：${esc(item.m)}
              ${item.masu ? `<div class="small muted mt-1">ます形：${esc(item.masu)}</div>` : ''}
            </div>
          </div>
          <button class="btn btn-primary btn-block mt-2" id="qNextBtn">${ses.idx + 1 >= ses.items.length ? '查看成績' : '下一題'}</button>
        ` : ''}
      </div>
    `;
    bindStudyControls();

    const qab = document.getElementById('qAudioBtn');
    if (qab) {
      qab.onclick = () => {
        const text = isCloze && ex ? ex.jp : (item.r || item.w);
        Audio.speak(text, { btn: qab });
      };
    }

    viewEl.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.onclick = () => {
        if (ses.answered) return;
        const i = Number(btn.dataset.opt);
        ses.picked = i;
        ses.answered = true;
        ses.totalAnswered += 1;
        const ok = opts[i].isCorrect;
        if (ok) ses.correct += 1;
        else ses.wrongIds.push(item.id);
        Store.recordQuizResult(item.id, ok);
        Audio.speak(isCloze && ex ? ex.jp : (item.r || item.w));
        renderStudy();
      };
    });

    const nb = document.getElementById('qNextBtn');
    if (nb) nb.onclick = () => {
      ses.idx += 1;
      ses.answered = false;
      ses.picked = -1;
      renderStudy();
    };
  }

  /* ======================================================================
     3. READING COMPREHENSION VIEW
     ====================================================================== */
  function renderReading() {
    if (ui.activeReadingId) {
      const rObj = Readings.find((r) => r.id === ui.activeReadingId);
      if (rObj) return renderReadingDetail(rObj);
      ui.activeReadingId = null;
    }

    const doneMap = Store.getState().readingsDone || {};
    const filtered = Readings.filter((r) => ui.readingFilter === 'all' || r.level === Number(ui.readingFilter));

    viewEl.innerHTML = `
      <div class="card mb-2" style="background:linear-gradient(135deg,var(--primary-soft),var(--surface));border-color:var(--border)">
        <h2 style="margin:0 0 4px;font-size:1.12rem">N5 閱讀理解訓練</h2>
        <p class="muted" style="margin:0">精選 12 篇由淺入深的生活短文與對話，可切換假名標音、聆聽全文朗讀、點選重點單字卡。</p>
      </div>
      <div class="chip-row mb-2">
        <button class="chip ${ui.readingFilter === 'all' ? 'active' : ''}" data-rf="all">全部 (${Readings.length})</button>
        <button class="chip ${ui.readingFilter === '1' ? 'active' : ''}" data-rf="1">Level 1 入門</button>
        <button class="chip ${ui.readingFilter === '2' ? 'active' : ''}" data-rf="2">Level 2 基礎</button>
        <button class="chip ${ui.readingFilter === '3' ? 'active' : ''}" data-rf="3">Level 3 進階</button>
      </div>
      <div class="reading-list">
        ${filtered.map((r) => {
          const d = doneMap[r.id];
          const perfect = d && d.best === r.questions.length;
          return `
            <button class="reading-item" data-open-r="${r.id}">
              <div class="stage-num" style="${perfect ? 'background:var(--success-soft);color:var(--success)' : ''}">
                <small>Lv.${r.level}</small>
                <span>${esc(r.type === '對話' ? '話' : '文')}</span>
              </div>
              <div class="stage-body">
                <div class="stage-title-row">
                  <strong>${esc(r.title)}</strong>
                  <span class="tag">${esc(r.type)}</span>
                  ${d ? `<span class="tag ${perfect ? 'success' : 'primary'}">最佳 ${d.best}/${r.questions.length}</span>` : ''}
                </div>
                <div class="stage-meta">對應階段 ${r.stage}・${r.questions.length} 道閱讀理解題</div>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    `;
    viewEl.querySelectorAll('[data-rf]').forEach((b) => {
      b.onclick = () => { ui.readingFilter = b.dataset.rf; renderReading(); };
    });
    viewEl.querySelectorAll('[data-open-r]').forEach((b) => {
      b.onclick = () => {
        ui.activeReadingId = b.dataset.openR;
        ui.readingAnswers = {};
        ui.readingSubmitted = false;
        ui.readingShowZh = false;
        renderReading();
        window.scrollTo({ top: 0, behavior: 'instant' });
      };
    });
  }

  function renderReadingDetail(r) {
    const score = ui.readingSubmitted
      ? r.questions.reduce((acc, q, idx) => acc + (ui.readingAnswers[idx] === q.ans ? 1 : 0), 0)
      : 0;
    const allAnswered = r.questions.every((_, idx) => typeof ui.readingAnswers[idx] === 'number');

    viewEl.innerHTML = `
      <div class="row between mb-2">
        <button class="btn btn-outline btn-sm" id="rBackBtn">← 返回清單</button>
        <div class="row-wrap">
          <span class="tag primary">Level ${r.level}・${esc(r.type)}</span>
          <span class="tag">階段 ${r.stage}</span>
        </div>
      </div>

      <div class="card">
        <h2 style="margin:0 0 10px;font-size:1.22rem">${esc(r.title)}</h2>
        <div class="row-wrap mb-2">
          <button class="audio-btn" id="rPlayBtn">${ICON_SPEAKER}<span>朗讀全文</span></button>
          <button class="audio-btn" id="rSlowBtn" style="background:var(--bg-subtle);color:var(--text)">${ICON_SPEAKER}<span>慢速 0.7×</span></button>
          <button class="btn btn-outline btn-sm" id="rStopBtn">停止</button>
          <button class="btn btn-soft btn-sm" id="rZhBtn">${ui.readingShowZh ? '隱藏翻譯' : '顯示翻譯'}</button>
        </div>

        <div class="passage-text">${r.furi}</div>

        ${ui.readingShowZh ? `<div class="translation-box">${esc(r.zh)}</div>` : ''}

        <div class="mt-2">
          <div class="small muted" style="font-weight:700">重點單字（點選查看詳情與發音）</div>
          <div class="vocab-chips">
            ${r.vocab.map((w) => `<button class="vocab-chip" data-chip-word="${esc(w)}">${esc(w)}</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="section-head">
        <h2>理解測驗（${r.questions.length} 題）</h2>
        ${ui.readingSubmitted ? `<span class="tag ${score === r.questions.length ? 'success' : 'accent'}">得分 ${score} / ${r.questions.length}</span>` : ''}
      </div>

      ${r.questions.map((q, qi) => {
        const chosen = ui.readingAnswers[qi];
        return `
          <div class="card">
            <div style="font-weight:800;font-family:var(--font-jp);font-size:1.02rem">Q${qi + 1}. ${esc(q.q)}</div>
            <div class="muted small mt-1 mb-2">${esc(q.qz)}</div>
            <div class="opt-list">
              ${q.opts.map((opt, oi) => {
                let cls = '';
                if (ui.readingSubmitted) {
                  if (oi === q.ans) cls = 'correct';
                  else if (oi === chosen) cls = 'wrong';
                } else if (oi === chosen) {
                  cls = 'correct';
                  // use selected border look
                }
                const selectedStyle = (!ui.readingSubmitted && oi === chosen)
                  ? 'style="border-color:var(--primary);background:var(--primary-soft);color:var(--primary)"'
                  : '';
                return `
                  <button class="opt-btn ${ui.readingSubmitted ? cls : ''}" ${selectedStyle} data-rq="${qi}" data-ro="${oi}" ${ui.readingSubmitted ? 'disabled' : ''}>
                    <span class="opt-key">${oi + 1}</span>
                    <span class="jp">${esc(opt)}</span>
                  </button>
                `;
              }).join('')}
            </div>
            ${ui.readingSubmitted ? `
              <div class="exp-box ${chosen === q.ans ? 'good' : 'bad'}">
                <strong>${chosen === q.ans ? '答對了！' : '答錯了。'}</strong> ${esc(q.exp)}
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}

      <div class="mt-3">
        ${!ui.readingSubmitted ? `
          <button class="btn btn-primary btn-block" id="rSubmitBtn" ${allAnswered ? '' : 'style="opacity:0.6"'}>送出答案查看解析</button>
        ` : `
          <div class="row-wrap">
            <button class="btn btn-soft" id="rRetryBtn" style="flex:1">重新作答</button>
            <button class="btn btn-primary" id="rNextPassageBtn" style="flex:1">下一篇閱讀</button>
          </div>
        `}
      </div>
    `;

    document.getElementById('rBackBtn').onclick = () => { Audio.stop(); ui.activeReadingId = null; renderReading(); };
    document.getElementById('rPlayBtn').onclick = (e) => Audio.playReading(r.jp, { btn: e.currentTarget });
    document.getElementById('rSlowBtn').onclick = (e) => Audio.playReading(r.jp, { btn: e.currentTarget, rate: 0.7 });
    document.getElementById('rStopBtn').onclick = () => Audio.stop();
    document.getElementById('rZhBtn').onclick = () => { ui.readingShowZh = !ui.readingShowZh; renderReading(); };

    viewEl.querySelectorAll('[data-chip-word]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.chipWord;
        const found = Store.WORD_MAP[key] || Store.WORDS.find((w) => w.w === key || w.r === key);
        if (found) openWordModal(found);
        else Audio.speak(key);
      };
    });

    viewEl.querySelectorAll('[data-rq]').forEach((btn) => {
      btn.onclick = () => {
        if (ui.readingSubmitted) return;
        ui.readingAnswers[Number(btn.dataset.rq)] = Number(btn.dataset.ro);
        renderReading();
      };
    });

    const sub = document.getElementById('rSubmitBtn');
    if (sub) sub.onclick = () => {
      if (!allAnswered) {
        showToast('請先作答所有題目喔！');
        return;
      }
      ui.readingSubmitted = true;
      const sc = r.questions.reduce((acc, q, idx) => acc + (ui.readingAnswers[idx] === q.ans ? 1 : 0), 0);
      Store.recordReading(r.id, sc, r.questions.length);
      renderReading();
    };

    const retry = document.getElementById('rRetryBtn');
    if (retry) retry.onclick = () => { ui.readingAnswers = {}; ui.readingSubmitted = false; renderReading(); window.scrollTo({ top: 0 }); };

    const nxt = document.getElementById('rNextPassageBtn');
    if (nxt) nxt.onclick = () => {
      const i = Readings.findIndex((x) => x.id === r.id);
      const nextItem = Readings[(i + 1) % Readings.length];
      ui.activeReadingId = nextItem.id;
      ui.readingAnswers = {};
      ui.readingSubmitted = false;
      ui.readingShowZh = false;
      Audio.stop();
      renderReading();
      window.scrollTo({ top: 0 });
    };
  }

  /* ======================================================================
     4. LISTENING TEST VIEW
     ====================================================================== */
  function buildListenSession() {
    if (ui.listenMode === 'dialogue') {
      const list = Listenings.filter((l) => ui.listenLevel === 'all' || l.level === Number(ui.listenLevel));
      ui.listenSession = {
        mode: 'dialogue',
        level: ui.listenLevel,
        scope: ui.listenScope,
        items: list.slice(),
        idx: 0,
        answered: false,
        picked: -1,
        showTranscript: false,
        correct: 0,
        totalAnswered: 0
      };
    } else {
      const pool = ui.listenScope === 'all'
        ? Store.WORDS
        : Store.WORDS.filter((w) => w.stage === Number(ui.listenScope));
      ui.listenSession = {
        mode: ui.listenMode,
        level: ui.listenLevel,
        scope: ui.listenScope,
        items: shuffle(pool).slice(0, 12),
        idx: 0,
        answered: false,
        picked: -1,
        correct: 0,
        totalAnswered: 0,
        optionsCache: {}
      };
    }
  }

  function renderListening() {
    if (!ui.listenSession || ui.listenSession.mode !== ui.listenMode || ui.listenSession.level !== ui.listenLevel || ui.listenSession.scope !== ui.listenScope) {
      buildListenSession();
    }
    const ses = ui.listenSession;
    const noVoiceWarn = !Audio.hasJapaneseVoice() && Audio.isSupported()
      ? `<div class="card mb-2" style="background:var(--warn-soft);border-color:rgba(184,123,30,0.3);padding:12px 14px;font-size:0.83rem">
          <strong>提醒：</strong>目前系統尚未偵測到離線日文語音包。若按下播放沒有聲音，可在手機／Windows 系統設定安裝「日文（日本語）」語音，或於「設定與備份」檢查可用語音。
        </div>`
      : (!Audio.isSupported()
        ? `<div class="card mb-2" style="background:var(--accent-soft);padding:12px 14px;font-size:0.83rem">此瀏覽器不支援 Web Speech 語音朗讀，仍可點「顯示逐字稿」進行練習。</div>`
        : '');

    const tabs = `
      <div class="seg-tabs mb-2">
        <button class="seg-tab ${ui.listenMode === 'dialogue' ? 'active' : ''}" data-lmode="dialogue">聽句理解 (${Listenings.length})</button>
        <button class="seg-tab ${ui.listenMode === 'word_meaning' ? 'active' : ''}" data-lmode="word_meaning">聽音選義</button>
        <button class="seg-tab ${ui.listenMode === 'word_jp' ? 'active' : ''}" data-lmode="word_jp">聽音選詞</button>
      </div>
    `;

    const filters = ui.listenMode === 'dialogue'
      ? `<div class="chip-row mb-2">
          <button class="chip ${ui.listenLevel === 'all' ? 'active' : ''}" data-llv="all">全部難度</button>
          <button class="chip ${ui.listenLevel === '1' ? 'active' : ''}" data-llv="1">Level 1 入門</button>
          <button class="chip ${ui.listenLevel === '2' ? 'active' : ''}" data-llv="2">Level 2 基礎</button>
          <button class="chip ${ui.listenLevel === '3' ? 'active' : ''}" data-llv="3">Level 3 進階</button>
        </div>`
      : `<div class="chip-row mb-2">
          <button class="chip ${ui.listenScope === 'all' ? 'active' : ''}" data-lsc="all">全部單字</button>
          ${Store.STAGES.map((st) => `<button class="chip ${ui.listenScope === String(st.id) ? 'active' : ''}" data-lsc="${st.id}">階段${st.id}</button>`).join('')}
        </div>`;

    const bindTop = () => {
      viewEl.querySelectorAll('[data-lmode]').forEach((b) => {
        b.onclick = () => { Audio.stop(); ui.listenMode = b.dataset.lmode; ui.listenSession = null; renderListening(); };
      });
      viewEl.querySelectorAll('[data-llv]').forEach((b) => {
        b.onclick = () => { Audio.stop(); ui.listenLevel = b.dataset.llv; ui.listenSession = null; renderListening(); };
      });
      viewEl.querySelectorAll('[data-lsc]').forEach((b) => {
        b.onclick = () => { Audio.stop(); ui.listenScope = b.dataset.lsc; ui.listenSession = null; renderListening(); };
      });
    };

    if (ses.idx >= ses.items.length) {
      const acc = ses.totalAnswered ? Math.round((ses.correct / ses.totalAnswered) * 100) : 0;
      const good = acc >= 75;
      viewEl.innerHTML = tabs + filters + `
        <div class="card result-box">
          <div class="result-stamp ${good ? 'good' : ''}">${good ? '優秀' : '再練'}</div>
          <h2 style="margin:0 0 6px">聽力測驗完成！正確率 ${acc}%</h2>
          <p class="muted">答對 ${ses.correct} / ${ses.totalAnswered} 題</p>
          <div class="row-wrap" style="justify-content:center;margin-top:18px">
            <button class="btn btn-primary" id="lRestartBtn">再測一組</button>
            <button class="btn btn-outline" data-nav="home">回總覽</button>
          </div>
        </div>
      `;
      bindTop();
      document.getElementById('lRestartBtn').onclick = () => { ui.listenSession = null; renderListening(); };
      viewEl.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => setRoute(b.dataset.nav));
      return;
    }

    const item = ses.items[ses.idx];
    const pct = Math.round((ses.idx / ses.items.length) * 100);

    if (ses.mode === 'dialogue') {
      const doneRec = Store.getState().listeningsDone[item.id];
      viewEl.innerHTML = noVoiceWarn + tabs + filters + `
        <div class="study-header">
          <span class="study-counter">第 ${ses.idx + 1} / ${ses.items.length} 題・${esc(item.title)}</span>
          <div class="row" style="gap:6px">
            <span class="tag primary">Lv.${item.level}</span>
            ${doneRec ? `<span class="tag ${doneRec.correct ? 'success' : 'accent'}">${doneRec.correct ? '曾答對' : '曾答錯'}</span>` : ''}
          </div>
        </div>
        <div class="progress-track mb-2"><div class="progress-fill" style="width:${pct}%"></div></div>

        <div class="quiz-card">
          <div class="quiz-prompt">
            <div class="row-wrap" style="justify-content:center">
              <button class="audio-btn lg" id="lPlayBtn">${ICON_SPEAKER}<span>播放音檔</span></button>
              <button class="audio-btn" id="lSlowBtn" style="background:var(--bg-subtle);color:var(--text)">${ICON_SPEAKER}<span>慢速 0.7×</span></button>
            </div>
            <div class="q-sub mt-2">${esc(item.q)}</div>
            <div class="mt-1">
              <button class="btn btn-outline btn-sm" id="lToggleScript">${ses.showTranscript || ses.answered ? '隱藏逐字稿' : '先看逐字稿提示'}</button>
            </div>
            ${ses.showTranscript || ses.answered ? `
              <div class="transcript-box" style="text-align:left">
                ${item.lines.map((ln) => `<div class="sp-line">${ln.sp !== 'N' ? `<span class="sp-tag ${ln.sp === 'B' ? 'b' : ''}">${ln.sp}</span>` : ''}${esc(ln.text)}</div>`).join('')}
                ${ses.answered ? `<div class="muted small mt-1" style="font-family:var(--font-sans);white-space:pre-line">${esc(item.zh)}</div>` : ''}
              </div>
            ` : ''}
          </div>

          <div class="opt-list">
            ${item.opts.map((opt, i) => {
              let cls = '';
              if (ses.answered) {
                if (i === item.ans) cls = 'correct';
                else if (i === ses.picked) cls = 'wrong';
              }
              return `
                <button class="opt-btn ${cls}" data-lopt="${i}" ${ses.answered ? 'disabled' : ''}>
                  <span class="opt-key">${i + 1}</span>
                  <span>${esc(opt)}</span>
                </button>
              `;
            }).join('')}
          </div>

          ${ses.answered ? `
            <div class="exp-box ${ses.picked === item.ans ? 'good' : 'bad'}">
              <strong>${ses.picked === item.ans ? '答對了！' : '答錯了。'}</strong> ${esc(item.exp)}
              <div class="vocab-chips">
                ${item.vocab.map((v) => `<button class="vocab-chip" data-chip-word="${esc(v)}">${esc(v)}</button>`).join('')}
              </div>
            </div>
            <button class="btn btn-primary btn-block mt-2" id="lNextBtn">${ses.idx + 1 >= ses.items.length ? '查看成績' : '下一題'}</button>
          ` : ''}
        </div>
      `;
      bindTop();
      document.getElementById('lPlayBtn').onclick = (e) => Audio.playDialogue(item.lines, { btn: e.currentTarget });
      document.getElementById('lSlowBtn').onclick = (e) => Audio.playDialogue(item.lines, { btn: e.currentTarget, rate: 0.7 });
      document.getElementById('lToggleScript').onclick = () => { ses.showTranscript = !ses.showTranscript; renderListening(); };
      viewEl.querySelectorAll('[data-lopt]').forEach((btn) => {
        btn.onclick = () => {
          if (ses.answered) return;
          ses.picked = Number(btn.dataset.lopt);
          ses.answered = true;
          ses.totalAnswered += 1;
          const ok = ses.picked === item.ans;
          if (ok) ses.correct += 1;
          Store.recordListening(item.id, ok);
          renderListening();
        };
      });
      viewEl.querySelectorAll('[data-chip-word]').forEach((btn) => {
        btn.onclick = () => {
          const found = Store.WORD_MAP[btn.dataset.chipWord];
          if (found) openWordModal(found); else Audio.speak(btn.dataset.chipWord);
        };
      });
      const nb = document.getElementById('lNextBtn');
      if (nb) nb.onclick = () => { Audio.stop(); ses.idx += 1; ses.answered = false; ses.picked = -1; ses.showTranscript = false; renderListening(); };
      return;
    }

    /* Word Listening (word_meaning or word_jp) */
    const field = ses.mode === 'word_meaning' ? 'm' : 'w';
    const cacheKey = item.id + ':l:' + field;
    if (!ses.optionsCache[cacheKey]) {
      let others = Store.WORDS.filter((w) => w.id !== item.id && w.cat === item.cat && w[field] !== item[field]);
      if (others.length < 6) others = Store.WORDS.filter((w) => w.id !== item.id && w[field] !== item[field]);
      ses.optionsCache[cacheKey] = shuffle([item, ...shuffle(others).slice(0, 3)]).map((w) => ({
        word: w,
        label: field === 'm' ? w.m : w.w,
        isCorrect: w.id === item.id
      }));
    }
    const opts = ses.optionsCache[cacheKey];
    const ok = ses.picked >= 0 && opts[ses.picked].isCorrect;

    viewEl.innerHTML = noVoiceWarn + tabs + filters + `
      <div class="study-header">
        <span class="study-counter">第 ${ses.idx + 1} / ${ses.items.length} 題・${esc(item.cat)}</span>
        <span class="tag primary">階段 ${item.stage}</span>
      </div>
      <div class="progress-track mb-2"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="quiz-card">
        <div class="quiz-prompt">
          <div class="row-wrap" style="justify-content:center">
            <button class="audio-btn lg" id="lwPlayBtn">${ICON_SPEAKER}<span>播放單字</span></button>
            <button class="audio-btn" id="lwSlowBtn" style="background:var(--bg-subtle);color:var(--text)">${ICON_SPEAKER}<span>慢速 0.7×</span></button>
          </div>
          <div class="q-sub mt-2">${ses.mode === 'word_meaning' ? '請聽發音，選出正確的中文意思' : '請聽發音，選出正確的日文寫法'}</div>
        </div>
        <div class="opt-list ${field === 'w' ? 'cols-2' : ''}">
          ${opts.map((o, i) => {
            let cls = '';
            if (ses.answered) {
              if (o.isCorrect) cls = 'correct';
              else if (i === ses.picked) cls = 'wrong';
            }
            return `
              <button class="opt-btn ${cls}" data-lwopt="${i}" ${ses.answered ? 'disabled' : ''}>
                <span class="opt-key">${i + 1}</span>
                <span class="${field === 'w' ? 'jp' : ''}">${esc(o.label)}</span>
              </button>
            `;
          }).join('')}
        </div>
        ${ses.answered ? `
          <div class="exp-box ${ok ? 'good' : 'bad'}">
            <strong>${ok ? '答對了！' : '答錯了，已加入錯題本。'}</strong>
            <div class="mt-1"><span class="jp" style="font-weight:800">${esc(item.w)}</span>${item.r !== item.w ? `<span class="jp muted">（${esc(item.r)}）</span>` : ''}：${esc(item.m)}</div>
          </div>
          <button class="btn btn-primary btn-block mt-2" id="lwNextBtn">${ses.idx + 1 >= ses.items.length ? '查看成績' : '下一題'}</button>
        ` : ''}
      </div>
    `;
    bindTop();
    document.getElementById('lwPlayBtn').onclick = (e) => Audio.speak(item.r || item.w, { btn: e.currentTarget });
    document.getElementById('lwSlowBtn').onclick = (e) => Audio.speak(item.r || item.w, { btn: e.currentTarget, rate: 0.7 });
    viewEl.querySelectorAll('[data-lwopt]').forEach((btn) => {
      btn.onclick = () => {
        if (ses.answered) return;
        ses.picked = Number(btn.dataset.lwopt);
        ses.answered = true;
        ses.totalAnswered += 1;
        const isOk = opts[ses.picked].isCorrect;
        if (isOk) ses.correct += 1;
        Store.recordQuizResult(item.id, isOk);
        renderListening();
      };
    });
    const nb = document.getElementById('lwNextBtn');
    if (nb) nb.onclick = () => {
      ses.idx += 1;
      ses.answered = false;
      ses.picked = -1;
      renderListening();
      const nextWord = ses.items[ses.idx];
      if (nextWord) setTimeout(() => Audio.speak(nextWord.r || nextWord.w), 120);
    };
  }

  /* ======================================================================
     5. VOCABULARY BANK VIEW
     ====================================================================== */
  function renderVocab() {
    const cats = ['全部', ...Array.from(new Set(Store.WORDS.map((w) => w.cat)))];
    const q = ui.vocabSearch.trim().toLowerCase();
    const mistakes = Store.getState().wordMistakes || {};

    const filtered = Store.WORDS.filter((w) => {
      if (ui.vocabCat !== '全部' && w.cat !== ui.vocabCat) return false;
      const st = Store.wordStatus(w.id);
      if (ui.vocabStatus === 'mistake' && !mistakes[w.id]) return false;
      else if (ui.vocabStatus !== 'all' && ui.vocabStatus !== 'mistake' && st !== ui.vocabStatus) return false;
      if (!q) return true;
      return w.w.toLowerCase().includes(q) || w.r.toLowerCase().includes(q) || w.m.toLowerCase().includes(q) || (w.masu && w.masu.includes(q));
    });

    const shown = filtered.slice(0, ui.vocabLimit);
    const statusLabels = { new: '未學', learning: '學習中', due: '待複習', mastered: '已熟記' };
    const statusClass = { new: '', learning: 'warn', due: 'accent', mastered: 'success' };

    viewEl.innerHTML = `
      <div class="search-bar">
        <input class="search-input" id="vocabSearchInput" type="search" placeholder="搜尋漢字、假名或中文意思…" value="${esc(ui.vocabSearch)}" autocomplete="off">
        <select class="search-input" id="vocabStatusSel" style="flex:0 0 auto;width:auto;padding-inline:10px" aria-label="篩選學習狀態">
          <option value="all" ${ui.vocabStatus === 'all' ? 'selected' : ''}>全部狀態</option>
          <option value="new" ${ui.vocabStatus === 'new' ? 'selected' : ''}>未學</option>
          <option value="due" ${ui.vocabStatus === 'due' ? 'selected' : ''}>待複習</option>
          <option value="learning" ${ui.vocabStatus === 'learning' ? 'selected' : ''}>學習中</option>
          <option value="mastered" ${ui.vocabStatus === 'mastered' ? 'selected' : ''}>已熟記</option>
          <option value="mistake" ${ui.vocabStatus === 'mistake' ? 'selected' : ''}>錯題</option>
        </select>
      </div>
      <div class="chip-row mb-2">
        ${cats.map((c) => `<button class="chip ${ui.vocabCat === c ? 'active' : ''}" data-vcat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <div class="row between mb-2">
        <span class="muted small">共符合 ${filtered.length} / ${Store.WORDS.length} 字（勾選方框即可標記熟記）</span>
        ${ui.vocabSearch || ui.vocabCat !== '全部' || ui.vocabStatus !== 'all' ? '<button class="btn btn-outline btn-sm" id="vClearBtn">清除篩選</button>' : ''}
      </div>

      <div id="vocabList">
        ${shown.map((w) => {
          const st = Store.wordStatus(w.id);
          const isMastered = st === 'mastered';
          return `
            <div class="vocab-row" data-vrow="${w.id}">
              <button class="v-check ${isMastered ? 'checked' : ''}" data-vcheck="${w.id}" aria-label="標記 ${esc(w.w)} 為已熟記" type="button">${ICON_CHECK}</button>
              <div class="v-main" data-vopen="${w.id}" style="cursor:pointer">
                <div class="v-word-line">
                  <span class="v-word">${esc(w.w)}</span>
                  ${w.r !== w.w ? `<span class="v-read">${esc(w.r)}</span>` : ''}
                  ${w.masu ? `<span class="v-masu">(${esc(w.masu)})</span>` : ''}
                  <span class="tag ${statusClass[st]}" style="font-size:0.65rem">${statusLabels[st]}</span>
                </div>
                <div class="v-meaning">${esc(w.m)}</div>
              </div>
              <button class="icon-btn" data-vspeak="${w.id}" aria-label="朗讀 ${esc(w.w)}" type="button">${ICON_SPEAKER}</button>
            </div>
          `;
        }).join('')}
      </div>

      ${filtered.length > shown.length ? `
        <button class="btn btn-soft btn-block mt-2" id="vMoreBtn">顯示更多（還有 ${filtered.length - shown.length} 字）</button>
      ` : ''}
      ${!filtered.length ? '<div class="card empty-state"><div class="emoji-jp">無</div><p>找不到符合條件的單字</p></div>' : ''}
    `;

    const si = document.getElementById('vocabSearchInput');
    si.oninput = (e) => {
      ui.vocabSearch = e.target.value;
      ui.vocabLimit = 60;
      const pos = si.selectionStart;
      renderVocab();
      const nsi = document.getElementById('vocabSearchInput');
      nsi.focus();
      try { nsi.setSelectionRange(pos, pos); } catch (_) {}
    };
    document.getElementById('vocabStatusSel').onchange = (e) => {
      ui.vocabStatus = e.target.value;
      ui.vocabLimit = 60;
      renderVocab();
    };
    viewEl.querySelectorAll('[data-vcat]').forEach((b) => {
      b.onclick = () => { ui.vocabCat = b.dataset.vcat; ui.vocabLimit = 60; renderVocab(); };
    });
    const cb = document.getElementById('vClearBtn');
    if (cb) cb.onclick = () => { ui.vocabSearch = ''; ui.vocabCat = '全部'; ui.vocabStatus = 'all'; ui.vocabLimit = 60; renderVocab(); };
    const mb = document.getElementById('vMoreBtn');
    if (mb) mb.onclick = () => { ui.vocabLimit += 80; renderVocab(); };

    viewEl.querySelectorAll('[data-vcheck]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const mastered = Store.toggleManualMastered(b.dataset.vcheck);
        showToast(mastered ? '已標記為熟記！' : '已移回學習中');
        renderVocab();
      };
    });
    viewEl.querySelectorAll('[data-vspeak]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const w = Store.WORDS.find((x) => x.id === b.dataset.vspeak);
        if (w) Audio.speak(w.r || w.w, { btn: b });
      };
    });
    viewEl.querySelectorAll('[data-vopen]').forEach((el) => {
      el.onclick = () => {
        const w = Store.WORDS.find((x) => x.id === el.dataset.vopen);
        if (w) openWordModal(w);
      };
    });
  }

  /* Word Detail Modal */
  function openWordModal(w) {
    const ex = findExample(w);
    const st = Store.wordStatus(w.id);
    const mistakes = Store.getState().wordMistakes[w.id] || 0;
    const isMastered = st === 'mastered';
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="wordModalBg">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(w.w)} 單字詳情">
          <div class="row between mb-2">
            <div class="row-wrap">
              <span class="tag primary">階段 ${w.stage}</span>
              <span class="tag">${esc(w.cat)}・${esc(w.sub)}</span>
              ${mistakes > 0 ? `<span class="tag accent">錯誤 ${mistakes} 次</span>` : ''}
            </div>
            <button class="icon-btn" id="mCloseBtn" aria-label="關閉">✕</button>
          </div>
          <div style="text-align:center;padding:10px 0 6px">
            <div class="jp" style="font-size:2.3rem;font-weight:800">${esc(w.w)}</div>
            ${w.r !== w.w ? `<div class="jp" style="font-size:1.15rem;color:var(--primary);font-weight:600">${esc(w.r)}</div>` : ''}
            ${w.masu ? `<div class="small muted mt-1">ます形：${esc(w.masu)}</div>` : ''}
            <div style="font-size:1.25rem;font-weight:800;margin-top:10px">${esc(w.m)}</div>
            <div class="row-wrap" style="justify-content:center;margin-top:12px">
              <button class="audio-btn" id="mPlayBtn">${ICON_SPEAKER}<span>播放發音</span></button>
              <button class="btn ${isMastered ? 'btn-soft' : 'btn-outline'} btn-sm" id="mMasterBtn">${isMastered ? '✓ 已熟記' : '標記熟記'}</button>
            </div>
          </div>
          ${ex ? `
            <div class="fc-example mt-2" style="max-width:100%">
              <div class="row between">
                <span class="small" style="font-weight:700;color:var(--primary)">實用例句</span>
                <button class="audio-btn" id="mExPlay" style="padding:4px 10px;font-size:0.74rem">${ICON_SPEAKER}<span>朗讀</span></button>
              </div>
              <div class="ex-jp mt-1">${ex.furi}</div>
              <div class="ex-zh">${esc(ex.zh)}</div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
    document.getElementById('mCloseBtn').onclick = closeModal;
    document.getElementById('wordModalBg').onclick = (e) => { if (e.target.id === 'wordModalBg') closeModal(); };
    document.getElementById('mPlayBtn').onclick = (e) => Audio.speak(w.r || w.w, { btn: e.currentTarget });
    const mep = document.getElementById('mExPlay');
    if (mep && ex) mep.onclick = (e) => Audio.speak(ex.jp, { btn: e.currentTarget });
    document.getElementById('mMasterBtn').onclick = () => {
      Store.toggleManualMastered(w.id);
      if (currentRoute === 'vocab') renderVocab();
      else updateNavBadges();
      openWordModal(w);
    };
  }

  function closeModal() {
    modalRoot.innerHTML = '';
  }

  /* ======================================================================
     6. SETTINGS & OFFLINE BACKUP VIEW
     ====================================================================== */
  function renderSettings() {
    const st = Store.getState();
    const prefs = st.prefs;
    const voices = Audio.getVoices();
    const isFileProto = location.protocol === 'file:';

    viewEl.innerHTML = `
      <div class="card">
        <h2 style="margin:0 0 12px;font-size:1.08rem">學習偏好設定</h2>
        <div class="row between mb-2" style="padding-bottom:12px;border-bottom:1px solid var(--border)">
          <div>
            <strong>每日複習目標</strong>
            <div class="muted small">計算字卡與測驗題數</div>
          </div>
          <select id="setGoal" class="search-input" style="flex:0 0 auto;width:auto">
            ${[10, 20, 30, 50].map((n) => `<option value="${n}" ${st.daily.goal === n ? 'selected' : ''}>${n} 題 / 天</option>`).join('')}
          </select>
        </div>

        <div class="row between mb-2" style="padding-bottom:12px;border-bottom:1px solid var(--border)">
          <div>
            <strong>預設朗讀速度</strong>
            <div class="muted small">亦可隨時於上方工具列切換</div>
          </div>
          <select id="setRate" class="search-input" style="flex:0 0 auto;width:auto">
            ${SPEEDS.map((r) => `<option value="${r}" ${Number(prefs.rate) === r ? 'selected' : ''}>${r}×</option>`).join('')}
          </select>
        </div>

        <div>
          <strong>日文語音引擎（離線 TTS）</strong>
          <div class="muted small mb-2">偵測到 ${voices.length} 個可用日文語音</div>
          <div class="row">
            <select id="setVoice" class="search-input" style="min-width:0">
              <option value="">自動選擇最佳日文語音</option>
              ${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${prefs.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}
            </select>
            <button class="btn btn-soft btn-sm" id="testVoiceBtn" style="min-height:44px">試聽</button>
          </div>
        </div>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.08rem">離線瀏覽與手機安裝指南</h2>
        <div class="row mb-2">
          <span class="tag ${isFileProto ? 'primary' : 'success'}">${isFileProto ? '本機直接開啟（100% 離線）' : 'PWA 離線快取已啟用'}</span>
        </div>
        <p class="muted small" style="margin:0;line-height:1.7">
          • 本網站所有 689 個單字、例句、閱讀短文、聽力題庫與樣式均已內建於本機檔案，<strong>完全不依賴外部網路或 CDN</strong>。<br>
          • <strong>手機學習：</strong>若將此資料夾部署至 GitHub Pages／Firebase／區域網路 HTTPS 伺服器，可用 iPhone Safari（分享 → 加入主畫面）或 Android Chrome（選單 → 安裝應用程式）變成離線 App。<br>
          • <strong>電腦直接離線使用：</strong>直接雙擊 <code>index.html</code> 即可開啟，無須安裝任何伺服器。
        </p>
      </div>

      <div class="card">
        <h2 style="margin:0 0 8px;font-size:1.08rem">學習紀錄備份與轉移</h2>
        <p class="muted small" style="margin:0 0 12px">所有進度自動儲存在瀏覽器本機（localStorage）。可匯出 JSON 檔案，在電腦與手機間同步進度。</p>
        <div class="row-wrap">
          <button class="btn btn-primary btn-sm" id="exportBtn">匯出進度 JSON</button>
          <button class="btn btn-outline btn-sm" id="importBtn">匯入進度 JSON</button>
          <input type="file" id="importFile" accept=".json,application/json" hidden>
          <button class="btn btn-outline btn-sm" id="resetBtn" style="color:var(--accent);border-color:rgba(200,75,49,0.4);margin-left:auto">重置全部進度</button>
        </div>
      </div>

      <div class="card">
        <h2 style="margin:0 0 6px;font-size:1rem">資料說明</h2>
        <p class="muted small" style="margin:0">詞庫整理自工作區內的 <code>13097_n5-words.pdf</code>（共 689 個字詞），保留完整漢字、平假名、中文釋義及動詞 ます 形。</p>
      </div>
    `;

    document.getElementById('setGoal').onchange = (e) => {
      st.daily.goal = Number(e.target.value);
      Store.save();
      showToast('已更新每日目標');
    };
    document.getElementById('setRate').onchange = (e) => {
      st.prefs.rate = Number(e.target.value);
      Store.save();
      applyPrefs();
      showToast(`朗讀速度已設為 ${st.prefs.rate}×`);
    };
    document.getElementById('setVoice').onchange = (e) => {
      st.prefs.voiceURI = e.target.value;
      Store.save();
      applyPrefs();
    };
    document.getElementById('testVoiceBtn').onclick = (e) => {
      Audio.speak('おはようございます。今日も楽しく日本語を勉強しましょう。', { btn: e.currentTarget });
    };

    document.getElementById('exportBtn').onclick = () => {
      const blob = new Blob([Store.exportData()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `n5-progress-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('已下載進度備份檔');
    };
    const impFile = document.getElementById('importFile');
    document.getElementById('importBtn').onclick = () => impFile.click();
    impFile.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Store.importData(reader.result);
          applyPrefs();
          renderSettings();
          showToast('已成功匯入學習進度！');
        } catch (err) {
          showToast('匯入失敗：' + (err.message || '檔案格式錯誤'));
        }
      };
      reader.readAsText(file);
    };
    document.getElementById('resetBtn').onclick = () => {
      if (!confirm('確定要清除所有學習進度、熟記標記與錯題本嗎？此動作無法復原。')) return;
      Store.resetAll();
      applyPrefs();
      ui.session = null;
      ui.listenSession = null;
      renderSettings();
      showToast('已重置所有學習進度');
    };
  }

  /* ======================================================================
     GLOBAL EVENTS, KEYBOARD SHORTCUTS & SERVICE WORKER
     ====================================================================== */
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.onclick = () => setRoute(btn.dataset.nav);
  });

  document.getElementById('furiToggle').onclick = () => {
    const p = Store.getState().prefs;
    p.furi = !p.furi;
    Store.save();
    applyPrefs();
    showToast(p.furi ? '已顯示假名標音' : '已隱藏假名（挑戰純漢字！）');
  };

  document.getElementById('rateBtn').onclick = () => {
    const p = Store.getState().prefs;
    const i = SPEEDS.indexOf(Number(p.rate));
    p.rate = SPEEDS[(i + 1) % SPEEDS.length];
    Store.save();
    applyPrefs();
    showToast(`語音速度：${p.rate}×`);
  };

  document.getElementById('themeToggle').onclick = () => {
    const p = Store.getState().prefs;
    p.theme = p.theme === 'dark' ? 'light' : 'dark';
    Store.save();
    applyPrefs();
  };

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (currentRoute === 'study' && ui.session && ui.session.mode === 'flashcard') {
      if (e.code === 'Space') {
        e.preventDefault();
        const rev = document.getElementById('fcRevealBtn');
        if (rev) rev.click();
      } else if (ui.session.flipped && ['1', '2', '3', '4'].includes(e.key)) {
        const gBtn = viewEl.querySelector(`[data-grade="${e.key}"]`);
        if (gBtn) gBtn.click();
      } else if (e.key.toLowerCase() === 'r') {
        const ab = document.getElementById('fcAudioBtn');
        if (ab) ab.click();
      }
    }
  });

  /* Register Service Worker for offline caching when served via http(s) */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then(() => {
        const el = document.getElementById('sbOfflineStatus');
        if (el) el.textContent = '離線快取已就緒';
      }).catch(() => {});
    });
  } else if (location.protocol === 'file:') {
    const el = document.getElementById('sbOfflineStatus');
    if (el) el.textContent = '本機離線模式';
  }

  /* Init */
  applyPrefs();
  renderHome();
})();
