/* ══ 文字留言 — 主站 #guestbook 里那块 ═════════════════════
   这一页跑在云服务的域名下，被主站用 iframe 嵌进去。原因很硬：
   云端按精确 Origin 校验，主站（rio-one.github.io）直接调接口
   会被 403，只有在自己的域名里发出去的请求才算「自己人」。

   ── 存哪儿 ────────────────────────────────────────────
   `text_notes`，一行一条，public read —— 谁打开都读到同一张
   名单。parent_id 有值就是回复，挂在被回复的那条下面。

   ── 凭什么只让自己删 ──────────────────────────────────
   和声音墙同一套：每台浏览器一个随机串，写进 delete_token，
   这一列没有给匿名读的权限，别人拿不到；删除走 delete_text_note
   函数，串对得上才删。站长用他的口令也能删，用来收拾垃圾。 */

(function () {
  "use strict";

  /* 与声音墙同一个云服务应用：同一个域名、同一个库。
     这三个值由平台在激活时给出，endpoint 不能省，也不能换成
     别的域 —— 服务端按精确 Origin 校验。 */
  var CONFIG = {
    endpoint: "https://voice-wall-48226.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_Hhp0NQH6fU94liy210EirQ_j0w0Wt1O7en2LaODwFcgURXzqQgMFoVq"
  };

  var TABLE = "text_notes";
  var KEY_TOKEN = "vc.token";
  var KEY_MINE = "vc.mine";
  var KEY_NAME = "vc.name";
  /* 留言板不是论坛：往下翻几屏就是全部了。一次取这么多，
     再多就得做分页 —— 现在不值得 */
  var LIMIT = 300;

  var formEl = document.getElementById("form");
  var nameEl = document.getElementById("name");
  var bodyEl = document.getElementById("body");
  var countEl = document.getElementById("count");
  var msgEl = document.getElementById("msg");
  var sendEl = document.getElementById("send");
  var listEl = document.getElementById("list");
  var emptyEl = document.getElementById("empty");

  var cloud = null;
  var rows = [];
  var busy = false;
  /* 同时只开一个回复框：并排两个输入框，会让人不知道该写进哪个 */
  var openBox = null;

  /* ── 跟外面那层说话 ─────────────────────────────────────
     iframe 的高度得有人告诉主站，否则要么滚动条套滚动条，
     要么内容被切掉。每次内容变了就报一次。 */
  function postHeight() {
    if (window.parent === window) return;
    /* 量 body，不量 documentElement：iframe 被撑到 700px 时，
       html 的 scrollHeight 至少等于视口高，报上去就成了只增不减
       的棘轮 —— 内容变少，框却收不回来。body 的高度只由内容决定。 */
    var h = Math.ceil(document.body.getBoundingClientRect().height);
    if (!h) h = Math.ceil(document.documentElement.scrollHeight);
    try {
      window.parent.postMessage({ from: "vn-comments", type: "height", height: h }, "*");
    } catch (_) {}
  }

  /* ── 本机凭证 ─────────────────────────────────────────── */
  function token() {
    var t = null;
    try { t = localStorage.getItem(KEY_TOKEN); } catch (_) {}
    if (!t) {
      t = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : "vc-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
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

  /* ── 说人话 ───────────────────────────────────────────── */
  function why(error) {
    if (!error) return "出了点问题";
    var msg = error.message || String(error);
    if (/热闹/.test(msg)) return "这会儿写的人有点多，歇一分钟再发";
    if (error.code === "42P01") return "留言表还没建好";
    if (error.code === "42501") return "没有权限写入";
    if (/Failed to fetch|NetworkError|load failed/i.test(msg)) return "连不上服务器，检查一下网络";
    if (error.code === "23514" || /violates check constraint/i.test(msg)) return "内容太长或太短了";
    return msg;
  }

  function say(text, kind) {
    msgEl.textContent = text || "";
    if (kind === "error") msgEl.dataset.kind = "error";
    else delete msgEl.dataset.kind;
    postHeight();
  }

  /* the moment a note was left. Same spelling as the wall:
     the date is the date, in 24-hour time. */
  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function shown(name) {
    var n = (name || "").trim();
    return n || "匿名";
  }

  /* ── 读 ───────────────────────────────────────────────── */
  async function load() {
    var res = await cloud.database
      .from(TABLE)
      .select("id, created_at, name, body, parent_id")
      .order("created_at", { ascending: false })
      .limit(LIMIT);

    if (res.error) {
      say(why(res.error), "error");
      return;
    }
    rows = res.data || [];
    render();
  }

  /* 回复的回复不另起一层：顺着 parent 往上走到顶，谁都挂在
     同一个顶层下面。走到第十层还没到头就放弃 —— 数据坏了也
     不能把页面卡死 */
  function rootOf(row, byId) {
    var cur = row;
    var guard = 0;
    while (cur && cur.parent_id && guard++ < 10) {
      var up = byId[cur.parent_id];
      if (!up) break;
      cur = up;
    }
    return cur ? cur.id : row.id;
  }

  function render() {
    var byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    var mineSet = mine();

    var tops = rows.filter(function (r) { return !r.parent_id; })
      .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });

    var kids = {};
    rows.forEach(function (r) {
      if (!r.parent_id) return;
      var root = rootOf(r, byId);
      (kids[root] = kids[root] || []).push(r);
    });

    listEl.replaceChildren();
    tops.forEach(function (row) {
      listEl.appendChild(buildItem(row, byId, mineSet, (kids[row.id] || [])));
    });

    /* 有顶层却没有回复的孤行（父留言被删掉了、或者父留言老到
       没被取回来）：不吞掉，当成单独一条显示。吞掉的话，写的人
       会以为自己的话根本没发出去 */
    var seen = {};
    tops.forEach(function (t) { seen[t.id] = true; });
    rows.forEach(function (r) {
      if (!r.parent_id) return;
      var root = rootOf(r, byId);
      if (seen[root] || seen[r.id]) return;
      seen[r.id] = true;
      listEl.appendChild(buildItem(r, byId, mineSet, [], true));
    });

    emptyEl.hidden = listEl.children.length > 0;
    postHeight();
  }

  /* ── 一层楼 ───────────────────────────────────────────── */
  function buildItem(row, byId, mineSet, replies, isReply) {
    var item = document.createElement("div");
    item.className = isReply ? "cm-reply" : "cm-item";
    item.dataset.id = row.id;

    var head = document.createElement("div");
    head.className = "cm-head";

    var who = document.createElement("span");
    who.className = "cm-who";
    who.textContent = shown(row.name);
    head.appendChild(who);

    /* 回复挂在谁的下面，写清楚；不写就只能靠缩进猜。
       写成「甲 回复 乙」，不用箭头 —— 箭头夹在名字中间，
       读起来像甲指向乙，而不是甲在回乙的话 */
    if (row.parent_id && byId[row.parent_id]) {
      var at = document.createElement("span");
      at.className = "cm-at";
      at.textContent = "回复 " + shown(byId[row.parent_id].name);
      head.appendChild(at);
    }

    var when = document.createElement("time");
    when.className = "cm-when";
    when.dateTime = row.created_at || "";
    when.textContent = stamp(row.created_at);
    head.appendChild(when);

    var replyBtn = document.createElement("button");
    replyBtn.type = "button";
    replyBtn.className = "cm-act";
    replyBtn.textContent = "回复";
    replyBtn.addEventListener("click", function () { openReply(item, row); });
    head.appendChild(replyBtn);

    if (mineSet.has(row.id)) {
      var x = document.createElement("button");
      x.type = "button";
      x.className = "cm-act";
      x.textContent = "删除";
      x.setAttribute("aria-label", "删掉这条");
      x.addEventListener("click", function () { remove(row.id, item); });
      head.appendChild(x);
    }

    var text = document.createElement("p");
    text.className = "cm-text";
    text.textContent = row.body || "";

    item.append(head, text);

    if (!isReply && replies.length) {
      var wrap = document.createElement("div");
      wrap.className = "cm-replies";
      replies
        .sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; })
        .forEach(function (r) {
          wrap.appendChild(buildItem(r, byId, mineSet, [], true));
        });
      item.appendChild(wrap);
    }

    return item;
  }

  /* ── 回复框 ───────────────────────────────────────────── */
  function openReply(host, row) {
    if (openBox) {
      openBox.remove();
      openBox = null;
      postHeight();
    }

    var box = document.createElement("div");
    box.className = "cm-box";

    var ta = document.createElement("textarea");
    ta.maxLength = 800;
    ta.placeholder = "回复 " + shown(row.name) + "…";

    var foot = document.createElement("div");
    foot.className = "cm-box-foot";

    var send = document.createElement("button");
    send.type = "button";
    send.className = "cm-mini";
    send.textContent = "回复";

    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "cm-quiet";
    cancel.textContent = "算了";

    var tip = document.createElement("span");
    tip.className = "cm-msg";

    foot.append(send, cancel, tip);
    box.append(ta, foot);

    cancel.addEventListener("click", function () {
      box.remove();
      openBox = null;
      postHeight();
    });

    send.addEventListener("click", async function () {
      var text = ta.value.trim();
      if (!text) {
        tip.textContent = "还没写呢";
        tip.dataset.kind = "error";
        ta.focus();
        return;
      }
      send.disabled = true;
      tip.textContent = "正在发…";
      delete tip.dataset.kind;

      var ok = await push({
        name: (nameEl.value || "").trim(),
        body: text,
        parent_id: row.id
      });

      if (!ok) {
        send.disabled = false;
        tip.textContent = "没发出去，再试一次";
        tip.dataset.kind = "error";
        return;
      }
      box.remove();
      openBox = null;
      await load();
    });

    /* 贴在要回的那条下面 —— 顶层贴在正文之后、回复列表之前 */
    var wrap = host.querySelector(":scope > .cm-replies");
    if (wrap) host.insertBefore(box, wrap);
    else host.appendChild(box);
    openBox = box;
    ta.focus();
    postHeight();
  }

  /* ── 发一条 ───────────────────────────────────────────── */
  async function push(payload) {
    payload.delete_token = token();
    var res = await cloud.database.from(TABLE).insert(payload).select("id");
    if (res.error) {
      say(why(res.error), "error");
      return false;
    }
    if (res.data && res.data[0] && res.data[0].id != null) remember(res.data[0].id);
    return true;
  }

  function counter() {
    var n = bodyEl.value.length;
    countEl.textContent = n + " / 800";
    countEl.dataset.full = n >= 800 ? "true" : "false";
  }

  bodyEl.addEventListener("input", counter);

  bodyEl.addEventListener("keydown", function (e) {
    /* Ctrl/Cmd + Enter 发送；单独 Enter 是换行 —— 写一段话的人
       需要换行，按钮就在手边，不必抢这个键 */
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      formEl.requestSubmit ? formEl.requestSubmit() : formEl.submit();
    }
  });

  formEl.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (busy) return;

    var text = bodyEl.value.trim();
    if (!text) {
      say("写点什么再留", "error");
      bodyEl.focus();
      return;
    }
    if (text.length > 800) {
      say("太长了，删一点", "error");
      return;
    }

    var name = (nameEl.value || "").trim();
    try { localStorage.setItem(KEY_NAME, name); } catch (_) {}

    busy = true;
    sendEl.disabled = true;
    say("正在留下…");

    var ok = await push({ name: name, body: text, parent_id: null });

    busy = false;
    sendEl.disabled = false;

    if (!ok) return;
    bodyEl.value = "";
    counter();
    say("留下了");
    await load();
  });

  /* ── 删一条 ───────────────────────────────────────────── */
  async function remove(id, node) {
    say("正在删…");
    var res = await cloud.database.rpc("delete_text_note", { p_id: id, p_secret: token() });
    if (res.error) {
      say(why(res.error), "error");
      return;
    }
    if (res.data === true) {
      forget(id);
      say("删掉了");
      await load();
      return;
    }
    say("这条已经不在了，或者凭证对不上", "error");
  }

  /* ── 启动 ─────────────────────────────────────────────── */
  function boot() {
    /* 被 iframe 包着时，边距由主站那张卡片提供；单独打开这一页
       （比如主站那块的 iframe 没加载出来，从兜底链接点进来）就
       什么都没有，得自己留出边距 */
    if (window.parent === window) document.body.classList.add("cm-alone");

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

    try {
      var saved = localStorage.getItem(KEY_NAME);
      if (saved) nameEl.value = saved;
    } catch (_) {}

    counter();
    load();

    /* 内容一变就重新报高度。字体晚到、窗口变窄、回复框展开，
       都会让高度变，靠一个观察者比自己算可靠 */
    if (window.ResizeObserver) {
      new ResizeObserver(function () { postHeight(); }).observe(document.body);
    } else {
      setInterval(postHeight, 400);
    }
    window.addEventListener("load", postHeight);
    window.addEventListener("resize", postHeight);
    postHeight();
  }

  boot();
})();
