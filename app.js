/* WoW Death Roll — standalone port of the canvas Page, plus a saved career record. v1.0.0 */
(function () {
  "use strict";
  var VERSION = "1.0.0";

  var PRESETS = [100, 1000, 10000, 100000];
  var FIREFLY_LOW = ["Ooh, that's getting spicy 🔥", "Your move, handsome.", "Don't you dare roll a 1 on me.", "Sweating yet, champion?"];
  var FIREFLY_HIGH = ["Plenty of room. Relax, babe.", "Easy gold.", "Your turn, love.", "Mm, nice and safe."];
  var KEY_CAREER = "deathroll.career.v1";
  var KEY_MUSIC = "deathroll.music.v1";

  function gold(n) {
    var sign = n < 0 ? "-" : n > 0 ? "+" : "";
    return sign + Math.abs(n).toLocaleString();
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // ------------------------------------------------------------------
  // Tavern music: an original 6/8 jig in D Dorian, synthesized live with Web Audio.
  // ------------------------------------------------------------------
  var EIGHTH = 60 / 116 / 3; // dotted-quarter jig tempo ~116 bpm
  var A_FLUTE = [74, 0, 77, 81, 0, 77, 79, 0, 77, 76, 74, 72, 74, 0, 72, 69, 72, 74, 76, 77, 76, 72, 0, 0,
    77, 0, 81, 84, 0, 81, 83, 81, 79, 81, 79, 77, 76, 0, 74, 72, 74, 76, 74, 0, 0, 69, 0, 0];
  var A2_FLUTE = [74, 0, 77, 81, 0, 77, 79, 0, 77, 76, 74, 72, 74, 0, 72, 69, 72, 74, 76, 77, 76, 72, 0, 0,
    77, 0, 81, 84, 0, 81, 83, 81, 79, 81, 79, 77, 76, 77, 79, 81, 79, 77, 76, 74, 0, 0, 0, 0];
  var B_FLUTE = [81, 0, 81, 84, 81, 79, 79, 0, 77, 76, 74, 72, 74, 76, 77, 81, 79, 77, 76, 0, 0, 72, 0, 0,
    84, 0, 83, 81, 79, 77, 79, 0, 81, 83, 81, 79, 77, 79, 77, 76, 74, 72, 74, 0, 0, 62, 0, 0];
  var FLUTE = A_FLUTE.concat(A2_FLUTE, B_FLUTE, B_FLUTE);
  var ROOTS = [50, 55, 48, 50, 50, 55, 48, 50, 50, 55, 48, 50, 50, 55, 48, 50,
    57, 55, 48, 50, 57, 55, 48, 50, 57, 55, 48, 50, 57, 55, 48, 50];
  var MINOR = ROOTS.map(function (r, i) { return i >= 16 ? (r === 57 || r === 50) : r === 50; });
  var TOTAL_STEPS = 32 * 6;

  function TavernAudio() {
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) throw new Error("no audio");
    var ctx = this.ctx = new Ctor();
    this.master = ctx.createGain();
    this.master.gain.value = 0.2 * this.volume;
    var delay = ctx.createDelay(1);
    delay.delayTime.value = 0.19;
    var fb = ctx.createGain(); fb.gain.value = 0.22;
    var wet = ctx.createGain(); wet.gain.value = 0.18;
    var lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600;
    this.master.connect(ctx.destination);
    this.master.connect(delay);
    delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(wet); wet.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = 1; this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 1.1; this.sfx.connect(this.master);
    var len = Math.floor(ctx.sampleRate * 0.2);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = this.noise.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.timer = null; this.step = 0; this.nextTime = 0; this.playing = false;
    var self = this;
    this.tick = function () {
      if (!self.playing) return;
      while (self.nextTime < self.ctx.currentTime + 0.25) {
        self.scheduleStep(self.step, self.nextTime);
        self.nextTime += EIGHTH;
        self.step = (self.step + 1) % TOTAL_STEPS;
      }
      self.timer = setTimeout(self.tick, 60);
    };
  }
  TavernAudio.prototype.volume = 0.7;
  TavernAudio.prototype.enabled = true;
  TavernAudio.prototype.resume = function () { if (this.ctx.state === "suspended") { var p = this.ctx.resume(); if (p && p.catch) p.catch(function () {}); } };
  TavernAudio.prototype.setVolume = function (v) { this.volume = v; this.master.gain.setTargetAtTime(0.2 * v, this.ctx.currentTime, 0.05); };
  TavernAudio.prototype.setEnabled = function (on) {
    this.enabled = on;
    var now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(on ? 0.2 * this.volume : 0, now, 0.08);
    if (on) this.start(); else this.stopSoon();
  };
  TavernAudio.prototype.start = function () {
    if (this.playing) return;
    this.playing = true;
    this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.08);
    this.tick();
  };
  TavernAudio.prototype.stopSoon = function () {
    this.playing = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.step = Math.floor(this.step / 6) * 6;
  };
  TavernAudio.prototype.hz = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };
  TavernAudio.prototype.lute = function (m, t, vel) {
    var ctx = this.ctx;
    var o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = this.hz(m);
    var o2 = ctx.createOscillator(); o2.type = "triangle"; o2.frequency.value = this.hz(m); o2.detune.value = 6;
    var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(520, t + 0.35);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    var mix = ctx.createGain(); mix.gain.value = 0.5;
    o.connect(mix); o2.connect(mix); mix.connect(f); f.connect(g); g.connect(this.music);
    o.start(t); o2.start(t); o.stop(t + 0.6); o2.stop(t + 0.6);
  };
  TavernAudio.prototype.flute = function (m, t, dur) {
    var ctx = this.ctx;
    var o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = this.hz(m);
    var lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    var depth = ctx.createGain(); depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(this.hz(m) * 0.008, t + 0.18);
    lfo.connect(depth); depth.connect(o.frequency);
    var breath = ctx.createBufferSource(); breath.buffer = this.noise; breath.loop = true;
    var bf = ctx.createBiquadFilter(); bf.type = "bandpass"; bf.frequency.value = this.hz(m) * 2;
    var bg = ctx.createGain(); bg.gain.value = 0.025;
    breath.connect(bf); bf.connect(bg);
    var g = ctx.createGain(); var end = t + dur;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22, t + 0.05);
    g.gain.setValueAtTime(0.2, Math.max(t + 0.05, end - 0.05)); g.gain.exponentialRampToValueAtTime(0.0001, end + 0.04);
    o.connect(g); bg.connect(g); g.connect(this.music);
    o.start(t); lfo.start(t); breath.start(t); o.stop(end + 0.08); lfo.stop(end + 0.08); breath.stop(end + 0.08);
  };
  TavernAudio.prototype.bass = function (m, t, dur) {
    var ctx = this.ctx;
    var o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = this.hz(m);
    var f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 600;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + 0.03);
    g.gain.setValueAtTime(0.28, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    o.connect(f); f.connect(g); g.connect(this.music);
    o.start(t); o.stop(t + dur + 0.1);
  };
  TavernAudio.prototype.drum = function (t, accent) {
    var ctx = this.ctx;
    var o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(accent ? 130 : 110, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    var g = ctx.createGain(); g.gain.setValueAtTime(accent ? 0.7 : 0.42, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g); g.connect(this.music);
    o.start(t); o.stop(t + 0.25);
  };
  TavernAudio.prototype.tickNoise = function (t, vel) {
    var ctx = this.ctx;
    var s = ctx.createBufferSource(); s.buffer = this.noise;
    var f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 6500;
    var g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    s.connect(f); f.connect(g); g.connect(this.music);
    s.start(t); s.stop(t + 0.08);
  };
  TavernAudio.prototype.scheduleStep = function (step, t) {
    var bar = Math.floor(step / 6), beat = step % 6, root = ROOTS[bar];
    var third = root + (MINOR[bar] ? 3 : 4);
    var arp = [root + 12, root + 19, third + 12, root + 24, third + 12, root + 19];
    var lastBar = bar === 31;
    if (!(lastBar && beat >= 4)) this.lute(arp[beat], t, beat === 0 || beat === 3 ? 0.2 : 0.14);
    if (beat === 0) this.lute(root, t, 0.16);
    if (beat === 0) this.bass(root - 12, t, EIGHTH * 3);
    if (beat === 3) this.bass(root - 12 + 7, t, EIGHTH * 3);
    if (beat === 0) this.drum(t, true);
    if (beat === 3) this.drum(t, false);
    if (beat === 2 || beat === 5) this.tickNoise(t, beat === 5 ? 0.07 : 0.05);
    var n = FLUTE[step];
    if (n > 0) {
      var len = 1;
      while (step + len < TOTAL_STEPS && FLUTE[step + len] === 0 && len < 5) len += 1;
      this.flute(n, t, EIGHTH * len * 0.92);
    }
  };
  TavernAudio.prototype.victory = function () {
    if (!this.enabled) return;
    this.resume();
    var ctx = this.ctx, t0 = ctx.currentTime + 0.05, i;
    for (i = 0; i < 3; i++) {
      var t = t0 + i * 0.09;
      var o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = 2600 + i * 350 + Math.random() * 120;
      var o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = 4100 + i * 200;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g); o2.connect(g); g.connect(this.sfx);
      o.start(t); o2.start(t); o.stop(t + 0.3); o2.stop(t + 0.3);
    }
    var notes = [62, 65, 69, 74], self = this;
    notes.forEach(function (m, j) {
      var tt = t0 + 0.3 + j * 0.11;
      var oo = ctx.createOscillator(); oo.type = "triangle"; oo.frequency.value = self.hz(m);
      var gg = ctx.createGain(); var dur = j === notes.length - 1 ? 0.6 : 0.12;
      gg.gain.setValueAtTime(0.0001, tt); gg.gain.exponentialRampToValueAtTime(0.22, tt + 0.01); gg.gain.exponentialRampToValueAtTime(0.0001, tt + dur);
      oo.connect(gg); gg.connect(self.sfx);
      oo.start(tt); oo.stop(tt + dur + 0.05);
    });
  };
  TavernAudio.prototype.defeat = function () {
    if (!this.enabled) return;
    this.resume();
    var ctx = this.ctx, t = ctx.currentTime + 0.05;
    var o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(32, t + 0.4);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.8, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + 0.75);
  };

  // ------------------------------------------------------------------
  // Career record (saved in localStorage)
  // ------------------------------------------------------------------
  function emptyCareer() {
    return { v: 1, ff: { w: 0, l: 0, won: 0, lost: 0, streak: 0, best: 0, longest: 0 }, pvp: {} };
  }
  function loadCareer() {
    var c = lsGet(KEY_CAREER), e = emptyCareer();
    if (!c || typeof c !== "object") return e;
    if (c.ff && typeof c.ff === "object") ["w", "l", "won", "lost", "streak", "best", "longest"].forEach(function (k) { if (typeof c.ff[k] === "number" && isFinite(c.ff[k])) e.ff[k] = c.ff[k]; });
    if (c.pvp && typeof c.pvp === "object") Object.keys(c.pvp).forEach(function (n) {
      var p = c.pvp[n];
      if (p && typeof p.w === "number") e.pvp[n] = { w: p.w, l: typeof p.l === "number" ? p.l : 0 };
    });
    return e;
  }

  // ------------------------------------------------------------------
  // Game state
  // ------------------------------------------------------------------
  var S = {
    mode: "firefly",
    names: ["Dillan", "Lauren"],
    bet: 1000,
    phase: "setup",
    max: 1000,
    turn: 0,
    starter: 0,
    log: [],
    display: null,
    rolling: false,
    loser: null,
    ledger: [0, 0],
    wins: [0, 0],
    games: 0,
    longest: 0
  };
  var career = loadCareer();
  var careerTab = "firefly";
  var confirmReset = false;
  var savedOk = true;

  var music = { on: true, vol: 70 };
  (function () {
    var m = lsGet(KEY_MUSIC);
    if (m && typeof m === "object") {
      if (typeof m.on === "boolean") music.on = m.on;
      if (typeof m.vol === "number" && m.vol >= 0 && m.vol <= 100) music.vol = Math.round(m.vol);
    }
  })();
  function saveMusic() { lsSet(KEY_MUSIC, music); }

  var audio = null, started = false, audioOk = true, rollTimer = null, ffTimer = null;

  function who(i) { return i === 0 ? (S.names[0] || "Player 1") : S.mode === "firefly" ? "Firefly" : (S.names[1] || "Player 2"); }

  function ensureAudio() {
    if (!audio) {
      try {
        audio = new TavernAudio();
        audio.setVolume(music.vol / 100);
        audio.enabled = music.on;
      } catch (e) { audioOk = false; return null; }
    }
    return audio;
  }
  function unlockAudio() {
    if (started) { if (audio) audio.resume(); return; }
    started = true;
    var a = ensureAudio();
    if (!a) { render(); return; }
    a.resume();
    if (music.on) a.start(); else a.master.gain.value = 0;
  }
  function toggleMusic() {
    music.on = !music.on;
    saveMusic();
    started = true;
    var a = ensureAudio();
    if (a) { a.resume(); a.setEnabled(music.on); }
    render();
  }
  function changeVolume(v) {
    music.vol = v;
    saveMusic();
    if (audio) audio.setVolume(v / 100);
  }
  function playSting(win) {
    if (!audio || !music.on) return;
    if (win) audio.victory(); else audio.defeat();
  }

  function startGame() {
    var b = Math.max(2, Math.floor(S.bet) || 2);
    S.bet = b; S.max = b; S.turn = S.starter;
    S.log = [{ kind: "system", text: "Duel started. Pot: " + b.toLocaleString() + " gold." }];
    S.display = null; S.loser = null; S.phase = "playing";
    render();
  }

  function recordCareer(roller, rolls) {
    var winner = 1 - roller;
    if (S.mode === "firefly") {
      var f = career.ff;
      if (roller === 1) { f.w += 1; f.won += S.bet; f.streak += 1; if (f.streak > f.best) f.best = f.streak; }
      else { f.l += 1; f.lost += S.bet; f.streak = 0; }
      if (rolls > f.longest) f.longest = rolls;
      careerTab = "firefly";
    } else {
      var wn = who(winner), ln = who(roller);
      if (!career.pvp[wn]) career.pvp[wn] = { w: 0, l: 0 };
      if (!career.pvp[ln]) career.pvp[ln] = { w: 0, l: 0 };
      career.pvp[wn].w += 1;
      career.pvp[ln].l += 1;
      careerTab = "pvp";
    }
    savedOk = lsSet(KEY_CAREER, career);
  }

  function doRoll() {
    if (S.rolling || S.phase !== "playing") return;
    var ceiling = S.max, roller = S.turn;
    var result = 1 + Math.floor(Math.random() * ceiling);
    var rollsSoFar = S.log.filter(function (l) { return l.kind === "roll"; }).length;
    S.rolling = true;
    var frames = 0;
    render();
    rollTimer = setInterval(function () {
      frames += 1;
      if (frames < 16) { S.display = 1 + Math.floor(Math.random() * ceiling); updateDie(); return; }
      clearInterval(rollTimer); rollTimer = null;
      S.display = result;
      var lines = [{ kind: "roll", who: roller, roll: result, max: ceiling }];
      S.rolling = false;
      if (result === 1) {
        var winner = 1 - roller;
        S.loser = roller;
        S.phase = "over";
        lines.push({ kind: "system", text: who(roller) + " has been slain by a 1. " + who(winner) + " loots " + S.bet.toLocaleString() + " gold." });
        if (S.mode === "firefly") lines.push({ kind: "whisper", text: roller === 1 ? "Noooo! Fine, take my gold. Rematch? 😤" : "Hehe, pay up, gorgeous 😘" });
        S.ledger[roller] -= S.bet;
        S.ledger[winner] += S.bet;
        S.wins[winner] += 1;
        S.games += 1;
        S.longest = Math.max(S.longest, rollsSoFar + 1);
        S.starter = 1 - S.starter;
        recordCareer(roller, rollsSoFar + 1);
        playSting(S.mode === "pvp" || roller === 1);
      } else {
        S.max = result;
        S.turn = 1 - roller;
        if (S.mode === "firefly" && roller === 1 && Math.random() < 0.6) {
          var pool = result <= 20 ? FIREFLY_LOW : FIREFLY_HIGH;
          lines.push({ kind: "whisper", text: pool[Math.floor(Math.random() * pool.length)] });
        }
      }
      S.log = lines.reverse().concat(S.log).slice(0, 60);
      render();
    }, 45);
  }

  function scheduleFirefly() {
    if (ffTimer) { clearTimeout(ffTimer); ffTimer = null; }
    if (S.mode !== "firefly" || S.phase !== "playing" || S.turn !== 1 || S.rolling) return;
    ffTimer = setTimeout(function () { ffTimer = null; doRoll(); }, 950);
  }

  function resetSession() {
    S.ledger = [0, 0]; S.wins = [0, 0]; S.games = 0; S.longest = 0;
    S.phase = "setup"; S.log = []; S.display = null; S.loser = null;
    render();
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  var app = document.getElementById("app");
  function coin(size) { return '<span class="coin" style="width:' + size + 'px;height:' + size + 'px"></span>'; }

  function updateDie() {
    var el = document.getElementById("dieNum");
    if (!el) return;
    el.textContent = S.display === null ? "?" : S.display.toLocaleString();
    el.className = (S.display !== null && S.display >= 10000 ? "big " : "") + (S.phase === "over" ? "dead" : "");
  }

  function careerHtml() {
    var h = '<div class="frame career">';
    h += '<div class="career-head"><div class="heading">Career Record</div><div class="saved">' + (savedOk ? "Saved on this device" : "Can't save on this device") + '</div></div>';
    h += '<div class="ctabs"><button class="chip' + (careerTab === "firefly" ? " on" : "") + '" data-act="ctab" data-v="firefly">vs Firefly</button>' +
      '<button class="chip' + (careerTab === "pvp" ? " on" : "") + '" data-act="ctab" data-v="pvp">Two players</button></div>';
    if (careerTab === "firefly") {
      var f = career.ff, n = f.w + f.l, net = f.won - f.lost;
      var pct = n ? Math.round((f.w / n) * 100) + "%" : "–";
      var cell = function (k, v, cls) { return '<div class="stat"><div class="k">' + k + '</div><div class="v' + (cls ? " " + cls : "") + '">' + v + '</div></div>'; };
      h += '<div class="stats">' +
        cell("Wins", f.w, "gold") + cell("Losses", f.l) + cell("Win %", pct) +
        cell("Gold won", f.won.toLocaleString(), "pos") + cell("Gold lost", f.lost.toLocaleString(), "neg") +
        cell("Net gold", gold(net), net > 0 ? "pos" : net < 0 ? "neg" : "") +
        cell("Streak", f.streak) + cell("Best streak", f.best) + cell("Longest", f.longest ? f.longest + " <span style=\"font-size:11px;color:var(--dim)\">rolls</span>" : "–") +
        '</div>';
    } else {
      var names = Object.keys(career.pvp).sort(function (a, b) { return career.pvp[b].w - career.pvp[a].w || a.localeCompare(b); });
      if (!names.length) h += '<div class="note" style="text-align:center;padding:6px 0">No two-player duels recorded yet.</div>';
      else {
        h += '<div class="pvp-list">';
        var total = 0;
        names.forEach(function (nm) {
          var p = career.pvp[nm]; total += p.w;
          h += '<div class="pvp-row"><span class="nm">' + esc(nm) + '</span><span class="wv">' + p.w + ' win' + (p.w === 1 ? "" : "s") + ' <span style="color:var(--faint);font-weight:400">· ' + p.l + ' loss' + (p.l === 1 ? "" : "es") + '</span></span></div>';
        });
        h += '</div><div class="pvp-total">' + total + ' duel' + (total === 1 ? "" : "s") + ' played</div>';
      }
    }
    if (confirmReset) {
      h += '<div class="confirm"><div class="q">Reset your whole career record? This can\'t be undone.</div><div class="row">' +
        '<button class="btn" data-act="resetYes">Yes, reset</button><button class="chip" data-act="resetNo">Cancel</button></div></div>';
    } else {
      h += '<button class="chip wide" data-act="resetAsk">Reset record</button>';
    }
    h += '</div>';
    return h;
  }

  function render() {
    var ae = document.activeElement;
    var focusId = ae && ae.id ? ae.id : null;
    var selStart = null;
    try { if (focusId && ae.selectionStart != null) selStart = ae.selectionStart; } catch (e) {}

    var h = '<div class="wrap">';
    h += '<div class="hero"><div class="title">Death Roll</div><div class="subtitle">Roll 1 up to the last roll. Whoever rolls a 1 forfeits the pot.</div>';
    if (audioOk) {
      h += '<div class="musicbar"><button class="chip' + (music.on ? " on" : "") + '" data-act="music" aria-pressed="' + music.on + '">♪ Tavern Music: ' + (music.on ? "On" : "Off") + '</button>';
      if (music.on) h += '<label class="vol">Vol<input id="vol" type="range" min="0" max="100" value="' + music.vol + '" aria-label="Music volume"></label>';
      h += '</div>';
    }
    h += '</div>';

    if (S.phase === "setup") {
      h += '<div class="frame setup">';
      h += '<div><div class="heading">Choose your opponent</div><div class="row">' +
        '<button class="chip' + (S.mode === "firefly" ? " on" : "") + '" data-act="mode" data-v="firefly">Duel Firefly</button>' +
        '<button class="chip' + (S.mode === "pvp" ? " on" : "") + '" data-act="mode" data-v="pvp">Two players</button></div></div>';
      h += '<div class="names"><div><div class="label">Champion</div><input class="input" id="name0" value="' + esc(S.names[0]) + '"></div>';
      if (S.mode === "pvp") h += '<div><div class="label">Challenger</div><input class="input" id="name1" value="' + esc(S.names[1]) + '"></div>';
      h += '</div>';
      h += '<div><div class="heading">Wager ' + coin(12) + '</div>' +
        '<input class="input" id="bet" type="number" inputmode="numeric" min="2" value="' + S.bet + '">' +
        '<div class="presets">' + PRESETS.map(function (p) { return '<button class="chip' + (S.bet === p ? " on" : "") + '" data-act="preset" data-v="' + p + '">' + p.toLocaleString() + 'g</button>'; }).join("") + '</div></div>';
      h += '<div class="note">' + esc(who(S.starter)) + ' rolls first.</div>';
      h += '<button class="btn start" data-act="start"' + (S.bet < 2 ? " disabled" : "") + '>Duel for ' + Math.max(2, S.bet).toLocaleString() + ' gold</button>';
      h += '</div>';
    } else {
      var hp = S.phase === "playing" ? Math.log(S.max) / Math.log(Math.max(S.bet, 2)) : 0;
      var hpColor = hp > 0.5 ? "var(--green)" : hp > 0.25 ? "var(--amber)" : "var(--red)";
      var fireflyTurn = S.mode === "firefly" && S.turn === 1;
      var won = S.phase === "over" && S.loser !== null && (S.mode === "pvp" || S.loser === 1);
      h += '<div class="frame arena">';
      h += '<div class="arena-top"><span>Pot ' + S.bet.toLocaleString() + coin(11) + '</span><span>' + (S.phase === "playing" ? "/roll 1-" + S.max.toLocaleString() : "Duel over") + '</span></div>';
      if (S.phase === "over") h += '<div class="banner ' + (won ? "win" : "lose") + '">' + (S.mode === "pvp" ? "Victory" : won ? "Victory" : "Defeat") + '</div>';
      h += '<div class="die' + (S.rolling ? " rolling" : "") + '"><span id="dieNum"></span></div>';
      if (S.phase === "playing") {
        h += '<div class="hpwrap"><div class="hp"><div style="width:' + Math.max(2, hp * 100) + '%;background:linear-gradient(180deg, ' + hpColor + ' 0%, #000 160%)"></div></div>' +
          '<div class="odds">Chance of a 1 this roll: ' + (S.max <= 1 ? "100%" : "1 in " + S.max.toLocaleString()) + '</div></div>';
        h += '<div class="turn">' + esc(S.rolling ? who(S.turn) + " is rolling…" : fireflyTurn ? "Firefly reaches for the dice…" : who(S.turn) + ", your roll") + '</div>';
      }
      if (S.phase === "over" && S.loser !== null) h += '<div class="loot">' + esc(who(1 - S.loser)) + ' loots ' + S.bet.toLocaleString() + coin(12) + '</div>';
      if (S.phase === "playing" && !fireflyTurn) h += '<button class="btn rollbtn" data-act="roll"' + (S.rolling ? " disabled" : "") + '>/roll ' + S.max.toLocaleString() + '</button>';
      if (S.phase === "over") h += '<div class="after"><button class="btn" data-act="start">Rematch</button><button class="chip" data-act="setup">Change wager</button></div>';
      h += '</div>';
    }

    if (S.log.length > 0) {
      h += '<div class="chat"><div class="tabs"><span class="on">General</span><span class="off">Combat Log</span></div><div class="lines">';
      S.log.forEach(function (l, i) {
        if (l.kind === "whisper") h += '<div class="w">[Firefly] whispers: ' + esc(l.text) + '</div>';
        else if (l.kind === "system") h += '<div class="' + (l.text && l.text.indexOf("slain") >= 0 ? "d" : "s") + '">' + esc(l.text) + '</div>';
        else h += '<div class="' + (l.roll === 1 ? "d" : "s") + (i < 2 ? "" : " old") + '">' + esc(who(l.who || 0)) + ' rolls ' + (l.roll || 0).toLocaleString() + ' (1-' + (l.max || 0).toLocaleString() + ')</div>';
      });
      h += '</div></div>';
    }

    if (S.games > 0) {
      h += '<div class="frame"><div class="heading">Session loot · ' + S.games + ' duel' + (S.games === 1 ? "" : "s") + ' · longest ' + S.longest + ' rolls</div><div class="cards">';
      [0, 1].forEach(function (i) {
        var g = S.ledger[i];
        h += '<div class="card"><div class="n">' + esc(who(i)) + '</div><div class="g ' + (g > 0 ? "pos" : g < 0 ? "neg" : "zero") + '">' + gold(g) + coin(14) + '</div>' +
          '<div class="w">' + S.wins[i] + ' win' + (S.wins[i] === 1 ? "" : "s") + '</div></div>';
      });
      h += '</div><button class="chip wide" data-act="resetSession">Reset session</button></div>';
    }

    h += careerHtml();
    h += '<footer>WoW Death Roll v' + VERSION + ' · works offline</footer>';
    h += '</div>';
    app.innerHTML = h;
    updateDie();

    if (focusId) {
      var el = document.getElementById(focusId);
      if (el && el !== document.activeElement) {
        try { el.focus({ preventScroll: true }); if (selStart != null && el.setSelectionRange) el.setSelectionRange(selStart, selStart); } catch (e) {}
      }
    }
    scheduleFirefly();
  }

  // ------------------------------------------------------------------
  // Events (delegated)
  // ------------------------------------------------------------------
  document.addEventListener("click", function (e) {
    unlockAudio();
    var t = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!t) return;
    var act = t.getAttribute("data-act"), v = t.getAttribute("data-v");
    if (act === "music") toggleMusic();
    else if (act === "mode") { S.mode = v; render(); }
    else if (act === "preset") { S.bet = parseInt(v, 10); render(); }
    else if (act === "start") { if (S.bet >= 2 || S.phase === "over") startGame(); }
    else if (act === "roll") doRoll();
    else if (act === "setup") { S.phase = "setup"; render(); }
    else if (act === "resetSession") resetSession();
    else if (act === "ctab") { careerTab = v; render(); }
    else if (act === "resetAsk") { confirmReset = true; render(); }
    else if (act === "resetNo") { confirmReset = false; render(); }
    else if (act === "resetYes") { career = emptyCareer(); lsDel(KEY_CAREER); savedOk = true; confirmReset = false; render(); }
  });
  document.addEventListener("input", function (e) {
    var el = e.target;
    if (el.id === "vol") { changeVolume(parseInt(el.value, 10) || 0); }
    else if (el.id === "name0") { S.names[0] = el.value; updateStarterNote(); }
    else if (el.id === "name1") { S.names[1] = el.value; updateStarterNote(); }
    else if (el.id === "bet") {
      S.bet = parseInt(el.value, 10) || 0;
      var btns = app.querySelectorAll('[data-act="preset"]');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle("on", parseInt(btns[i].getAttribute("data-v"), 10) === S.bet);
      var st = app.querySelector('[data-act="start"]');
      if (st) { st.disabled = S.bet < 2; st.textContent = "Duel for " + Math.max(2, S.bet).toLocaleString() + " gold"; }
    }
  });
  function updateStarterNote() { var n = app.querySelector(".setup .note"); if (n) n.textContent = who(S.starter) + " rolls first."; }
  document.addEventListener("keydown", function (e) { unlockAudio(); });

  render();

  // Offline support
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
