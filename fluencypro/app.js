/**
 * FluencyPro — app.js
 * Corrigido: sem lookbehind regex (compativel com Safari/iOS)
 */

"use strict";

/* ═══════════════════════════════════════
   STORAGE
═══════════════════════════════════════ */
var Storage = {
  KEY: 'fluencypro_library',
  getAll: function() {
    try { return JSON.parse(localStorage.getItem(this.KEY) || '[]'); }
    catch(e) { return []; }
  },
  save: function(study) {
    var all = this.getAll();
    var idx = -1;
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === study.id) { idx = i; break; }
    }
    if (idx >= 0) all[idx] = study;
    else all.unshift(study);
    localStorage.setItem(this.KEY, JSON.stringify(all));
  },
  remove: function(id) {
    var all = this.getAll().filter(function(s) { return s.id !== id; });
    localStorage.setItem(this.KEY, JSON.stringify(all));
  },
  get: function(id) {
    var all = this.getAll();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === id) return all[i];
    }
    return null;
  }
};

/* ═══════════════════════════════════════
   TTS (Web Speech API)
═══════════════════════════════════════ */
var TTS = {
  synth: window.speechSynthesis || null,
  utterance: null,
  accent: 'en-US',
  rate: 0.9,

  isSupported: function() {
    return !!window.speechSynthesis;
  },

  speak: function(text, onEnd) {
    this.stop();
    if (!this.isSupported()) return;

    var utt = new SpeechSynthesisUtterance(text);
    utt.lang  = this.accent;
    utt.rate  = parseFloat(this.rate) || 0.9;
    utt.pitch = 1.0;

    try {
      var voices = this.synth.getVoices();
      var chosen = null;
      for (var i = 0; i < voices.length; i++) {
        if (voices[i].lang === this.accent) { chosen = voices[i]; break; }
      }
      if (!chosen) {
        for (var j = 0; j < voices.length; j++) {
          if (voices[j].lang.indexOf('en') === 0) { chosen = voices[j]; break; }
        }
      }
      if (chosen) utt.voice = chosen;
    } catch(e) {}

    this.utterance = utt;
    if (typeof onEnd === 'function') {
      utt.onend   = onEnd;
      utt.onerror = onEnd;
    }
    this.synth.speak(utt);
  },

  stop: function() {
    try { if (this.synth) this.synth.cancel(); } catch(e) {}
    this.utterance = null;
  },

  isSpeaking: function() {
    return this.synth ? this.synth.speaking : false;
  }
};

/* ═══════════════════════════════════════
   TRANSLATE (MyMemory API — gratuito)
═══════════════════════════════════════ */
var Translate = {
  cache: {},

  sleep: function(ms) {
    return new Promise(function(r) { setTimeout(r, ms); });
  },

  translateBatch: async function(texts) {
    var results = [];
    for (var i = 0; i < texts.length; i++) {
      var text = texts[i];
      if (this.cache[text]) {
        results.push(this.cache[text]);
        continue;
      }
      try {
        var encoded = encodeURIComponent(text.slice(0, 400));
        var url = 'https://api.mymemory.translated.net/get?q=' + encoded + '&langpair=en|pt-BR';
        var res  = await fetch(url);
        var data = await res.json();
        var tr   = (data && data.responseData && data.responseData.translatedText)
                   ? data.responseData.translatedText : text;
        this.cache[text] = tr;
        results.push(tr);
        await this.sleep(120);
      } catch(e) {
        results.push('[traducao indisponivel]');
      }
    }
    return results;
  }
};

/* ═══════════════════════════════════════
   SPLITTER — sem lookbehind (compativel Safari iOS)
═══════════════════════════════════════ */
var Splitter = {
  split: function(text) {
    var clean = text
      .replace(/\r\n/g, '\n')
      .replace(/\n{2,}/g, ' ')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean) return [];

    // Protege abreviacoes
    var abbrevs = ['Mr','Mrs','Ms','Dr','Prof','Sr','Jr',
                   'vs','etc','St','Ave','No','Inc','Ltd'];
    abbrevs.forEach(function(a) {
      var re = new RegExp(a + '\\.', 'g');
      clean = clean.replace(re, a + '@@');
    });

    // Divide sem lookbehind: percorre char a char
    var SEP = '\x01';
    var result = '';
    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      result += ch;
      if (ch === '.' || ch === '!' || ch === '?') {
        var j = i + 1;
        while (j < clean.length && clean[j] === ' ') j++;
        if (j < clean.length) {
          var next = clean[j];
          var isMaj = (next >= 'A' && next <= 'Z') ||
                      next === '"' || next === "'" || next === '(';
          if (isMaj) result += SEP;
        }
      }
    }

    var raw = result.split(SEP);
    var sentences = [];
    raw.forEach(function(s) {
      var restored = s.replace(/@@/g, '.').trim();
      if (restored.length > 3) sentences.push(restored);
    });
    return sentences;
  }
};

/* ═══════════════════════════════════════
   APP CONTROLLER
═══════════════════════════════════════ */
var App = {

  currentStudy: null,
  currentMode: 'home',

  lbl: {
    index: 0, isPlaying: false, isLoop: false,
    repeatTarget: 5, repeatCount: 0
  },

  full: {
    index: 0, isPlaying: false, isLoop: false,
    speeds: [0.6, 0.8, 0.9, 1.0, 1.2, 1.5], speedIndex: 2
  },

  init: function() {
    if (TTS.isSupported()) {
      try {
        window.speechSynthesis.onvoiceschanged = function() {};
        window.speechSynthesis.getVoices();
      } catch(e) {}
    }
    this.renderLibraryPreview();
  },

  /* ── NAVIGATION ── */
  showHome: function() {
    var splash = document.getElementById('splash');
    splash.classList.add('fade-out');
    setTimeout(function() {
      splash.classList.add('hidden');
      document.getElementById('app').classList.remove('hidden');
    }, 500);
    this.navigate('home');
  },

  navigate: function(screen) {
    TTS.stop();
    this.currentMode = screen;

    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) {
      screens[i].classList.remove('active');
      screens[i].classList.add('hidden');
    }

    var map = { home:'screenHome', hub:'screenHub', line:'screenLine', full:'screenFull' };
    var el = document.getElementById(map[screen]);
    if (el) { el.classList.remove('hidden'); el.classList.add('active'); }

    var btnBack = document.getElementById('btnBack');
    if (btnBack) btnBack.classList.toggle('hidden', screen === 'home');

    var titles = { home:'FluencyPro', hub:'Sessao', line:'Linha a Linha', full:'Texto + Audio' };
    var navTitle = document.getElementById('navTitle');
    if (navTitle) navTitle.textContent = titles[screen] || 'FluencyPro';
  },

  goBack: function() {
    var prevMap = { hub:'home', line:'hub', full:'hub' };
    var prev = prevMap[this.currentMode] || 'home';
    this.navigate(prev);
    if (prev === 'hub') this.renderHub();
  },

  /* ── TEXT INPUT ── */
  onTextInput: function() {
    var val = document.getElementById('inputText').value;
    document.getElementById('charCount').textContent = val.length + ' chars';
  },

  setAccent: function(accent, btn) {
    TTS.accent = accent;
    var btns = document.querySelectorAll('#accentToggle .seg-btn');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
    btn.classList.add('active');
  },

  updateSpeedLabel: function(input) {
    var val = parseFloat(input.value).toFixed(1);
    document.getElementById('speedLabel').textContent = val + 'x';
    TTS.rate = parseFloat(val);
  },

  /* ── PROCESS TEXT ── */
  processText: async function() {
    var text = document.getElementById('inputText').value.trim();
    if (!text) { this.toast('Cole um texto em ingles primeiro'); return; }
    if (text.length < 10) { this.toast('Texto muito curto'); return; }

    var btn = document.getElementById('btnProcess');
    btn.disabled = true;
    var overlay = this.createOverlay('Analisando texto...');
    document.body.appendChild(overlay);

    try {
      overlay.querySelector('.processing-text').textContent = 'Dividindo em frases...';
      var sentences = Splitter.split(text);
      if (!sentences.length) throw new Error('Nao foi possivel dividir o texto.');

      overlay.querySelector('.processing-text').textContent =
        'Traduzindo ' + sentences.length + ' frases...';
      var translations = await Translate.translateBatch(sentences);

      var study = {
        id: Date.now().toString(),
        title: sentences[0].slice(0, 60) + (sentences[0].length > 60 ? '...' : ''),
        text: text,
        sentences: sentences,
        translations: translations,
        progress: new Array(sentences.length).fill(false),
        createdAt: new Date().toISOString()
      };

      Storage.save(study);
      this.currentStudy = study;
      overlay.remove();
      btn.disabled = false;
      this.toast(sentences.length + ' frases prontas!');
      this.renderHub();
      this.navigate('hub');
      this.renderLibraryPreview();

    } catch(err) {
      overlay.remove();
      btn.disabled = false;
      this.toast('Erro: ' + (err.message || err));
    }
  },

  createOverlay: function(msg) {
    var div = document.createElement('div');
    div.className = 'processing-overlay';
    div.innerHTML = '<div class="spinner"></div><p class="processing-text">' + msg + '</p>';
    return div;
  },

  editText: function() {
    if (!this.currentStudy) return;
    document.getElementById('inputText').value = this.currentStudy.text;
    this.onTextInput();
    this.navigate('home');
    this.toast('Edite e clique em Processar Texto para atualizar');
  },

  /* ── STUDY HUB ── */
  renderHub: function() {
    if (!this.currentStudy) return;
    var s    = this.currentStudy;
    var done = s.progress.filter(function(x) { return !!x; }).length;
    var pct  = s.sentences.length ? Math.round((done / s.sentences.length) * 100) : 0;

    document.getElementById('studyTitle').textContent =
      s.title.slice(0, 40) + (s.title.length > 40 ? '...' : '');
    document.getElementById('statSentences').textContent = s.sentences.length + ' frases';
    document.getElementById('statWords').textContent = s.text.split(/\s+/).length + ' palavras';
    document.getElementById('progressBar').style.width = pct + '%';
    document.getElementById('progressLabel').textContent = pct + '%';

    var list = document.getElementById('sentenceList');
    list.innerHTML = '';
    var self = this;
    s.sentences.forEach(function(sen, i) {
      var item = document.createElement('div');
      item.className = 'sentence-item' + (s.progress[i] ? ' done' : '');
      item.innerHTML =
        '<span class="sentence-num">' + (i+1) + '</span>' +
        (s.progress[i] ? '<svg class="sentence-done-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : '') +
        '<span class="sentence-text">' + self.escapeHtml(sen) + '</span>';
      item.onclick = (function(idx) { return function() { self.startLineByLine(idx); }; })(i);
      list.appendChild(item);
    });
  },

  resetProgress: function() {
    if (!this.currentStudy) return;
    this.currentStudy.progress = new Array(this.currentStudy.sentences.length).fill(false);
    Storage.save(this.currentStudy);
    this.renderHub();
    this.toast('Progresso resetado');
  },

  /* ── LINE BY LINE ── */
  startLineByLine: function(index) {
    if (!this.currentStudy) return;
    this.lbl.index = index || 0;
    this.lbl.isPlaying = false;
    this.lbl.isLoop = false;
    this.lbl.repeatCount = 0;
    this.navigate('line');
    this.renderLBL();
  },

  renderLBL: function() {
    var s = this.currentStudy;
    var i = this.lbl.index;
    document.getElementById('lblCurrent').textContent = i + 1;
    document.getElementById('lblTotal').textContent   = s.sentences.length;
    var pct = Math.round(((i+1) / s.sentences.length) * 100);
    document.getElementById('lblProgressFill').style.width = pct + '%';
    document.getElementById('lblSentenceEn').textContent = s.sentences[i] || '-';

    var ptEl  = document.getElementById('lblSentencePt');
    var togEl = document.getElementById('btnToggleTranslation');
    ptEl.classList.add('hidden');
    ptEl.textContent = s.translations[i] || '-';
    togEl.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 8l4 4-4 4"/><path d="M12 6h7a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1v-3"/></svg> Ver traducao';

    document.getElementById('btnDone').classList.toggle('done', !!s.progress[i]);
    this.updateRepeatDisplay();
    document.getElementById('lblCard').classList.remove('playing');
    this.setPlayIcon(false);
  },

  toggleTranslation: function() {
    var ptEl    = document.getElementById('lblSentencePt');
    var togEl   = document.getElementById('btnToggleTranslation');
    var showing = !ptEl.classList.contains('hidden');
    if (showing) {
      ptEl.classList.add('hidden');
      togEl.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 8l4 4-4 4"/><path d="M12 6h7a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1v-3"/></svg> Ver traducao';
    } else {
      ptEl.classList.remove('hidden');
      togEl.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 8l4 4-4 4"/><path d="M12 6h7a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1v-3"/></svg> Ocultar traducao';
    }
  },

  togglePlay: function() {
    if (!TTS.isSupported()) { this.toast('Audio nao suportado neste navegador'); return; }
    if (this.lbl.isPlaying) this.stopLBL();
    else this.playCurrentSentence();
  },

  playCurrentSentence: function() {
    var self     = this;
    var sentence = this.currentStudy.sentences[this.lbl.index];
    this.lbl.isPlaying = true;
    this.setPlayIcon(true);
    document.getElementById('lblCard').classList.add('playing');

    TTS.speak(sentence, function() {
      if (!self.lbl.isPlaying) return;
      if (self.lbl.isLoop) {
        self.lbl.repeatCount++;
        self.updateRepeatDisplay();
        var infinite  = self.lbl.repeatTarget === 0;
        var keepGoing = infinite || self.lbl.repeatCount < self.lbl.repeatTarget;
        if (keepGoing) {
          setTimeout(function() { if (self.lbl.isPlaying) self.playCurrentSentence(); }, 400);
        } else {
          self.lbl.repeatCount = 0;
          self.updateRepeatDisplay();
          setTimeout(function() { self.nextSentence(true); }, 600);
        }
      } else {
        self.stopLBL();
      }
    });
  },

  stopLBL: function() {
    TTS.stop();
    this.lbl.isPlaying = false;
    this.setPlayIcon(false);
    document.getElementById('lblCard').classList.remove('playing');
  },

  setPlayIcon: function(playing) {
    document.getElementById('iconPlay').classList.toggle('hidden', playing);
    document.getElementById('iconPause').classList.toggle('hidden', !playing);
  },

  toggleLoop: function() {
    this.lbl.isLoop = !this.lbl.isLoop;
    this.lbl.repeatCount = 0;
    document.getElementById('btnLoop').classList.toggle('active', this.lbl.isLoop);
    this.updateRepeatDisplay();
    this.toast(this.lbl.isLoop ? 'Loop ativado' : 'Loop desativado');
  },

  setRepeat: function(reps, btn) {
    this.lbl.repeatTarget = reps;
    this.lbl.repeatCount  = 0;
    var btns = document.querySelectorAll('.repeat-settings .seg-btn');
    for (var i = 0; i < btns.length; i++) btns[i].classList.remove('active');
    btn.classList.add('active');
    this.updateRepeatDisplay();
  },

  updateRepeatDisplay: function() {
    document.getElementById('repeatCurrent').textContent = this.lbl.repeatCount;
    document.getElementById('repeatTarget').textContent  =
      this.lbl.repeatTarget === 0 ? 'inf' : this.lbl.repeatTarget;
    document.getElementById('repeatDisplay').style.opacity = this.lbl.isLoop ? '1' : '0.3';
  },

  prevSentence: function() {
    this.stopLBL();
    this.lbl.repeatCount = 0;
    if (this.lbl.index > 0) { this.lbl.index--; this.renderLBL(); }
  },

  nextSentence: function(auto) {
    this.stopLBL();
    this.lbl.repeatCount = 0;
    var self = this;
    if (this.lbl.index < this.currentStudy.sentences.length - 1) {
      this.lbl.index++;
      this.renderLBL();
      if (auto && this.lbl.isLoop) {
        setTimeout(function() { self.playCurrentSentence(); }, 200);
      }
    } else {
      this.toast('Fim das frases!');
    }
  },

  markDone: function() {
    var i = this.lbl.index;
    this.currentStudy.progress[i] = !this.currentStudy.progress[i];
    Storage.save(this.currentStudy);
    var btn = document.getElementById('btnDone');
    btn.classList.toggle('done', this.currentStudy.progress[i]);
    var self = this;
    if (this.currentStudy.progress[i]) {
      this.toast('Frase marcada como estudada');
      setTimeout(function() { self.nextSentence(); }, 600);
    } else {
      this.toast('Marcacao removida');
    }
  },

  /* ── FULL TEXT ── */
  startFullText: function() {
    if (!this.currentStudy) return;
    this.full.index     = 0;
    this.full.isPlaying = false;
    TTS.rate = this.full.speeds[this.full.speedIndex];
    this.navigate('full');
    this.renderFullText();
    this.updateFullPlayer();
  },

  renderFullText: function() {
    var s   = this.currentStudy;
    var con = document.getElementById('fullTextContainer');
    var self = this;
    con.innerHTML = '';
    s.sentences.forEach(function(sen, i) {
      var span = document.createElement('span');
      span.className = 'full-sentence' + (s.progress[i] ? ' done' : '');
      span.dataset.index = i;
      span.textContent = sen;
      span.onclick = (function(idx) { return function() { self.jumpToFull(idx); }; })(i);
      con.appendChild(span);
      con.appendChild(document.createTextNode(' '));
    });
    document.getElementById('fullTotalNum').textContent = s.sentences.length;
  },

  updateFullPlayer: function() {
    var s   = this.currentStudy;
    var i   = this.full.index;
    var pct = s.sentences.length ? Math.round((i / s.sentences.length) * 100) : 0;
    document.getElementById('fullProgressFill').style.width = pct + '%';
    document.getElementById('fullCurrentNum').textContent   = i + 1;
    document.getElementById('fullSpeedLabel').textContent   =
      this.full.speeds[this.full.speedIndex] + 'x';

    var spans = document.querySelectorAll('.full-sentence');
    for (var j = 0; j < spans.length; j++) {
      spans[j].classList.toggle('active', j === i);
    }
    var active = document.querySelector('.full-sentence.active');
    if (active) {
      try { active.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      catch(e) { active.scrollIntoView(); }
    }
  },

  toggleFullPlay: function() {
    if (!TTS.isSupported()) { this.toast('Audio nao suportado'); return; }
    if (this.full.isPlaying) this.stopFull();
    else this.playFullFrom(this.full.index);
  },

  playFullFrom: function(index) {
    var s    = this.currentStudy;
    var self = this;
    if (index >= s.sentences.length) {
      if (this.full.isLoop) { this.full.index = 0; this.playFullFrom(0); }
      else { this.stopFull(); this.toast('Texto completo narrado!'); }
      return;
    }
    this.full.index     = index;
    this.full.isPlaying = true;
    this.setFullPlayIcon(true);
    this.updateFullPlayer();
    TTS.rate = this.full.speeds[this.full.speedIndex];
    TTS.speak(s.sentences[index], function() {
      if (!self.full.isPlaying) return;
      setTimeout(function() { self.playFullFrom(index + 1); }, 300);
    });
  },

  stopFull: function() {
    TTS.stop();
    this.full.isPlaying = false;
    this.setFullPlayIcon(false);
  },

  setFullPlayIcon: function(playing) {
    document.getElementById('iconFullPlay').classList.toggle('hidden', playing);
    document.getElementById('iconFullPause').classList.toggle('hidden', !playing);
  },

  fullPrev: function() {
    var was = this.full.isPlaying;
    this.stopFull();
    if (this.full.index > 0) {
      this.full.index--;
      this.updateFullPlayer();
      if (was) this.playFullFrom(this.full.index);
    }
  },

  fullNext: function() {
    var was = this.full.isPlaying;
    this.stopFull();
    if (this.full.index < this.currentStudy.sentences.length - 1) {
      this.full.index++;
      this.updateFullPlayer();
      if (was) this.playFullFrom(this.full.index);
    }
  },

  jumpToFull: function(i) {
    var was = this.full.isPlaying;
    this.stopFull();
    this.full.index = i;
    this.updateFullPlayer();
    if (was) this.playFullFrom(i);
  },

  toggleFullLoop: function() {
    this.full.isLoop = !this.full.isLoop;
    document.getElementById('btnFullLoop').classList.toggle('active', this.full.isLoop);
    this.toast(this.full.isLoop ? 'Loop ativado' : 'Loop desativado');
  },

  cycleSpeed: function() {
    this.full.speedIndex = (this.full.speedIndex + 1) % this.full.speeds.length;
    TTS.rate = this.full.speeds[this.full.speedIndex];
    document.getElementById('fullSpeedLabel').textContent = TTS.rate + 'x';
    this.toast('Velocidade: ' + TTS.rate + 'x');
    if (this.full.isPlaying) this.playFullFrom(this.full.index);
  },

  /* ── LIBRARY ── */
  renderLibraryPreview: function() {
    var all     = Storage.getAll();
    var preview = document.getElementById('libraryPreview');
    var cards   = document.getElementById('libraryCards');
    if (!all.length) { preview.classList.add('hidden'); return; }
    preview.classList.remove('hidden');
    cards.innerHTML = '';
    var self = this;
    all.slice(0, 3).forEach(function(s) { cards.appendChild(self.createLibraryCard(s)); });
  },

  toggleLibrary: function() {
    var drawer  = document.getElementById('libraryDrawer');
    var overlay = document.getElementById('drawerOverlay');
    var isOpen  = drawer.classList.contains('open');
    if (isOpen) {
      drawer.classList.remove('open');
      overlay.classList.remove('show');
      overlay.classList.add('hidden');
    } else {
      this.renderDrawer();
      drawer.classList.remove('hidden');
      overlay.classList.remove('hidden');
      requestAnimationFrame(function() {
        drawer.classList.add('open');
        overlay.classList.add('show');
      });
    }
  },

  renderDrawer: function() {
    var all     = Storage.getAll();
    var content = document.getElementById('drawerContent');
    var self    = this;
    content.innerHTML = '';
    if (!all.length) {
      content.innerHTML = '<div class="drawer-empty">Nenhum texto salvo ainda.<br/>Processe um texto para comecar!</div>';
      return;
    }
    all.forEach(function(s) { content.appendChild(self.createLibraryCard(s)); });
  },

  createLibraryCard: function(study) {
    var done  = study.progress ? study.progress.filter(function(x) { return !!x; }).length : 0;
    var total = study.sentences ? study.sentences.length : 0;
    var pct   = total ? Math.round((done / total) * 100) : 0;
    var date  = study.createdAt ? new Date(study.createdAt).toLocaleDateString('pt-BR') : '';

    var card = document.createElement('div');
    card.className = 'library-card';
    card.innerHTML =
      '<div class="library-card-info">' +
        '<div class="library-card-title">' + this.escapeHtml(study.title) + '</div>' +
        '<div class="library-card-meta">' + total + ' frases &middot; ' + pct + '% concluido &middot; ' + date + '</div>' +
      '</div>' +
      '<button class="library-card-del" title="Deletar">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
        '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>' +
        '<path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>' +
      '</button>';

    var self = this;
    var id   = study.id;
    card.querySelector('.library-card-info').onclick = function() {
      self.openStudy(id); self.toggleLibrary();
    };
    card.querySelector('.library-card-del').onclick = function(e) {
      e.stopPropagation(); self.deleteStudy(id);
    };
    return card;
  },

  openStudy: function(id) {
    var study = Storage.get(id);
    if (!study) return;
    this.currentStudy = study;
    this.renderHub();
    this.navigate('hub');
    this.renderLibraryPreview();
  },

  deleteStudy: function(id) {
    Storage.remove(id);
    if (this.currentStudy && this.currentStudy.id === id) {
      this.currentStudy = null;
      this.navigate('home');
    }
    this.renderDrawer();
    this.renderLibraryPreview();
    this.toast('Texto removido');
  },

  /* ── UTILS ── */
  toast: function(msg, duration) {
    var dur = duration || 2500;
    var el  = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(function() {
      el.classList.remove('show');
      setTimeout(function() { el.classList.add('hidden'); }, 300);
    }, dur);
  },

  escapeHtml: function(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
};

/* ── BOOT ── */
document.addEventListener('DOMContentLoaded', function() { App.init(); });
