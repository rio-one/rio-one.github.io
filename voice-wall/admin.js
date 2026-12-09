/* ══ 声音留言墙 · 管理页 ═════════════════════════════════════
   一个只给站长用的页面。它做三件事：验证口令、列出全部留言、
   把某一条（或全部）从墙上删掉。

   ── 权限不在这个文件里 ──────────────────────────────────
   页面能删，是因为服务端函数 delete_voice_note 在口令对得上
   时才执行 DELETE。这个文件只是把口令递过去。所以即使有人打
   开 admin.html 读到全部源码，他也只是看到了「怎么问」，看
   不到「答案是什么」—— 口令在数据库的一张匿名读不到的表里，
   校验发生在那边。这也是为什么这个页面可以光明正大地被公开
   访问却依然安全。

   ── 口令存在哪 ─────────────────────────────────────────
   sessionStorage：刷新仍在，关掉标签页就没了。不写进 URL、
   不写进 localStorage（那会留在这台机器上很久），也不出现在
   DOM 的任何属性里。 */

(function () {
  "use strict";

  /* the same three values the wall uses — the server checks the
     Origin these are served from, so they cannot be borrowed */
  var CONFIG = {
    endpoint: "https://voice-wall-48226.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_Hhp0NQH6fU94liy210EirQ_j0w0Wt1O7en2LaODwFcgURXzqQgMFoVq"
  };

  /* 这个页面不再直接读表：列表与音频都经过带口令的服务端函数，
     所以表名也从这里消失了 */
  /* more bars than a wall pill: this is the only place you can
     hear the thing properly, so the shape should read */
  var BARS = 48;
  var KEY = "vw.admin";

  var gateEl = document.getElementById("gate");
  var formEl = document.getElementById("gate-form");
  var keyEl = document.getElementById("key");
  var panelEl = document.getElementById("panel");
  var statusEl = document.getElementById("status");
  var countEl = document.getElementById("count");
  var rowsEl = document.getElementById("rows");
  var emptyEl = document.getElementById("empty");
  var playerEl = document.getElementById("player");
  var tpanelEl = document.getElementById("tpanel");
  var tcountEl = document.getElementById("tcount");
  var trowsEl = document.getElementById("trows");
  var temptyEl = document.getElementById("tempty");
  var trefreshEl = document.getElementById("trefresh");

  var cloud = null;
  var secret = "";
  var notes = [];
  /* the row whose sound is in the player — one at a time, the
     same rule the wall keeps */
  var current = null;

  /* ── 状态条 ───────────────────────────────────────────── */
  function say(text, kind) {
    statusEl.textContent = text || "";
    if (kind === "error") statusEl.dataset.kind = "error";
    else delete statusEl.dataset.kind;
  }

  function why(error) {
    if (!error) return "出了点问题";
    var msg = error.message || String(error);
    if (error.code === "42P01") return "表不存在";
    if (error.code === "42501") return "没有权限";
    if (/Failed to fetch|NetworkError|load failed/i.test(msg)) return "连不上服务器，检查一下网络";
    return msg;
  }

  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  /* ── 播放器：整页只有一个，避免两段声音同时说话 ───────── */
  var ui = null;
  var pos = 0;
  var total = 0;
  var raf = 0;
  var started = 0;
  var playing = false;
  var audio = null;

  function buildPlayer() {
    var pill = document.createElement("div");
    pill.className = "vn";
    pill.dataset.phase = "clip";
    pill.style.setProperty("--r", "28px");
    pill.style.setProperty("--inner", "22px");
    pill.style.setProperty("--pull", "0");

    var inner = document.createElement("span");
    inner.className = "vn-in vn-clip";

    var mark = window.VoiceNote.PlayMark();
    var play = document.createElement("button");
    play.type = "button";
    play.className = "vn-play";
    play.disabled = true;
    play.setAttribute("aria-label", "播放");
    play.appendChild(mark.root);

    var wave = document.createElement("span");
    wave.className = "vn-wave vn-scrub";
    wave.style.setProperty("--n", BARS);
    wave.style.setProperty("--prog", "0");

    var clock = document.createElement("span");
    clock.className = "vn-time";
    clock.textContent = "0:00";

    /* before anything is picked the bar is not a player at all,
       so it says what it is waiting for instead of sitting there
       empty — the clip row is hidden until there is a clip */
    var hint = document.createElement("span");
    hint.className = "vn-hold";
    hint.textContent = "选一条留言试听";

    inner.append(play, wave, clock);
    pill.append(inner, hint);
    playerEl.appendChild(pill);

    play.addEventListener("click", function (e) {
      e.stopPropagation();
      toggle();
    });
    pill.addEventListener("click", function () { if (current) toggle(); });

    var scrubbing = false;
    wave.addEventListener("pointerdown", function (e) {
      if (!current) return;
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

    return { pill: pill, play: play, wave: wave, clock: clock, mark: mark, inner: inner, hint: hint };
  }

  function draw(prog) {
    var p = Math.max(0, Math.min(1, prog));
    pos = p * total;
    ui.wave.style.setProperty("--prog", p.toFixed(4));
    /* the clock reads the playhead while it moves, the whole
       length at either end */
    ui.clock.textContent = window.VoiceNote.fmt(p > 0 && p < 1 ? p * total : total);
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    playing = false;
    if (audio) audio.pause();
    ui.mark.set(0);
    ui.play.setAttribute("aria-label", "播放");
  }

  function tick() {
    var next = pos + (performance.now() - started);
    started = performance.now();
    draw(next / total);
    if (pos >= total) { stop(); return; }
    raf = requestAnimationFrame(tick);
  }

  /* an empty player before anything is picked: no bars, no time,
     and the mark greyed out — so it never pretends to hold a note */
  function blank() {
    stop();
    current = null;
    audio = null;
    total = 0;
    pos = 0;
    ui.wave.replaceChildren();
    ui.wave.style.setProperty("--prog", "0");
    ui.clock.textContent = "0:00";
    ui.play.disabled = true;
    ui.inner.hidden = true;
    ui.hint.hidden = false;
    Array.prototype.forEach.call(rowsEl.children, function (tr) {
      if (tr.dataset) delete tr.dataset.on;
    });
  }

  /* ── 取回一段声音 ─────────────────────────────────────── */
  async function ensureAudio(row) {
    if (audio) return audio;
    say("正在取回这段声音…");
    /* 一律走带口令的函数，不再从表里读：行级策略只放公开的出去，
       私密那几行匿名读者根本看不见，站长也一样 —— 他能看，是因为
       他递了口令 */
    var res = await cloud.database.rpc("admin_audio", { p_id: row.id, p_secret: secret });
    if (res.error || !res.data) {
      say("这段声音没取回来，刷新再试", "error");
      return null;
    }
    say("");
    audio = new Audio(res.data);
    audio.preload = "auto";
    return audio;
  }

  async function toggle() {
    if (!current) return;
    if (playing) { stop(); return; }

    var a = await ensureAudio(current);
    if (!a) return;

    if (pos >= total) { pos = 0; draw(0); }
    if (a.duration && isFinite(a.duration) && a.duration > 0) {
      try { a.currentTime = Math.min(pos / 1000, a.duration - 0.05); } catch (_) {}
    }
    var p = a.play();
    if (p && p.catch) p.catch(function () {});
    playing = true;
    ui.mark.set(1);
    ui.play.setAttribute("aria-label", "暂停");
    started = performance.now();
    raf = requestAnimationFrame(tick);
    a.addEventListener("ended", function () { draw(1); stop(); }, { once: true });
  }

  function seek(clientX) {
    var b = ui.wave.getBoundingClientRect();
    var p = Math.max(0, Math.min(1, (clientX - b.left) / b.width));
    draw(p);
    if (audio) {
      try { audio.currentTime = pos / 1000; } catch (_) {}
    }
    if (playing) started = performance.now();
  }

  /* ── 选一条放进播放器 ─────────────────────────────────── */
  async function pick(row, tr) {
    stop();
    audio = null;
    current = row;
    total = row.ms || 1000;
    pos = 0;

    var values = window.VoiceNote.resample(Array.isArray(row.bars) ? row.bars : [], BARS);
    var frag = document.createDocumentFragment();
    for (var i = 0; i < values.length; i++) {
      var bar = document.createElement("i");
      bar.className = "vn-bar";
      bar.style.setProperty("--l", Math.min(1, values[i] * 1.2).toFixed(3));
      bar.style.setProperty("--i", i);
      frag.appendChild(bar);
    }
    ui.wave.replaceChildren(frag);
    ui.wave.style.setProperty("--prog", "0");
    ui.clock.textContent = window.VoiceNote.fmt(total);
    ui.play.disabled = false;
    ui.inner.hidden = false;
    ui.hint.hidden = true;

    Array.prototype.forEach.call(rowsEl.children, function (el) {
      if (el.dataset) delete el.dataset.on;
    });
    if (tr && tr.dataset) tr.dataset.on = "1";

    await toggle();
  }

  /* ── 列出全部 ─────────────────────────────────────────── */
  async function load() {
    countEl.textContent = "正在读…";
    /* 列表也走函数：私密留言不在任何匿名可见的行里，只有带口令
       的这一条返回路径能同时拿到公开与私密 */
    var res = await cloud.database.rpc("admin_notes", { p_secret: secret });

    if (res.error) {
      countEl.textContent = "读不出来";
      say(why(res.error), "error");
      return;
    }

    var data = res.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (_) { data = []; }
    }
    notes = Array.isArray(data) ? data : [];
    rowsEl.replaceChildren();

    notes.forEach(function (row) {
      var tr = document.createElement("tr");

      var when = document.createElement("td");
      when.className = "when";
      when.textContent = stamp(row.created_at);

      var len = document.createElement("td");
      len.className = "len";
      len.textContent = window.VoiceNote.fmt(row.ms || 0);

      var kind = document.createElement("td");
      kind.className = "kind";
      /* `audio/webm;codecs=opus` → `webm`: the container is what
         decides whether a browser can play it back, the codec
         inside it does not change that answer */
      kind.textContent = String(row.mime || "audio").split(";")[0].replace(/^audio\//, "");

      /* 这条是挂在墙上，还是只递给了站长 */
      var vis = document.createElement("td");
      vis.className = "vis";
      vis.textContent = row.visibility === "owner" ? "私密" : "公开";

      var acts = document.createElement("td");

      var play = document.createElement("button");
      play.type = "button";
      play.className = "adm-play";
      play.textContent = "试听";
      play.addEventListener("click", function () { pick(row, tr); });

      var del = document.createElement("button");
      del.type = "button";
      del.className = "adm-del";
      del.textContent = "删除";
      del.addEventListener("click", function () { remove(row, tr, del); });

      acts.append(play, del);
      tr.append(when, len, vis, kind, acts);

      /* the whole row is a target for the player, the buttons
         are the two things you might mean instead */
      tr.addEventListener("click", function (e) {
        if (e.target.closest("button")) return;
        pick(row, tr);
      });

      rowsEl.appendChild(tr);
    });

    countEl.textContent = notes.length ? notes.length + " 条" : "0 条";
    emptyEl.hidden = notes.length > 0;
    if (!notes.length) blank();
  }

  /* ── 删一条 ───────────────────────────────────────────── */
  async function remove(row, tr, btn) {
    if (!confirm("删掉这条 " + window.VoiceNote.fmt(row.ms || 0) + " 的留言？删了就找不回来了。")) return;

    btn.disabled = true;
    btn.textContent = "删…";
    say("正在删…");

    var res = await cloud.database.rpc("delete_voice_note", { p_id: row.id, p_secret: secret });
    if (res.error) {
      say(why(res.error), "error");
      btn.disabled = false;
      btn.textContent = "删除";
      return;
    }

    if (res.data === true) {
      if (current && current.id === row.id) blank();
      tr.remove();
      notes = notes.filter(function (n) { return n.id !== row.id; });
      countEl.textContent = notes.length ? notes.length + " 条" : "0 条";
      emptyEl.hidden = notes.length > 0;
      if (!notes.length) blank();
      say("删掉了");
      return;
    }

    /* the server said no: the secret in this tab is no longer the
       one in the database — most likely it was changed */
    say("口令对不上，什么都没删", "error");
    btn.disabled = false;
    btn.textContent = "删除";
  }

  /* ── 清空全部 ─────────────────────────────────────────── */
  async function purge() {
    if (!notes.length) return;
    if (!confirm("清空墙上全部 " + notes.length + " 条留言？这个不能撤销。")) return;

    var ids = notes.map(function (n) { return n.id; });
    var ok = 0;
    var fail = 0;

    for (var i = 0; i < ids.length; i++) {
      say("正在删 " + (i + 1) + " / " + ids.length + "…");
      var res = await cloud.database.rpc("delete_voice_note", { p_id: ids[i], p_secret: secret });
      if (!res.error && res.data === true) ok++;
      else fail++;
    }

    say(fail ? "删掉 " + ok + " 条，" + fail + " 条没删成" : "清空了，共 " + ok + " 条",
      fail ? "error" : undefined);
    await load();
  }

  /* ── 文字留言 ─────────────────────────────────────────────
     和声音不同，文字一律公开，所以这一块不用走后门：直接读表就
     能拿到全部（行级策略只放公开的，而这里全是公开的）。删还是
     要口令 —— delete_text_note 会先比站长口令，再比留言者自己
     的凭证。 */
  async function loadText() {
    tcountEl.textContent = "正在读…";
    var res = await cloud.database
      .from("text_notes")
      .select("id, created_at, name, body, parent_id")
      .order("created_at", { ascending: false })
      .limit(300);

    if (res.error) {
      tcountEl.textContent = "读不出来";
      say(why(res.error), "error");
      return;
    }

    var list = res.data || [];
    trowsEl.replaceChildren();

    list.forEach(function (row) {
      var tr = document.createElement("tr");

      var when = document.createElement("td");
      when.className = "when";
      when.textContent = stamp(row.created_at);

      var who = document.createElement("td");
      who.className = "who";
      who.textContent = (row.name || "").trim() || "匿名";

      var body = document.createElement("td");
      body.className = "body";
      var inner = document.createElement("div");
      inner.textContent = row.body || "";
      inner.title = row.body || "";
      body.appendChild(inner);

      var kind = document.createElement("td");
      kind.className = "vis";
      kind.textContent = row.parent_id ? "回复" : "留言";

      var acts = document.createElement("td");
      var del = document.createElement("button");
      del.type = "button";
      del.className = "adm-del";
      del.textContent = "删除";
      del.addEventListener("click", function () { removeText(row, tr, del); });
      acts.appendChild(del);

      tr.append(when, who, body, kind, acts);
      trowsEl.appendChild(tr);
    });

    tcountEl.textContent = list.length ? list.length + " 条" : "0 条";
    temptyEl.hidden = list.length > 0;
  }

  async function removeText(row, tr, btn) {
    var head = (row.body || "").slice(0, 20);
    if (!confirm("删掉这条文字留言？\n\n" + head + (row.body.length > 20 ? "…" : "") +
      (row.parent_id ? "" : "\n\n（挂在这条下面的回复会一起删掉）"))) return;

    btn.disabled = true;
    btn.textContent = "删…";
    say("正在删…");

    var res = await cloud.database.rpc("delete_text_note", { p_id: row.id, p_secret: secret });
    if (res.error) {
      say(why(res.error), "error");
      btn.disabled = false;
      btn.textContent = "删除";
      return;
    }

    if (res.data === true) {
      say("删掉了");
      await loadText();
      return;
    }

    say("口令对不上，什么都没删", "error");
    btn.disabled = false;
    btn.textContent = "删除";
  }

  /* ── 门 ───────────────────────────────────────────────── */
  function open(k) {
    secret = k;
    try { sessionStorage.setItem(KEY, k); } catch (_) {}
    gateEl.hidden = true;
    panelEl.hidden = false;
    tpanelEl.hidden = false;
    load();
    loadText();
  }

  function lock() {
    secret = "";
    try { sessionStorage.removeItem(KEY); } catch (_) {}
    if (current) blank();
    notes = [];
    rowsEl.replaceChildren();
    trowsEl.replaceChildren();
    panelEl.hidden = true;
    tpanelEl.hidden = true;
    gateEl.hidden = false;
    keyEl.value = "";
    say("");
    keyEl.focus();
  }

  async function unlock(k) {
    var res = await cloud.database.rpc("admin_unlock", { p_secret: k });
    if (res.error) { say(why(res.error), "error"); return false; }
    if (res.data !== true) { say("口令不对", "error"); return false; }
    open(k);
    return true;
  }

  formEl.addEventListener("submit", async function (e) {
    e.preventDefault();
    var k = keyEl.value.trim();
    if (!k) { keyEl.focus(); return; }
    say("正在验证…");
    var ok = await unlock(k);
    if (!ok) {
      keyEl.select();
      return;
    }
    say("");
  });

  document.getElementById("refresh").addEventListener("click", function () {
    say("正在刷新…");
    load().then(function () { say(""); });
  });

  document.getElementById("purge").addEventListener("click", purge);

  trefreshEl.addEventListener("click", function () { loadText(); });

  document.getElementById("lock").addEventListener("click", lock);

  /* ── 启动 ─────────────────────────────────────────────── */
  function boot() {
    if (!window.WorkBuddyCloud || !window.WorkBuddyCloud.createWorkBuddyCloud) {
      say("云端脚本没加载出来，刷新试试", "error");
      return;
    }
    if (!window.VoiceNote) {
      say("组件没加载出来，刷新试试", "error");
      return;
    }

    try {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud(CONFIG);
    } catch (err) {
      say("云端初始化失败：" + (err && err.message ? err.message : err), "error");
      return;
    }

    ui = buildPlayer();
    blank();

    /* a refresh inside the same tab keeps you in — the tab is
       already the lock, closing it is what ends the session */
    var saved = null;
    try { saved = sessionStorage.getItem(KEY); } catch (_) {}
    if (saved) {
      unlock(saved).then(function (ok) { if (!ok) keyEl.focus(); });
    } else {
      keyEl.focus();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
