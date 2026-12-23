/* Japanese TTS Audio Engine (Web Speech API — Offline Device Voices) */
window.N5Audio = (function () {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  let jaVoices = [];
  let selectedVoiceURI = '';
  let rate = 0.9;
  let activeBtn = null;
  let stopToken = 0;

  function loadVoices() {
    if (!synth) return [];
    const all = synth.getVoices() || [];
    jaVoices = all.filter((v) => /^ja(-|_|$)/i.test(v.lang));
    jaVoices.sort((a, b) => {
      const score = (v) =>
        (/ja[-_]JP/i.test(v.lang) ? 10 : 0) +
        (/natural|neural|kyoko|otoya|haruka|ayumi|ichiro|nanami|keita|google/i.test(v.name) ? 5 : 0);
      return score(b) - score(a);
    });
    return jaVoices;
  }

  if (synth) {
    loadVoices();
    if (typeof synth.onvoiceschanged !== 'undefined') {
      synth.onvoiceschanged = loadVoices;
    }
  }

  function clearActive() {
    if (activeBtn) {
      activeBtn.classList.remove('playing');
      activeBtn = null;
    }
  }

  function stop() {
    stopToken++;
    if (synth) {
      try { synth.cancel(); } catch (_) {}
    }
    clearActive();
  }

  function pickVoice(preferSecond) {
    if (!jaVoices.length) loadVoices();
    if (selectedVoiceURI) {
      const found = jaVoices.find((v) => v.voiceURI === selectedVoiceURI);
      if (found && !preferSecond) return found;
    }
    if (preferSecond && jaVoices.length > 1) return jaVoices[1];
    return jaVoices[0] || null;
  }

  function cleanText(raw) {
    return String(raw || '')
      .replace(/〜/g, '')
      .replace(/（.*?）/g, '')
      .replace(/\(.*?\)/g, '')
      .trim();
  }

  function speak(text, opts) {
    opts = opts || {};
    stop();
    const myToken = stopToken;
    const t = cleanText(text);
    if (!t) return;

    if (!synth) {
      if (window.showToast) window.showToast('此瀏覽器不支援語音朗讀，請使用 Chrome / Safari / Edge');
      return;
    }

    const utt = new SpeechSynthesisUtterance(t);
    utt.lang = 'ja-JP';
    const voice = pickVoice(false);
    if (voice) utt.voice = voice;
    utt.rate = opts.rate || rate;
    utt.pitch = opts.pitch || 1.0;

    if (opts.btn) {
      activeBtn = opts.btn;
      activeBtn.classList.add('playing');
    }

    utt.onend = () => {
      if (myToken === stopToken) {
        clearActive();
        if (opts.onEnd) opts.onEnd();
      }
    };
    utt.onerror = () => {
      if (myToken === stopToken) clearActive();
    };

    try {
      synth.speak(utt);
    } catch (_) {
      clearActive();
      if (window.showToast) window.showToast('無法播放語音，請確認裝置已安裝日文語音包');
    }
  }

  function playDialogue(lines, opts) {
    opts = opts || {};
    stop();
    const myToken = stopToken;
    if (!synth || !Array.isArray(lines) || !lines.length) {
      if (window.showToast && !synth) window.showToast('此瀏覽器不支援語音朗讀');
      return;
    }
    if (opts.btn) {
      activeBtn = opts.btn;
      activeBtn.classList.add('playing');
    }
    let idx = 0;
    const next = () => {
      if (myToken !== stopToken) return;
      if (idx >= lines.length) {
        clearActive();
        if (opts.onEnd) opts.onEnd();
        return;
      }
      const line = lines[idx++];
      const utt = new SpeechSynthesisUtterance(cleanText(line.text));
      utt.lang = 'ja-JP';
      const isB = line.sp === 'B';
      const voice = pickVoice(isB);
      if (voice) utt.voice = voice;
      utt.rate = opts.rate || rate;
      utt.pitch = isB ? 0.88 : (line.sp === 'A' ? 1.06 : 1.0);
      utt.onend = () => {
        if (myToken === stopToken) setTimeout(next, 280);
      };
      utt.onerror = () => {
        if (myToken === stopToken) clearActive();
      };
      try {
        synth.speak(utt);
      } catch (_) {
        clearActive();
      }
    };
    next();
  }

  function playReading(text, opts) {
    const lines = String(text || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        if (/^[A客][:：]/.test(l)) return { sp: 'A', text: l.replace(/^[A客][:：]/, '') };
        if (/^[B店][:：]/.test(l)) return { sp: 'B', text: l.replace(/^(B|店員)[:：]/, '') };
        return { sp: 'N', text: l };
      });
    playDialogue(lines, opts);
  }

  return {
    speak,
    playDialogue,
    playReading,
    stop,
    getVoices: () => loadVoices(),
    hasJapaneseVoice: () => loadVoices().length > 0,
    isSupported: () => Boolean(synth),
    setRate: (r) => { rate = Number(r) || 0.9; },
    getRate: () => rate,
    setVoiceURI: (uri) => { selectedVoiceURI = uri || ''; },
    getVoiceURI: () => selectedVoiceURI
  };
})();
