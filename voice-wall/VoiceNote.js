/* ══ Voice note ═══════════════════════════════════════════
   Hold to record. The pill opens into a bar and the level
   rises in it as bars, newest on the right. Let go and the
   recording becomes a clip: press play and the bars light up
   as the playhead passes them, drag across them to scrub.
   Slide left while holding and it is thrown away — the bars
   collapse and the pill closes back to where it started.

   ── A CONCEPT, NOT A RECORDER ───────────────────────
   Nothing listens. The level is a stand-in shaped like speech —
   syllables inside phrases, with pauses — so the block is about
   the gesture and the shapes, and asks nobody for a microphone.

   ── THE PLAYHEAD IS A NUMBER, NOT A RENDER ──────────────
   Progress is one CSS variable on the wave, and each bar
   decides its own brightness from it and its index in calc().
   Playing costs no renders at all.

   ── PORT NOTE (this copy differs from the source) ─────
   This is the same block, moved off React and onto plain DOM:
   one IIFE, no dependencies, no build step. Two things changed
   on purpose, and only two:
     1. It now really records, through MediaRecorder — the point
        of the wall on this site is that someone else can hear it.
     2. The bars still come from standIn(): the shape is the
        design, and it should look the same on every phone, so
        it is deliberately not driven by the microphone level.
        (A real level would make one visitor's note a flat line
        and another's a wall of blocks, purely from gain.)
   Everything else — the numbers, the spring, the quad wound
   twice for play into pause — is carried over as it was. */

(function () {
  "use strict";

  /* 56 tall and 17px type, the Slide to confirm pill's size, so the
     pills on the wall read as one family */
  const H = 56;
  const IDLE_W = 216;
  const OPEN_W = 300;
  /* one bar per sample while recording */
  const SAMPLE = 70;
  /* pointer travel, in px, that throws the recording away */
  const CANCEL = 90;
  /* shorter than this is a tap, not a recording */
  const MIN_MS = 500;
  const MAX_MS = 30000;

  /* ── 选哪一只麦克风 ─────────────────────────────────────────
     默认输入不一定是麦克风。Windows 上很常见把「立体声混音」
     （Stereo Mix）留作默认录音设备，那个设备录的是电脑自己正在
     播放的声音 —— 于是录下来的是「别的音频」，而你说的话根本
     不在里面。手机只有一只麦克风，所以那边从来不会出这种事。

     这里不改系统默认值（改不了，也不该改），只是在开完权限、
     拿到设备名之后看一眼：名字像回环设备，就换成名单里第一只
     像麦克风的。手动选过的记在 localStorage，优先于这套猜测。 */
  const KEY_MIC = "vn.mic";
  const LOOPBACK = /立体声混音|stereo\s*mix|what\s*u\s*hear|loopback|monitor|混音|virtual|cable|aggregate|speaker|扬声器/i;
  const MICLIKE = /麦克风|microphone|mic\b|headset|耳机|array|内置/i;

  function savedMic() {
    try { return localStorage.getItem(KEY_MIC) || ""; } catch (_) { return ""; }
  }

  async function micList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all
        .filter((d) => d.kind === "audioinput")
        .map((d) => ({ id: d.deviceId, label: d.label || "" }));
    } catch (_) {
      return [];
    }
  }

  /* 先按默认开门 —— 没有授权时设备名是空的，没法判断是谁 ——
     拿到轨道之后再决定要不要换。换失败就退回默认：不能因为
     挑设备，让录音整个用不了。 */
  async function openMic(want) {
    const md = navigator.mediaDevices;
    /* the three processing flags are what a voice note wants:
       steady level, no room rumble, no fan noise */
    const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    let stream = await md.getUserMedia({ audio: base });
    const list = await micList();
    const track = stream.getAudioTracks()[0];
    const id = (track && track.getSettings && track.getSettings().deviceId) || "";
    const got = (track && track.label) || (list.find((d) => d.id === id) || {}).label || "";

    let target = want || savedMic();
    /* 记下的那只可能来自另一台机器（同一域名下 localStorage 是
       共用的）：手机上没有它，就别拿一个不存在的 id 去试 */
    if (target && list.length && !list.some((d) => d.id === target)) target = "";
    if (!target && LOOPBACK.test(got)) {
      const alt = list.find((d) => !LOOPBACK.test(d.label) && MICLIKE.test(d.label))
        || list.find((d) => !LOOPBACK.test(d.label));
      if (alt) target = alt.id;
    }
    if (target && target !== id) {
      try { if (track) track.stop(); } catch (_) {}
      try {
        stream = await md.getUserMedia({
          audio: Object.assign({}, base, { deviceId: { exact: target } }),
        });
      } catch (_) {
        stream = await md.getUserMedia({ audio: base });
      }
    }
    return stream;
  }

  function micInfo(stream) {
    const track = stream && stream.getAudioTracks()[0];
    const label = (track && track.label) || "";
    const id = (track && track.getSettings && track.getSettings().deviceId) || "";
    return { id, label, loopback: LOOPBACK.test(label) };
  }

  function useMic(id) {
    try {
      if (id) localStorage.setItem(KEY_MIC, id);
      else localStorage.removeItem(KEY_MIC);
    } catch (_) {}
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* speech, roughly: syllables inside phrases, and gaps between */
  function standIn(t) {
    const syll = Math.abs(Math.sin(t * 6.1) * Math.sin(t * 1.9 + 0.7));
    const phrase = Math.sin(t * 0.9 + 0.4) > -0.55 ? 1 : 0.1;
    return Math.min(1, 0.06 + syll * phrase * (0.5 + Math.random() * 0.5));
  }

  /* n bars from however many samples, each the loudest it covers */
  function resample(src, n) {
    if (!src.length) return Array(n).fill(0);
    return Array.from({ length: n }, (_, i) => {
      const a = Math.floor((i * src.length) / n);
      const b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / n));
      let m = 0;
      for (let k = a; k < b && k < src.length; k++) m = Math.max(m, src[k]);
      return m;
    });
  }

  const fmt = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  /* ── play into pause, drawn ─────────────────────────────────
     The same two quadrilaterals, wound the same way: the pause's
     bars, and the play triangle split down its own axis. */
  const PLAY = [[7, 4, 13, 7.6, 13, 16.4, 7, 20], [13, 7.6, 19, 12, 19, 12, 13, 16.4]];
  const PAUSE = [[7, 5, 10.5, 5, 10.5, 19, 7, 19], [13.5, 5, 17, 5, 17, 19, 13.5, 19]];

  const NS = "http://www.w3.org/2000/svg";
  const svg = (w, h, view) => {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("width", w);
    s.setAttribute("height", h);
    s.setAttribute("viewBox", view || `0 0 ${w} ${h}`);
    s.setAttribute("aria-hidden", "true");
    return s;
  };
  const path = (d, attrs) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    for (const k in attrs) p.setAttribute(k, attrs[k]);
    return p;
  };

  /* the mark's own 220ms spring, eased out; the geometry is lerped
     between the two windings rather than swapped */
  function PlayMark() {
    const root = svg(20, 20, "0 0 24 24");
    const body = path("", {
      fill: "currentColor",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linejoin": "round",
    });
    root.appendChild(body);

    let t = 0;
    let raf = 0;

    const draw = () => {
      body.setAttribute(
        "d",
        PLAY.map((q, k) => {
          const p = q.map((v, i) => (v + (PAUSE[k][i] - v) * t).toFixed(2));
          return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}L${p[4]} ${p[5]}L${p[6]} ${p[7]}Z`;
        }).join("")
      );
    };

    const set = (on) => {
      cancelAnimationFrame(raf);
      const from = t;
      const to = on ? 1 : 0;
      const t0 = performance.now();
      const step = (ts) => {
        const u = Math.min(1, (ts - t0) / 220);
        t = from + (to - from) * (1 - Math.pow(1 - u, 4));
        draw();
        if (u < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    draw();
    return { root, set };
  }

  /* the capsule filled, the stand drawn: solid like the play
     mark it becomes a clip beside, rather than lucide's outline */
  function MicMark() {
    const root = svg(21, 21, "0 0 24 24");
    root.setAttribute("fill", "none");
    root.setAttribute("stroke", "currentColor");
    root.setAttribute("stroke-width", "2.2");
    root.setAttribute("stroke-linecap", "round");
    const cap = document.createElementNS(NS, "rect");
    cap.setAttribute("x", "8.5");
    cap.setAttribute("y", "2");
    cap.setAttribute("width", "7");
    cap.setAttribute("height", "12.5");
    cap.setAttribute("rx", "3.5");
    cap.setAttribute("fill", "currentColor");
    cap.setAttribute("stroke", "none");
    root.appendChild(cap);
    root.appendChild(path("M5 11.5a7 7 0 0 0 14 0", {}));
    root.appendChild(path("M12 18.5V22", {}));
    return root;
  }

  /* lucide's X, drawn inline: two strokes, round caps, 2 wide.
     Kept instead of a dependency for one glyph. */
  function XMark(size) {
    const root = svg(size, size, "0 0 24 24");
    root.setAttribute("fill", "none");
    root.setAttribute("stroke", "currentColor");
    root.setAttribute("stroke-width", "2");
    root.setAttribute("stroke-linecap", "round");
    root.appendChild(path("M18 6 6 18", {}));
    root.appendChild(path("m6 6 12 12", {}));
    return root;
  }

  /* what the phone will actually encode; Safari has no webm/opus */
  function pickMime() {
    const want = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    for (const m of want) if (MediaRecorder.isTypeSupported(m)) return m;
    return "";
  }

  function mount(root, opts) {
    const o = opts || {};
    const bars = Math.round(clamp(o.bars == null ? 28 : o.bars, 12, 48));
    const g = 0.4 + (clamp(o.gain == null ? 60 : o.gain, 0, 100) / 100) * 1.2;
    const r = clamp(o.corner == null ? H / 2 : o.corner, 0, H / 2);
    /* the play disc sits 6 inside: concentric once there is a
       curve to follow, square with the pill when there is not */
    const inner = Math.max(0, r - 6 * Math.min(1, r / 12));
    const ov = (1 + (clamp(o.bounce == null ? 40 : o.bounce, 0, 100) / 100) * 0.7).toFixed(3);

    const HINT = o.hintLabel || "‹ 左滑取消";
    const HINT_ARMED = o.hintArmedLabel || "松手就不留了";

    const frame = document.createElement("div");
    frame.className = "vn-frame";
    const pill = document.createElement("div");
    pill.className = "vn";
    pill.dataset.phase = "idle";
    pill.style.setProperty("--r", `${r}px`);
    pill.style.setProperty("--inner", `${inner}px`);
    pill.style.setProperty("--ov", ov);
    const hint = document.createElement("span");
    hint.className = "vn-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.textContent = HINT;
    frame.append(pill, hint);
    root.appendChild(frame);

    let ph = "idle";
    let phase = "idle";
    let levels = [];
    let ms = 0;
    let clip = null;
    let playing = false;
    let pull = 0;
    let raf = 0;
    let timer = 0;
    let later = 0;
    let t0 = 0;
    let x0 = 0;
    let prog = 0;
    let scrub = false;
    let prev = 0;

    let stream = null;
    let recorder = null;
    let chunks = [];
    let recReady = false;
    let micFailed = false;

    /* live nodes, re-created whenever the phase swaps its row */
    let waveEl = null;
    let timeEl = null;
    let playEl = null;
    let cancelEl = null;
    let barEls = [];

    /* an attribute selector matches on presence, so "off" has to
       mean absent, not empty — `dataset.x = ""` would still light
       up the hint and the cancel mark */
    const setFlag = (el, name, on) => {
      if (!el) return;
      if (on) el.setAttribute(name, "1");
      else el.removeAttribute(name);
    };

    const go = (p) => {
      ph = p;
      phase = p;
      paint();
    };

    const setW = () => {
      const open = phase !== "idle";
      pill.style.setProperty("--w", `${open ? OPEN_W : IDLE_W}px`);
      pill.style.setProperty("--pull", pull.toFixed(3));
    };

    /* ── the bars ─────────────────────────────────────────── */
    const makeBar = (v, i) => {
      const b = document.createElement("i");
      b.className = "vn-bar";
      b.style.setProperty("--l", clamp(v * g, 0, 1).toFixed(3));
      b.style.setProperty("--i", i);
      return b;
    };

    const fillWave = (values) => {
      barEls.forEach((b, i) => b.style.setProperty("--l", clamp(values[i] * g, 0, 1).toFixed(3)));
    };

    const paintProg = () => {
      if (waveEl) waveEl.style.setProperty("--prog", prog.toFixed(4));
      if (timeEl && clip) timeEl.textContent = fmt(prog > 0 && prog < 1 ? prog * clip.ms : clip.ms);
    };

    /* ── rows ─────────────────────────────────────────────── */
    const row = (cls) => {
      const el = document.createElement("span");
      el.className = `vn-in ${cls}`;
      return el;
    };

    const renderIdle = () => {
      const el = row("vn-idle");
      el.appendChild(MicMark());
      const label = document.createElement("span");
      label.textContent = o.idleLabel || "按住说话";
      el.appendChild(label);
      pill.replaceChildren(el);
      waveEl = timeEl = playEl = cancelEl = null;
      barEls = [];
    };

    const renderRec = () => {
      const el = row("vn-rec");
      elapsed = document.createElement("span");
      elapsed.className = "vn-dot";
      timeEl = document.createElement("span");
      timeEl.className = "vn-time";
      timeEl.textContent = fmt(ms);
      waveEl = document.createElement("span");
      waveEl.className = "vn-wave";
      waveEl.style.setProperty("--n", bars);
      barEls = Array.from({ length: bars }, (_, i) => makeBar(0, i));
      waveEl.append(...barEls);
      el.append(elapsed, timeEl, waveEl);

      /* slid all the way: the cancel mark takes the dot's place.
         It sits on the pill rather than in the sliding row, which
         by now has gone half out of the left edge */
      cancelEl = document.createElement("span");
      cancelEl.className = "vn-cancel";
      cancelEl.setAttribute("aria-hidden", "true");
      cancelEl.appendChild(XMark(16));

      pill.replaceChildren(el, cancelEl);
      playEl = null;
    };

    let elapsed = null;

    const renderClip = () => {
      const el = row("vn-clip");
      const mark = PlayMark();
      playEl = document.createElement("button");
      playEl.type = "button";
      playEl.className = "vn-play";
      playEl.setAttribute("aria-label", "Play");
      playEl.appendChild(mark.root);
      playEl.addEventListener("click", (e) => {
        e.stopPropagation();
        toggle();
      });
      playEl.vn = mark;

      waveEl = document.createElement("span");
      waveEl.className = "vn-wave vn-scrub";
      waveEl.style.setProperty("--n", bars);
      waveEl.style.setProperty("--prog", prog);
      barEls = resample(clip.levels, bars).map((v, i) => makeBar(v, i));
      waveEl.append(...barEls);
      waveEl.addEventListener("pointerdown", (e) => {
        try { waveEl.setPointerCapture(e.pointerId); } catch (_) {}
        scrub = true;
        seek(e.clientX);
      });
      waveEl.addEventListener("pointermove", (e) => { if (scrub) seek(e.clientX); });
      waveEl.addEventListener("pointerup", (e) => {
        try { waveEl.releasePointerCapture(e.pointerId); } catch (_) {}
        scrub = false;
      });
      waveEl.addEventListener("pointercancel", () => { scrub = false; });

      timeEl = document.createElement("span");
      timeEl.className = "vn-time";
      timeEl.textContent = fmt(clip.ms);

      const x = document.createElement("button");
      x.type = "button";
      x.className = "vn-x";
      x.setAttribute("aria-label", "Discard");
      x.appendChild(XMark(18));
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        discard();
      });

      el.append(playEl, waveEl, timeEl, x);
      pill.replaceChildren(el);
      cancelEl = null;
    };

    function paint() {
      pill.dataset.phase = phase;
      /* the pill is a button only while it is the thing you hold;
         once it holds buttons of its own, it is a container */
      if (phase === "idle" || phase === "rec") {
        pill.setAttribute("role", "button");
        pill.setAttribute("tabindex", "0");
      } else {
        pill.removeAttribute("role");
        pill.setAttribute("tabindex", "-1");
      }
      pill.setAttribute(
        "aria-label",
        phase === "rec"
          ? "正在录音。松手保存，左滑丢弃。"
          : phase === "idle"
          ? "按住录一段声音"
          : "这段声音"
      );
      setFlag(hint, "data-on", phase === "rec");
      setFlag(hint, "data-armed", phase === "rec" && pull >= 1);
      hint.style.setProperty("--pull", pull.toFixed(3));
      setW();

      if (phase === "idle") renderIdle();
      else if (phase === "rec") renderRec();
      else if (phase === "cancel") {
        if (clip) renderClip();
        else renderRec();
      } else if (phase === "clip") renderClip();
    }

    /* ── microphone ───────────────────────────────────────── */
    const stopStream = () => {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      recReady = false;
    };

    const micError = (err) => {
      micFailed = true;
      const name = (err && err.name) || "";
      const why =
        name === "NotAllowedError" || name === "SecurityError"
          ? "麦克风没有授权，没法录音"
          : name === "NotFoundError" || name === "DevicesNotFoundError"
          ? "这台设备上没有可用的麦克风"
          : !navigator.mediaDevices
          ? "这个浏览器不支持录音（需要 https）"
          : "麦克风启动失败";
      if (o.onError) o.onError(why);
      close("whisk");
    };

    async function startRecorder() {
      micFailed = false;
      recReady = false;
      chunks = [];
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        micError({ name: "Unsupported" });
        return;
      }
      try {
        stream = await openMic(o.mic);
        if (ph !== "rec") { stopStream(); return; }
        /* 页面可以把「这次用的是哪只」显示出来：名字只有授权
           之后才拿得到，所以这是最早能算准的一刻 */
        if (o.onMic) o.onMic(micInfo(stream));
        const mime = pickMime();
        /* 32 kbps mono is plenty for a voice note and keeps a full
           30 seconds near 120 KB — the row has to carry it */
        const opts = { audioBitsPerSecond: 32000 };
        if (mime) opts.mimeType = mime;
        recorder = new MediaRecorder(stream, opts);
        recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.start();
        recReady = true;
      } catch (err) {
        micError(err);
      }
    }

    /* ── phases ───────────────────────────────────────────── */
    const close = (how) => {
      go("cancel");
      clearTimeout(later);
      later = window.setTimeout(() => {
        stopPlay();
        clip = null;
        pull = 0;
        prog = 0;
        go("idle");
      }, 360);
    };

    const begin = () => {
      if (ph !== "idle") return;
      levels = [];
      ms = 0;
      pull = 0;
      prog = 0;
      t0 = performance.now();
      go("rec");
      clearInterval(timer);
      timer = window.setInterval(() => {
        const took = performance.now() - t0;
        levels.push(standIn(took / 1000));
        if (levels.length > bars) levels.shift();
        ms = took;
        fillWave(levels.length < bars ? [...Array(bars - levels.length).fill(0), ...levels] : levels);
        if (timeEl) timeEl.textContent = fmt(ms);
        if (took >= MAX_MS) end(false);
      }, SAMPLE);
      startRecorder();
    };

    const finishClip = (blob) => {
      const url = blob ? URL.createObjectURL(blob) : "";
      const audio = blob ? new Audio(url) : null;
      clip = {
        blob,
        url,
        audio,
        ms: Math.round(ms),
        levels: levels.slice(),
      };
      prog = 0;
      pull = 0;
      go("clip");
      if (o.onRecord) {
        o.onRecord({
          blob,
          ms: Math.round(ms),
          levels: clip.levels,
          mime: blob ? blob.type : "",
        });
      }
    };

    const end = (cancel) => {
      if (ph !== "rec") return;
      clearInterval(timer);
      const took = performance.now() - t0;
      ms = took;
      const keep = !cancel && took >= MIN_MS && recReady && !micFailed;
      const rec = recorder;
      recorder = null;
      if (rec && rec.state !== "inactive") {
        rec.onstop = () => {
          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          chunks = [];
          stopStream();
          if (keep && blob.size > 0) finishClip(blob);
          else close(cancel ? "whisk" : "tock");
        };
        rec.stop();
        return;
      }
      stopStream();
      if (keep) finishClip(null);
      else close(cancel ? "whisk" : "tock");
    };

    /* ── playback ─────────────────────────────────────────── */
    const stopPlay = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      playing = false;
      if (clip && clip.audio) clip.audio.pause();
      if (playEl && playEl.vn) playEl.vn.set(0);
      if (playEl) playEl.setAttribute("aria-label", "Play");
    };

    function toggle() {
      if (!clip) return;
      if (playing) { stopPlay(); return; }
      if (prog >= 1) prog = 0;
      playing = true;
      if (playEl && playEl.vn) playEl.vn.set(1);
      if (playEl) playEl.setAttribute("aria-label", "Pause");
      const a = clip.audio;
      if (a) {
        const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : clip.ms / 1000;
        a.currentTime = Math.min(prog * dur, Math.max(0, dur - 0.02));
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
      }
      prev = performance.now();
      const step = (ts) => {
        if (!scrub) {
          if (a && isFinite(a.duration) && a.duration > 0) prog = Math.min(1, a.currentTime / a.duration);
          else prog = Math.min(1, prog + (ts - prev) / clip.ms);
        }
        prev = ts;
        paintProg();
        if (prog >= 1) { stopPlay(); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }

    const seek = (clientX) => {
      if (!waveEl || !clip) return;
      const b = waveEl.getBoundingClientRect();
      prog = clamp((clientX - b.left) / b.width, 0, 1);
      if (clip.audio) {
        const dur = isFinite(clip.audio.duration) && clip.audio.duration > 0 ? clip.audio.duration : clip.ms / 1000;
        clip.audio.currentTime = Math.min(prog * dur, Math.max(0, dur - 0.02));
      }
      paintProg();
    };

    const discard = () => {
      stopPlay();
      if (clip && clip.url) URL.revokeObjectURL(clip.url);
      close("whisk");
    };

    /* ── the gesture ──────────────────────────────────────── */
    pill.addEventListener("pointerdown", (e) => {
      if (ph !== "idle") return;
      try { pill.setPointerCapture(e.pointerId); } catch (_) { /* a scripted pointer */ }
      x0 = e.clientX;
      begin();
    });

    pill.addEventListener("pointermove", (e) => {
      if (ph !== "rec") return;
      const p = clamp((x0 - e.clientX) / CANCEL, 0, 1);
      /* all the way arms it — a tick as it catches — and
         sliding back disarms; letting go is what decides */
      pull = p;
      setW();
      const rec = pill.querySelector(".vn-rec");
      if (rec) rec.style.translate = `${-p * CANCEL * 0.5}px 0`;
      setFlag(cancelEl, "data-on", p >= 1);
      hint.style.setProperty("--pull", p.toFixed(3));
      setFlag(hint, "data-armed", p >= 1);
      hint.textContent = p >= 1 ? HINT_ARMED : HINT;
    });

    pill.addEventListener("pointerup", (e) => {
      try { pill.releasePointerCapture(e.pointerId); } catch (_) {}
      end(pull >= 1);
    });

    pill.addEventListener("pointercancel", () => end(false));
    pill.addEventListener("contextmenu", (e) => e.preventDefault());

    pill.addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat && ph === "idle") {
        e.preventDefault();
        begin();
      } else if (e.key === "Escape" && ph === "rec") {
        end(true);
      }
    });

    /* only while recording: the play and discard buttons
       inside act on keyup, and this would swallow it */
    pill.addEventListener("keyup", (e) => {
      if ((e.key === " " || e.key === "Enter") && ph === "rec") {
        e.preventDefault();
        end(false);
      }
    });

    pill.addEventListener("blur", () => { if (ph === "rec") end(false); });

    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (mq.matches) frame.classList.add("vn-still");
    }

    paint();

    return {
      /* close the clip and go back to "hold to record" — the wall
         calls this once the note is up, since a published note no
         longer belongs in the recorder */
      reset() {
        clearTimeout(later);
        stopPlay();
        if (clip && clip.url) URL.revokeObjectURL(clip.url);
        clip = null;
        pull = 0;
        prog = 0;
        go("idle");
      },
      destroy() {
        clearInterval(timer);
        clearTimeout(later);
        cancelAnimationFrame(raf);
        stopStream();
        if (clip && clip.url) URL.revokeObjectURL(clip.url);
        frame.remove();
      },
    };
  }

  window.VoiceNote = {
    mount,
    resample,
    fmt,
    XMark,
    PlayMark,
    /* 让页面能列出输入设备、指定一只、以及知道刚才用的是谁。
       不列这台机器上有什么，就无从解释「为什么录到的不是我在
       说话」。 */
    mics: micList,
    useMic,
    micInfo,
  };
})();
