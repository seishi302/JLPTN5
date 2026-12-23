/* Data Expansion, Progressive Stages & SM-2 Spaced Repetition Engine */
(function () {
  const STORAGE_KEY = 'n5_study_state_v1';
  const DAY_MS = 24 * 60 * 60 * 1000;

  /* Flatten raw vocabulary groups into indexed word objects */
  const WORDS = [];
  const WORD_MAP = {};
  (window.N5_RAW_GROUPS || []).forEach((g) => {
    g.items.forEach((arr) => {
      const w = arr[0];
      const r = arr[1] || arr[0];
      const m = arr[2];
      const masu = arr[3] || '';
      const id = 'w' + WORDS.length;
      const obj = { id, w, r, m, masu, cat: g.cat, sub: g.sub, stage: g.stage, pos: g.pos };
      WORDS.push(obj);
      if (!WORD_MAP[w]) WORD_MAP[w] = obj;
    });
  });

  const STAGES = [
    { id: 1, title: '打招呼與人物', desc: '寒暄用語、稱呼、家人與身體', icon: '人' },
    { id: 2, title: '數字與時間', desc: '數字、量詞、日期與星期', icon: '時' },
    { id: 3, title: '地點與方位', desc: '住家、城鎮設施、交通與方向', icon: '道' },
    { id: 4, title: '食物與生活物品', desc: '餐飲、衣物、文具與家電', icon: '食' },
    { id: 5, title: '學習休閒與自然', desc: '學校工作、興趣、天氣與顏色', icon: '学' },
    { id: 6, title: '核心動詞（一）五段', desc: '高頻五段動詞與 ます 形', icon: '動' },
    { id: 7, title: '核心動詞（二）一段與不規則', desc: '上／下一段與 する・来る', icon: '用' },
    { id: 8, title: '形容詞・副詞・疑問詞', desc: 'い/な形容詞、副詞、接續與疑問', icon: '形' }
  ];

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function defaultState() {
    return {
      srs: {},            // { [wordId]: { reps, interval, ease, due, last, mastered } }
      mistakes: [],       // array of wordIds or { type, id, ts }
      wordMistakes: {},   // { [wordId]: count }
      readingsDone: {},   // { [readingId]: { score, total, best, ts } }
      listeningsDone: {}, // { [listeningId]: { correct, ts } }
      daily: { date: todayStr(), reviewed: 0, quizzes: 0, goal: 20 },
      streak: { count: 0, lastDate: '' },
      prefs: { furi: true, theme: 'light', rate: 0.9, voiceURI: '' }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        daily: { ...base.daily, ...(parsed.daily || {}) },
        streak: { ...base.streak, ...(parsed.streak || {}) },
        prefs: { ...base.prefs, ...(parsed.prefs || {}) }
      };
    } catch (_) {
      return defaultState();
    }
  }

  let state = loadState();

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function ensureToday() {
    const t = todayStr();
    if (state.daily.date !== t) {
      state.daily = { date: t, reviewed: 0, quizzes: 0, goal: state.daily.goal || 20 };
    }
  }

  function touchStreak() {
    const t = todayStr();
    if (state.streak.lastDate === t) return;
    const yesterday = new Date(Date.now() - DAY_MS);
    const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    if (state.streak.lastDate === yStr) {
      state.streak.count = (state.streak.count || 0) + 1;
    } else {
      state.streak.count = 1;
    }
    state.streak.lastDate = t;
  }

  /* SM-2 Rating: 1=忘記(Again), 2=模糊(Hard), 3=記得(Good), 4=熟記(Easy) */
  function rateWord(wordId, grade) {
    ensureToday();
    touchStreak();
    const now = Date.now();
    const cur = state.srs[wordId] || { reps: 0, interval: 0, ease: 2.5, due: 0, last: 0, mastered: false };
    let { reps, interval, ease } = cur;

    if (grade === 1) {
      reps = 0;
      interval = 0; // re-queue soon (10 min)
      ease = Math.max(1.3, ease - 0.2);
      state.wordMistakes[wordId] = (state.wordMistakes[wordId] || 0) + 1;
    } else if (grade === 2) {
      reps = Math.max(1, reps);
      interval = interval === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
      ease = Math.max(1.3, ease - 0.12);
    } else if (grade === 3) {
      if (reps === 0) interval = 1;
      else if (reps === 1) interval = 4;
      else interval = Math.round(interval * ease);
      reps += 1;
    } else if (grade === 4) {
      if (reps === 0) interval = 4;
      else if (reps === 1) interval = 8;
      else interval = Math.round(interval * ease * 1.3);
      reps += 1;
      ease = Math.min(3.0, ease + 0.12);
    }

    const due = grade === 1 ? now + 10 * 60 * 1000 : now + interval * DAY_MS;
    const mastered = interval >= 14 || (grade === 4 && reps >= 2);
    state.srs[wordId] = { reps, interval, ease: Number(ease.toFixed(2)), due, last: now, mastered };
    state.daily.reviewed += 1;
    save();
    return state.srs[wordId];
  }

  function previewInterval(wordId, grade) {
    const cur = state.srs[wordId] || { reps: 0, interval: 0, ease: 2.5 };
    if (grade === 1) return '10 分鐘';
    if (grade === 2) return `${cur.interval === 0 ? 1 : Math.max(1, Math.round(cur.interval * 1.2))} 天`;
    if (grade === 3) {
      if (cur.reps === 0) return '1 天';
      if (cur.reps === 1) return '4 天';
      return `${Math.round(cur.interval * cur.ease)} 天`;
    }
    if (cur.reps === 0) return '4 天';
    if (cur.reps === 1) return '8 天';
    return `${Math.round(cur.interval * cur.ease * 1.3)} 天`;
  }

  function toggleManualMastered(wordId) {
    const cur = state.srs[wordId];
    if (cur && cur.mastered) {
      state.srs[wordId] = { ...cur, mastered: false, interval: Math.min(cur.interval || 1, 3), due: Date.now() };
    } else {
      touchStreak();
      state.srs[wordId] = {
        reps: Math.max((cur && cur.reps) || 0, 3),
        interval: Math.max((cur && cur.interval) || 0, 21),
        ease: (cur && cur.ease) || 2.5,
        due: Date.now() + 21 * DAY_MS,
        last: Date.now(),
        mastered: true
      };
    }
    save();
    return state.srs[wordId].mastered;
  }

  function recordQuizResult(wordId, isCorrect) {
    ensureToday();
    touchStreak();
    state.daily.quizzes += 1;
    if (!isCorrect && wordId) {
      state.wordMistakes[wordId] = (state.wordMistakes[wordId] || 0) + 1;
      rateWord(wordId, 1);
    } else if (isCorrect && wordId) {
      const cur = state.srs[wordId];
      if (!cur) {
        state.srs[wordId] = { reps: 1, interval: 1, ease: 2.5, due: Date.now() + DAY_MS, last: Date.now(), mastered: false };
      }
      if (state.wordMistakes[wordId] && state.wordMistakes[wordId] > 0) {
        state.wordMistakes[wordId] -= 1;
        if (state.wordMistakes[wordId] <= 0) delete state.wordMistakes[wordId];
      }
      save();
    } else {
      save();
    }
  }

  function recordReading(id, score, total) {
    ensureToday();
    touchStreak();
    const prev = state.readingsDone[id];
    const best = prev ? Math.max(prev.best, score) : score;
    state.readingsDone[id] = { score, total, best, ts: Date.now() };
    state.daily.quizzes += 1;
    save();
  }

  function recordListening(id, correct) {
    ensureToday();
    touchStreak();
    state.listeningsDone[id] = { correct, ts: Date.now() };
    state.daily.quizzes += 1;
    save();
  }

  function wordStatus(wordId) {
    const rec = state.srs[wordId];
    if (!rec) return 'new';
    if (rec.mastered) return 'mastered';
    if (rec.due <= Date.now()) return 'due';
    return 'learning';
  }

  function getStats() {
    ensureToday();
    let mastered = 0, learning = 0, due = 0, unseen = 0;
    const now = Date.now();
    WORDS.forEach((w) => {
      const r = state.srs[w.id];
      if (!r) unseen++;
      else if (r.mastered) mastered++;
      else if (r.due <= now) due++;
      else learning++;
    });
    const mistakeIds = Object.keys(state.wordMistakes).filter((id) => state.wordMistakes[id] > 0);
    const readingDoneCount = Object.keys(state.readingsDone).length;
    const listeningCorrectCount = Object.values(state.listeningsDone).filter((v) => v.correct).length;
    const listeningDoneCount = Object.keys(state.listeningsDone).length;

    return {
      total: WORDS.length,
      mastered, learning, due, unseen,
      studied: mastered + learning + due,
      mistakeCount: mistakeIds.length,
      mistakeIds,
      readingDoneCount,
      readingTotal: (window.N5_READINGS || []).length,
      listeningDoneCount,
      listeningCorrectCount,
      listeningTotal: (window.N5_LISTENINGS || []).length,
      daily: state.daily,
      streak: state.streak.count || 0
    };
  }

  function getStageStats(stageId) {
    const list = WORDS.filter((w) => w.stage === stageId);
    let mastered = 0, studied = 0, due = 0;
    const now = Date.now();
    list.forEach((w) => {
      const r = state.srs[w.id];
      if (!r) return;
      studied++;
      if (r.mastered) mastered++;
      else if (r.due <= now) due++;
    });
    return { total: list.length, studied, mastered, due, pct: list.length ? Math.round((studied / list.length) * 100) : 0, masteredPct: list.length ? Math.round((mastered / list.length) * 100) : 0 };
  }

  function getDueQueue(limit) {
    const now = Date.now();
    const due = WORDS.filter((w) => state.srs[w.id] && !state.srs[w.id].mastered && state.srs[w.id].due <= now)
      .sort((a, b) => state.srs[a.id].due - state.srs[b.id].due);
    return limit ? due.slice(0, limit) : due;
  }

  function getStudyQueue(stageId, limit) {
    const pool = stageId === 'mistakes'
      ? WORDS.filter((w) => state.wordMistakes[w.id] > 0)
      : stageId === 'due'
      ? getDueQueue()
      : stageId
      ? WORDS.filter((w) => w.stage === Number(stageId))
      : WORDS;

    const now = Date.now();
    const due = pool.filter((w) => state.srs[w.id] && !state.srs[w.id].mastered && state.srs[w.id].due <= now);
    const unseen = pool.filter((w) => !state.srs[w.id]);
    const learning = pool.filter((w) => state.srs[w.id] && !state.srs[w.id].mastered && state.srs[w.id].due > now);
    const combined = [...due, ...unseen, ...learning];
    return limit ? combined.slice(0, limit) : combined;
  }

  function clearMistake(wordId) {
    delete state.wordMistakes[wordId];
    save();
  }

  function exportData() {
    return JSON.stringify({ app: 'n5-study-v1', exportedAt: new Date().toISOString(), state }, null, 2);
  }

  function importData(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    const incoming = parsed && parsed.state ? parsed.state : parsed;
    if (!incoming || typeof incoming !== 'object' || !incoming.srs) {
      throw new Error('備份檔案格式不正確');
    }
    const base = defaultState();
    state = {
      ...base,
      ...incoming,
      daily: { ...base.daily, ...(incoming.daily || {}) },
      streak: { ...base.streak, ...(incoming.streak || {}) },
      prefs: { ...base.prefs, ...(incoming.prefs || {}) }
    };
    save();
  }

  function resetAll() {
    state = defaultState();
    save();
  }

  window.N5Store = {
    WORDS,
    WORD_MAP,
    STAGES,
    getState: () => state,
    save,
    rateWord,
    previewInterval,
    toggleManualMastered,
    recordQuizResult,
    recordReading,
    recordListening,
    wordStatus,
    getStats,
    getStageStats,
    getDueQueue,
    getStudyQueue,
    clearMistake,
    exportData,
    importData,
    resetAll
  };
})();
