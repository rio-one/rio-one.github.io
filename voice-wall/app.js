/* ══ 声音留言墙 — the page around the pill ══════════════════
   The pill (VoiceNote.js) only knows how to record. This file
   owns everything that has to outlive the recording: reading
   the wall, sending a note up, fetching one back, deleting
   your own.

   ── 音频存在哪儿 ────────────────────────────────────────
   这一版没有走 Storage：Storage 只对已登录用户开放，而这里
   刻意不做登录。音频以 data URL 形式落在 voice_notes 的
   audio 列里，整张表是 public read —— 所以 A 录的，B 打开
   页面就读到了同一行。列表查询只取元数据，点播放时才去取
   audio 列，首屏不会为了几十条录音背上几兆流量。

   ── 删除凭什么只让自己删 ──────────────────────────────
   每台浏览器生成一个随机串存在 localStorage，录的时候随行
   写进 delete_token。这一列在数据库里没有给 anon 的读权限，
   所以别人即使能听，也拿不到你的串。删除走 delete_voice_note
   函数，串对得上才删。代价是诚实的：换浏览器或清缓存，就删
   不动自己以前那条了。 */

(function () {
  "use strict";

  /* publicConfig 的三个值，激活云服务时由平台返回。
     endpoint 必须在这里传，不能靠同源兜底，也不能写死成
     别的域 —— 服务端按精确 Origin 校验。 */
  var CONFIG = {
    endpoint: "https://voice-wall-48226.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_Hhp0NQH6fU94liy210EirQ_j0w0Wt1O7en2LaODwFcgURXzqQgMFoVq"
  };

  var TABLE = "voice_notes";
  /* how many bars a wall pill is drawn with — the same count
     the clip row uses, so both read as one family */
  var BARS = 36;
  /* the row has to carry the whole thing; keep it under the
     column policy's 400 000 characters */
  var MAX_BYTES = 380000;
  var KEY_TOKEN = "vw.token";
  var KEY_MINE = "vw.mine";

  var recEl = document.getElementById("rec");
  var listEl = document.getElementById("list");
  var emptyEl = document.getElementById("empty");
  var statusEl = document.getElementById("status");

  var cloud = null;
  var playingAudio = null;
  var recorder = null;

  /* ── 状态条 ───────────────────────────────────────────── */
  function say(text, kind) {
    statusEl.textContent = text || "";
    if (kind === "error") statusEl.dataset.kind = "error";
    else delete statusEl.dataset.kind;
  }

  /* ── 本机凭证 ─────────────────────────────────────────── */
  function token() {
    var t = null;
    try { t = localStorage.getItem(KEY_TOKEN); } catch (_) {}
    if (!t) {
      t = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : "vn-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem(KEY_TOKEN, t); } catch (_) {}
    }
    return t;
  }

  function mine() {
    try { return new Set(JSON.parse(localStorage.getItem(KEY_MINE) || "[]")); }
    catch (_) { return new Set(); }
  }

  function remember(id) {
    var m = mine();
    m.add(id);
    try { localStorage.setItem(KEY_MINE, JSON.stringify(Array.from(m))); } catch (_) {}
  }

  function forget(id) {
    var m = mine();
    m.delete(id);
    try { localStorage.setItem(KEY_MINE, JSON.stringify(Array.from(m))); } catch (_) {}
  }

  /* ── 失败时说人话 ─────────────────────────────────────── */
  function why(error) {
    if (!error) return "出了点问题";
    var msg = error.message || String(error);
    if (/busy|热闹/.test(msg)) return "墙上有点热闹，歇一分钟再发";
    if (error.code === "42P01") return "留言墙还没搭好（表不存在）";
    if (error.code === "42501") return "没有权限写入";
    if (/Failed to fetch|NetworkError|load failed/i.test(msg)) return "连不上服务器，检查一下网络";
    return msg;
  }

  function dataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(r.error || new Error("读不出这段录音")); };
      r.readAsDataURL(blob);
    });
  }

  /* ── 上传一条 ─────────────────────────────────────────── */
  async function publish(clip) {
    if (!clip || !clip.blob) return;
    say("正在送上墙…");
    try {
      var src = await dataUrl(clip.blob);
      if (src.length > MAX_BYTES) {
        say("这段存不下，说短一点再试", "error");
        return;
      }
      var bars = window.VoiceNote.resample(clip.levels, BARS).map(function (v) {
        return Math.round(Math.min(1, v) * 1000) / 1000;
      });
      var res = await cloud.database
        .from(TABLE)
        .insert({
          ms: clip.ms,
          mime: clip.mime || "audio/webm",
          bars: bars,
          audio: src,
          delete_token: token()
        })
        .select("id");
      if (res.error) {
        say(why(res.error), "error");
        return;
      }
      if (res.data && res.data[0] && res.data[0].id != null) remember(res.data[0].id);
      say("已经上墙了，别人现在就能听到");
      /* the note lives on the wall now; put the pill back to
         "hold to record" so the next one has somewhere to go */
      if (recorder) recorder.reset();
      await loadWall();
    } catch (err) {
      say(why(err), "error");
    }
  }

  /* ── 读墙 ─────────────────────────────────────────────── */
  async function loadWall() {
    var res = await cloud.database
      .from(TABLE)
      .select("id, created_at, ms, mime, bars, owner_name")
      .order("created_at", { ascending: false })
      .limit(40);

    if (res.error) {
      say(why(res.error), "error");
      return;
    }

    var rows = res.data || [];
    listEl.replaceChildren();
    rows.forEach(function (row) { listEl.appendChild(buildVoice(row)); });
    emptyEl.hidden = rows.length > 0;
  }

  /* ── 一条留言 ─────────────────────────────────────────── */
  function buildVoice(row) {
    var wrap = document.createElement("div");
    wrap.className = "voice";

    var pill = document.createElement("div");
    pill.className = "vn";
    pill.dataset.phase = "clip";
    pill.style.setProperty("--r", "28px");
    pill.style.setProperty("--inner", "22px");
    pill.style.setProperty("--pull", "0");

    var inner = document.createElement("span");
    inner.className = "vn-in vn-clip";

    var total = row.ms || 1000;
    var values = window.VoiceNote.resample(Array.isArray(row.bars) ? row.bars : [], BARS);

    /* play / pause — the same quad wound twice, at 20px */
    var mark = window.VoiceNote.PlayMark();
    var play = document.createElement("button");
    play.type = "button";
    play.className = "vn-play";
    play.setAttribute("aria-label", "播放");
    play.appendChild(mark.root);

    var wave = document.createElement("span");
    wave.className = "vn-wave vn-scrub";
    wave.style.setProperty("--n", BARS);
    wave.style.setProperty("--prog", "0");
    for (var i = 0; i < values.length; i++) {
      var bar = document.createElement("i");
      bar.className = "vn-bar";
      bar.style.setProperty("--l", Math.min(1, values[i] * 1.2).toFixed(3));
      bar.style.setProperty("--i", i);
      wave.appendChild(bar);
    }

    var clock = document.createElement("span");
    clock.className = "vn-time";
    clock.textContent = window.VoiceNote.fmt(total);

    inner.append(play, wave, clock);

    /* the × is the clip row's own discard mark. On the wall it
       means "delete this note", and only your browser ever sees
       the button, because only your browser has the token */
    if (mine().has(row.id)) {
      var x = document.createElement("button");
      x.type = "button";
      x.className = "vn-x";
      x.setAttribute("aria-label", "删掉这条");
      x.appendChild(window.VoiceNote.XMark(18));
      x.addEventListener("click", function (e) {
        e.stopPropagation();
        remove(row.id, wrap);
      });
      inner.appendChild(x);
    }

    pill.appendChild(inner);
    wrap.appendChild(pill);

    var meta = document.createElement("div");
    meta.className = "voice-meta";
    var when = document.createElement("span");
    when.className = "who";
    when.textContent = stamp(row.created_at);
    meta.appendChild(when);
    wrap.appendChild(meta);

    /* ── 播放：进度是数字，不是渲染 ───────────────────── */
    var audio = null;
    var raf = 0;
    var started = 0;
    var pos = 0;
    var isPlaying = false;
    var wanted = false;

    /* `pos` is the playhead in ms, advanced from the clock rather
       than read back from the <audio>: a MediaRecorder blob often
       reports duration Infinity, and a playhead that waits for
       that number never moves. */
    function stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      isPlaying = false;
      if (audio) audio.pause();
      mark.set(0);
      play.setAttribute("aria-label", "播放");
      if (playingAudio === item) playingAudio = null;
    }

    function draw(prog) {
      var p = Math.max(0, Math.min(1, prog));
      pos = p * total;
      wave.style.setProperty("--prog", p.toFixed(4));
      /* the clock reads the playhead while it moves, the whole
         length at either end — as the source row does */
      clock.textContent = window.VoiceNote.fmt(p > 0 && p < 1 ? p * total : total);
    }

    async function ensureAudio() {
      if (audio) return audio;
      var res = await cloud.database.from(TABLE).select("audio").eq("id", row.id).maybeSingle();
      if (res.error || !res.data || !res.data.audio) return null;
      audio = new Audio(res.data.audio);
      audio.preload = "auto";
      return audio;
    }

    function tick() {
      var next = pos + (performance.now() - started);
      started = performance.now();
      draw(next / total);
      if (pos >= total) { stop(); return; }
      raf = requestAnimationFrame(tick);
    }

    async function toggle() {
      if (isPlaying) { stop(); return; }
      if (wanted) return;
      wanted = true;
      say("正在取回这段声音…");
      var a = await ensureAudio();
      wanted = false;
      if (!a) { say("这段声音没取回来，刷新再试", "error"); return; }
      say("");

      /* one at a time — two pills talking at once is nonsense */
      if (playingAudio && playingAudio !== item) playingAudio.stop();
      playingAudio = item;

      if (pos >= total) { pos = 0; draw(0); }
      if (a.duration && isFinite(a.duration) && a.duration > 0) {
        try { a.currentTime = Math.min(pos / 1000, a.duration - 0.05); } catch (_) {}
      }
      var started0 = a.play();
      if (started0 && started0.catch) started0.catch(function () {});
      isPlaying = true;
      mark.set(1);
      play.setAttribute("aria-label", "暂停");
      started = performance.now();
      raf = requestAnimationFrame(tick);
      a.addEventListener("ended", function () { draw(1); stop(); }, { once: true });
    }

    /* ── 拖过波形就是拖动播放头 ───────────────────────── */
    function seek(clientX) {
      var b = wave.getBoundingClientRect();
      var p = Math.max(0, Math.min(1, (clientX - b.left) / b.width));
      draw(p);
      if (audio) {
        try { audio.currentTime = pos / 1000; } catch (_) {}
      }
      if (isPlaying) started = performance.now();
    }

    var scrubbing = false;
    wave.addEventListener("pointerdown", function (e) {
      try { wave.setPointerCapture(e.pointerId); } catch (_) {}
      scrubbing = true;
      seek(e.clientX);
    });
    wave.addEventListener("pointermove", function (e) { if (scrubbing) seek(e.clientX); });
    wave.addEventListener("pointerup", function (e) {
      try { wave.releasePointerCapture(e.pointerId); } catch (_) {}
      scrubbing = false;
    });
    wave.addEventListener("pointercancel", function () { scrubbing = false; });

    play.addEventListener("click", function (e) { e.stopPropagation(); toggle(); });
    pill.addEventListener("click", function () { if (!isPlaying) toggle(); });

    var item = {
      el: wrap,
      stop: stop
    };

    return wrap;

    /* ── 删掉自己那条 ─────────────────────────────────── */
    async function remove(id, node) {
      say("正在删…");
      var res = await cloud.database.rpc("delete_voice_note", { p_id: id, p_secret: token() });
      if (res.error) { say(why(res.error), "error"); return; }
      if (res.data === true) {
        forget(id);
        node.remove();
        say("删掉了");
        if (!listEl.children.length) emptyEl.hidden = false;
        return;
      }
      say("这条已经不在墙上，或者凭证对不上", "error");
    }
  }

  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var now = new Date();
    var diff = (now - d) / 1000;
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    var sameDay = d.toDateString() === now.toDateString();
    var hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (sameDay) return "今天 " + hm;
    return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm;
  }

  /* ── 启动 ─────────────────────────────────────────────── */
  function boot() {
    if (!window.WorkBuddyCloud || !window.WorkBuddyCloud.createWorkBuddyCloud) {
      say("云端脚本没加载出来，刷新试试", "error");
      return;
    }
    try {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud(CONFIG);
    } catch (err) {
      say("云端初始化失败：" + (err && err.message ? err.message : err), "error");
      return;
    }

    recorder = window.VoiceNote.mount(recEl, {
      idleLabel: "按住说话",
      onRecord: publish,
      onError: function (msg) { say(msg, "error"); }
    });

    say("正在读墙…");
    loadWall().then(function () {
      if (!statusEl.dataset.kind) say("");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
