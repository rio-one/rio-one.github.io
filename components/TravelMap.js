/* ============================================================
   行路 · 中国旅行地图
   ------------------------------------------------------------
   参考杨小鹤个人主页的「白底地图 + 去过省份标蓝 + 右侧照片面板」，
   按本页的配色和卡片风格实现。数据在 components/travel-data.js，
   省界路径在 components/china-map-data.js。
   ============================================================ */
(function () {
  var map = window.CHINA_MAP;
  var places = window.TRAVEL_PROVINCES || [];
  var root = document.getElementById("travel-map");
  if (!map || !root || !places.length) return;

  var NS = "http://www.w3.org/2000/svg";
  var svg = document.getElementById("tmSvg");
  var cover = document.getElementById("tmCover");
  var meta = document.getElementById("tmMeta");
  var title = document.getElementById("tmTitle");
  var note = document.getElementById("tmNote");
  var tags = document.getElementById("tmTags");
  var gallery = document.getElementById("tmGallery");
  var hint = document.getElementById("tmHint");
  var statProv = document.getElementById("tmStatProv");
  var statPhoto = document.getElementById("tmStatPhoto");
  var statNote = document.getElementById("tmStatNote");
  var chips = document.getElementById("tmChips");

  var lightbox = document.getElementById("tmLightbox");
  var lbImg = document.getElementById("tmLbImg");
  var lbCaption = document.getElementById("tmLbCaption");
  var lbClose = document.getElementById("tmLbClose");
  var lbPrev = document.getElementById("tmPrev");
  var lbNext = document.getElementById("tmNext");

  var byName = {};
  places.forEach(function (p) { byName[p.name] = p; });

  var activeName = places[0].name;
  var lbInfo = null;
  var lbIndex = 0;

  /* 小省市（北京/天津/上海）在地图上很小，留一个透明的热区，
     方便点击和悬停看到省名；地图上不再直接标注省名。 */
  var HOTSPOTS = {
    "北京": true,
    "天津": true,
    "上海": true
  };

  function svgEl(tag, attrs) {
    var el = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    }
    return el;
  }

  function makeEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  /* ---------- 1. 画地图 ---------- */
  var anchors = {};
  map.provinces.forEach(function (p) {
    if (p.anchor) anchors[p.key] = p.anchor;
  });

  svg.setAttribute("viewBox", map.viewBox);
  var baseLayer = svgEl("g", { "class": "tm-layer-base" });
  var topLayer = svgEl("g", { "class": "tm-layer-visited" });
  var labelLayer = svgEl("g", { "class": "tm-labels" });
  svg.appendChild(baseLayer);
  svg.appendChild(topLayer);
  svg.appendChild(labelLayer);

  map.provinces.forEach(function (p) {
    var info = byName[p.key];
    var isSea = p.key === "南海诸岛";
    var cls = "tm-prov" + (info ? " is-visited" : "") + (isSea ? " is-sea" : "");
    var path = svgEl("path", { d: p.d, "class": cls });

    if (info) {
      path.setAttribute("data-key", p.key);
      path.setAttribute("tabindex", "0");
      path.setAttribute("role", "button");
      path.setAttribute("aria-pressed", "false");
      path.setAttribute("aria-label", p.key + "，点击查看照片记录");
      topLayer.appendChild(path);
    } else {
      if (isSea) {
        path.setAttribute("aria-hidden", "true");
      } else {
        path.setAttribute("data-prov", p.key);
      }
      baseLayer.appendChild(path);
    }
  });

  /* 右下角南海诸岛插图（含十段线与南海岛礁），符合完整版图示意 */
  if (map.inset) {
    var vb = map.inset.viewBox.split(" ").map(Number);
    var iw = 168;
    var ih = Math.round(iw * vb[3] / vb[2]) + 18;
    var ix = Number(map.viewBox.split(" ")[2]) - iw - 12;
    var iy = Number(map.viewBox.split(" ")[3]) - ih - 10;
    var inset = svgEl("g", { "class": "tm-inset", "aria-hidden": "true" });
    inset.appendChild(svgEl("rect", {
      x: ix, y: iy, width: iw, height: ih, rx: 8, "class": "tm-inset-box"
    }));
    var mini = svgEl("svg", {
      x: ix + 8, y: iy + 6, width: iw - 16, height: ih - 24,
      viewBox: map.inset.viewBox, preserveAspectRatio: "xMidYMid meet"
    });
    map.inset.paths.forEach(function (d) {
      mini.appendChild(svgEl("path", { d: d, "class": "tm-inset-path" }));
    });
    inset.appendChild(mini);
    var insetLabel = svgEl("text", {
      x: ix + iw / 2, y: iy + ih - 5,
      "text-anchor": "middle", "class": "tm-inset-label"
    });
    insetLabel.textContent = "南海诸岛";
    inset.appendChild(insetLabel);
    svg.appendChild(inset);
  }

  /* 地图上不直接标注省名，鼠标悬停时用气泡显示省名。
     北京、天津、上海单独留透明热区，方便点击和悬停。 */
  places.forEach(function (info) {
    var a = anchors[info.name];
    if (!a || !HOTSPOTS[info.name]) return;
    var g = svgEl("g", { "class": "tm-label is-callout" });
    g.setAttribute("data-key", info.name);
    g.setAttribute("role", "button");
    g.setAttribute("tabindex", "0");
    g.setAttribute("aria-label", info.name + "，点击查看照片记录");
    g.appendChild(svgEl("circle", { cx: a[0], cy: a[1], r: 13, "class": "tm-hotspot" }));
    labelLayer.appendChild(g);
  });

  /* ---------- 2. 统计与省份按钮 ---------- */
  var totalPhotos = places.reduce(function (sum, p) { return sum + p.photos.length; }, 0);
  statProv.textContent = places.length;
  statPhoto.textContent = totalPhotos;
  statNote.textContent = places.length;

  places.forEach(function (info) {
    var chip = makeEl("button", "tm-chip", info.name);
    chip.type = "button";
    chip.dataset.key = info.name;
    chip.setAttribute("aria-pressed", "false");
    chip.addEventListener("click", function () { setActive(info.name); });
    chips.appendChild(chip);
  });

  /* ---------- 3. 右侧面板 ---------- */
  function setActive(name) {
    var info = byName[name];
    if (!info) return;
    activeName = name;

    cover.src = info.photos[0];
    cover.alt = info.title + " 的旅行照片";
    meta.textContent = info.region + " · " + info.photos.length + " 张照片";
    title.textContent = info.title || info.name;
    note.textContent = info.note || "";

    tags.innerHTML = "";
    if (info.placeholderPhotos) {
      tags.appendChild(makeEl("span", "tm-tag is-placeholder", "占位图 · 待替换"));
    }
    (info.tags || []).forEach(function (tag) {
      if (info.placeholderPhotos && tag === "待补照片") return;
      tags.appendChild(makeEl("span", "tm-tag", tag));
    });

    gallery.innerHTML = "";
    info.photos.forEach(function (src, i) {
      var btn = makeEl("button", "tm-thumb");
      btn.type = "button";
      btn.setAttribute("aria-label", "查看大图：" + info.title + " 第 " + (i + 1) + " 张");
      var img = document.createElement("img");
      img.src = src;
      img.alt = info.title + " 照片 " + (i + 1);
      img.loading = "lazy";
      btn.appendChild(img);
      btn.addEventListener("click", function () { openLightbox(info, i); });
      gallery.appendChild(btn);
    });

    hint.hidden = !info.placeholderPhotos;

    Array.prototype.forEach.call(svg.querySelectorAll(".tm-prov.is-visited"), function (path) {
      var on = path.getAttribute("data-key") === name;
      path.classList.toggle("is-active", on);
      path.setAttribute("aria-pressed", String(on));
    });
    Array.prototype.forEach.call(labelLayer.querySelectorAll(".tm-label.is-callout"), function (g) {
      g.classList.toggle("is-active", g.getAttribute("data-key") === name);
    });
    Array.prototype.forEach.call(chips.querySelectorAll(".tm-chip"), function (chip) {
      var on = chip.dataset.key === name;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", String(on));
    });
  }

  /* ---------- 4. 大图查看层 ---------- */
  function renderLightbox() {
    var photos = lbInfo.photos;
    lbImg.src = photos[lbIndex];
    lbImg.alt = lbInfo.title + " 照片 " + (lbIndex + 1);
    lbCaption.textContent = lbInfo.title + " · " + (lbIndex + 1) + " / " + photos.length;
    var multi = photos.length > 1;
    lbPrev.hidden = !multi;
    lbNext.hidden = !multi;
  }

  function openLightbox(info, index) {
    lbInfo = info;
    lbIndex = index;
    renderLightbox();
    lightbox.hidden = false;
    document.body.classList.add("tm-lb-open");
    lbClose.focus();
  }

  function closeLightbox() {
    lightbox.hidden = true;
    lbImg.src = "";
    document.body.classList.remove("tm-lb-open");
    lbInfo = null;
  }

  function stepLightbox(delta) {
    if (!lbInfo) return;
    lbIndex = (lbIndex + delta + lbInfo.photos.length) % lbInfo.photos.length;
    renderLightbox();
  }

  /* ---------- 5. 事件 ---------- */
  function activateFromEvent(event) {
    var trigger = event.target.closest ? event.target.closest("[data-key]") : null;
    if (!trigger) return false;
    var key = trigger.getAttribute("data-key");
    if (!byName[key]) return false;
    setActive(key);
    return true;
  }

  svg.addEventListener("click", function (event) {
    activateFromEvent(event);
  });
  svg.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (activateFromEvent(event)) event.preventDefault();
  });
  labelLayer.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (activateFromEvent(event)) event.preventDefault();
  });

  lbClose.addEventListener("click", closeLightbox);
  lbPrev.addEventListener("click", function () { stepLightbox(-1); });
  lbNext.addEventListener("click", function () { stepLightbox(1); });
  lightbox.addEventListener("click", function (event) {
    if (event.target === lightbox) closeLightbox();
  });
  document.addEventListener("keydown", function (event) {
    if (lightbox.hidden) return;
    if (event.key === "Escape") closeLightbox();
    else if (event.key === "ArrowLeft") stepLightbox(-1);
    else if (event.key === "ArrowRight") stepLightbox(1);
  });

  /* 手机上地图比屏幕宽、可以横向滑动；默认先滑到华东一带，让标蓝的省份露出来 */
  var shell = root.querySelector(".tm-map-shell");

  /* ---------- 6. 悬停气泡 ---------- */
  if (shell) {
    var tip = makeEl("div", "tm-tip");
    tip.setAttribute("role", "tooltip");
    shell.appendChild(tip);

    var tipKey = "";
    function hideTip() {
      tip.classList.remove("is-visible");
      tipKey = "";
    }

    svg.addEventListener("pointermove", function (event) {
      if (event.pointerType === "touch") return;
      var trigger = event.target.closest ? event.target.closest("[data-key], [data-prov]") : null;
      var key = trigger
        ? (trigger.getAttribute("data-key") || trigger.getAttribute("data-prov"))
        : "";
      if (!key) { hideTip(); return; }
      if (key !== tipKey) {
        tipKey = key;
        tip.textContent = key;
      }
      var rect = shell.getBoundingClientRect();
      var x = event.clientX - rect.left;
      var y = event.clientY - rect.top;
      /* 贴边时不把气泡挤出地图卡片 */
      var half = tip.offsetWidth / 2;
      var minX = half + 6;
      var maxX = shell.clientWidth - half - 6;
      if (minX > maxX) x = shell.clientWidth / 2;
      else if (x < minX) x = minX;
      else if (x > maxX) x = maxX;
      tip.style.left = x + "px";
      tip.style.top = y + "px";
      tip.classList.toggle("is-below", y < 48);
      tip.classList.add("is-visible");
    });
    svg.addEventListener("pointerleave", hideTip);
    shell.addEventListener("scroll", hideTip);
  }

  function showVisitedArea() {
    if (!shell) return;
    if (shell.scrollWidth > shell.clientWidth + 10) {
      shell.scrollLeft = (shell.scrollWidth - shell.clientWidth) * 0.8;
    }
  }

  setActive(activeName);
  showVisitedArea();
})();
