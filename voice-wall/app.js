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
  var micRow = document.getElementById("microw");
  var micPick = document.getElementById("micpick");
  var micWarn = document.getElementById("micwarn");
  var micHint = document.getElementById("michint");

  /* 有指针精度细的设备 = 电脑。手机和平板报的是 coarse，就算
     插了外接麦也还是 coarse，不该因为插件而多出这一行。 */
  var DESKTOP = !!(window.matchMedia && window.matchMedia("(pointer: fine)").matches);
  var visNote = document.getElementById("visnote");
  var visBtns = Array.prototype.slice.call(document.querySelectorAll(".wall-vis-opt"));

  /* 这条留言给谁听。默认公开，记在本地，下次回来还是上次选的那个 */
  var vis = "public";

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

  /* ── 给谁听 ─────────────────────────────────────────────
     公开的进了墙，任何人打开这一页都能听到；「只给我看」的
     连墙上的列表都进不去 —— 数据库的行级策略只放 visibility
     = 'public' 出去，私密的那几行只有站长带着口令、通过服务端
     函数才读得到。前端这点改不了一个字。 */
  function setVis(v) {
    vis = v === "owner" ? "owner" : "public";
    visBtns.forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.vis === vis ? "true" : "false");
    });
    visNote.textContent = vis === "owner"
      ? "只给我看：不会出现在墙上，只有站长在后台听得到。"
      : "公开：会出现在下面的墙上，任何访客都能听到。";
    try { localStorage.setItem("vw.vis", vis); } catch (_) {}
  }

  visBtns.forEach(function (b) {
    b.addEventListener("click", function () { setVis(b.dataset.vis); });
  });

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
      var payload = {
        ms: clip.ms,
        mime: clip.mime || "audio/webm",
        bars: bars,
        audio: src,
        visibility: vis,
        delete_token: token()
      };

      /* 公开的要把 id 拿回来，才能在本机记住「这条是我的」，
         于是墙上那条会出现 × ；
         私密的不能带 RETURNING —— 数据库会拿同一条行级策略去校验
         刚写进去的行，而这条恰好被策略挡在外面，INSERT ... RETURNING
         就会报「违反行级策略」。它本来也不上墙，不取 id 正好。 */
      var q = cloud.database.from(TABLE).insert(payload);
      var res = vis === "owner" ? await q : await q.select("id");
      if (res.error) {
        say(why(res.error), "error");
        return;
      }
      if (res.data && res.data[0] && res.data[0].id != null) remember(res.data[0].id);
      say(vis === "owner"
        ? "已经交给站长了，只有他能听到"
        : "已经上墙了，别人现在就能听到");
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

  /* the moment a note was left, spelled out. A wall is read weeks
     later, and "3 分钟前" has stopped meaning anything by then —
     so the date is the date, in 24-hour time. */
  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  /* ── 输入设备 ───────────────────────────────────────────
     手机只有一只麦克风，这一行永远不出现。电脑上不同：默认
     输入很可能是「立体声混音」，那东西录的是声卡正在播放的
     声音 —— 录下来的是别的音频，你说的话一个字都不在里面，
     而且听起来毫无破绽，只有你自己知道刚才说了什么。

     这一行在电脑上是一进页面就在的，不等按下录音才冒出来：
     要换设备的人，往往是在发现「录到的不是我」之后回头看，
     那时他还没录，不该让他先长按一次才看得见选择器。 */
  function showMic(info) {
    window.VoiceNote.mics().then(function (list) {
      if (!list || !list.length) return;
      /* 手机：只有真的有好几只可选时才露出来，否则是废话 */
      if (!DESKTOP && list.length < 2) return;

      micRow.hidden = false;
      micPick.replaceChildren();
      var unnamed = 0;
      list.forEach(function (d, i) {
        if (!d.label) unnamed++;
        var o = document.createElement("option");
        o.value = d.id;
        o.textContent = d.label || "输入设备 " + (i + 1);
        micPick.appendChild(o);
      });

      /* 还没开过权限时，浏览器只给设备 id，不给名字。这不影响
         选择（id 是准的），但看不到名字会让人不敢动，所以说明
         一句：录一次就有了。 */
      if (unnamed) {
        micHint.hidden = false;
        micHint.textContent = "录音一次后显示设备名";
      } else {
        micHint.hidden = true;
      }

      /* 用户上次选过的那只优先，其次是这次真正在用的一只 */
      var want = info && info.id ? info.id : "";
      if (!want) { try { want = localStorage.getItem("vn.mic") || ""; } catch (_) {} }
      if (want && list.some(function (d) { return d.id === want; })) micPick.value = want;

      if (info && info.loopback) {
        micWarn.textContent = "这只录的是电脑播放的声音，换一只";
        micWarn.hidden = false;
      } else {
        micWarn.hidden = true;
      }
    });
  }

  micPick.addEventListener("change", function () {
    /* 下一段录音才生效：已经开着的轨道不能改指向，浏览器必须
       重新给一条，而那要等下一次按下 */
    window.VoiceNote.useMic(micPick.value);
    micWarn.hidden = true;
    say("下一段会用这只输入");
  });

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

    var savedVis = null;
    try { savedVis = localStorage.getItem("vw.vis"); } catch (_) {}
    setVis(savedVis || "public");

    recorder = window.VoiceNote.mount(recEl, {
      idleLabel: "按住说话",
      onRecord: publish,
      /* 按下那一刻就知道拿到的是哪只设备，比录完再发现要早 */
      onMic: showMic,
      onError: function (msg) { say(msg, "error"); }
    });

    /* 电脑上一进来就摆好这一行（此时多半还没有设备名）；
       插拔耳机、换 USB 麦之后，列表会变，跟着重画一次 */
    if (DESKTOP) showMic(null);
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", function () {
        showMic(null);
      });
    }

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
