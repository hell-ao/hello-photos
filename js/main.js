/* ============================================================
 * 渲染与交互逻辑（一般不用改；换照片 / 标签请编辑 js/data.js）
 * ============================================================ */
(function () {
  function uniq(arr) { return arr.filter(function (v, i) { return arr.indexOf(v) === i; }); }

  /* ---------- 兼容扫描脚本输出 / 旧数据格式 ---------- */
  function normalizeMedia(m) {
    var type = m.type;
    if (type === "image") type = /\.(mp4|mov|webm|m4v)$/i.test(m.src) ? "video" : "img";
    if (type !== "video") type = "img";
    return { type: type, src: m.src };
  }
  function normalizeItem(it) {
    var chips = it.chips || [], cats = it.cats || [];
    if (it.feats) {
      chips = []; cats = [];
      (it.feats || []).forEach(function (f) {
        var tag = (f || "").trim();
        if (!tag) return;
        if (/[！!]$/.test(tag)) cats.push(tag.replace(/[！!]$/g, "").trim());
        else chips.push(tag);
      });
    }
    return {
      code: it.code, city: it.city, district: it.district, map: it.map || "",
      title: it.title || "标题",
      chips: chips, cats: cats,
      media: (it.media || []).map(normalizeMedia)
    };
  }
  var PHOTOS = (window.PHOTOS || window.GROUPS || []).map(normalizeItem);

  /* 客服文案：优先 SERVICE；兼容旧 CONTACT.lines */
  var SERVICE = window.SERVICE || { desc: "", wechat: "", phone: "" };
  if (!window.SERVICE && window.CONTACT) {
    var clines = window.CONTACT.lines || [];
    function pick(re) { for (var i = 0; i < clines.length; i++) { var mm = clines[i].match(re); if (mm) return mm[1].trim(); } return ""; }
    SERVICE = { desc: clines[0] || "", wechat: pick(/微信[：:]\s*(.*)/), phone: pick(/电话[：:]\s*(.*)/) };
  }

  var cityPool = window.CITIES && window.CITIES.length ? window.CITIES : uniq(PHOTOS.map(function (p) { return p.city; }));
  var DEFAULT_CITY = cityPool.indexOf("成都市") >= 0 ? "成都市" : (cityPool[0] || "全部城市");
  var CITIES = ["全部城市"].concat(cityPool);

  /* 普通标签 → “特点”筛选；带感叹号标签（cats）→ 顶部类型 Tab */
  var CHIPS = uniq(PHOTOS.reduce(function (a, p) { return a.concat(p.chips || []); }, []));
  var CATS = uniq(PHOTOS.reduce(function (a, p) { return a.concat(p.cats || []); }, []));

  function regionsFor(city) {
    var pool = city === "全部城市" ? PHOTOS : PHOTOS.filter(function (p) { return p.city === city; });
    return ["全部区域"].concat(uniq(pool.map(function (p) { return p.district; })));
  }

  var state = { city: DEFAULT_CITY, region: "全部区域", features: [], cat: "全部类型" };
  var draft = { city: DEFAULT_CITY, region: "全部区域", features: [] };
  /* 每张卡片当前轮播到第几张（按 code 记录，重渲染不丢失） */
  var idx = {};

  var PALETTE = [
    ["#E8B4C8", "#7A5BE0"], ["#C9A24B", "#1F7A6D"], ["#F2C98A", "#E8879A"],
    ["#7FB3E8", "#3B7AE0"], ["#E8A0A0", "#C9A24B"], ["#9AA7B8", "#4E5A6E"],
    ["#B8C6E8", "#5B6FA8"], ["#D9C9A8", "#8A7A5E"]
  ];

  /* ---------- 页面骨架（密码通过后初始化） ---------- */
  function initAlbum() {
  var app = document.getElementById("app");
  app.innerHTML =
    '<header class="brand">' +
    '  <button class="service-btn" id="serviceBtn" type="button">联系客服</button>' +
    '  <button class="theme-btn" id="themeBtn" title="切换主题" aria-label="切换主题">' +
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>' +
    '  </button>' +
    '  <h1>😃</h1><div class="en">HELLO</div>' +
    '</header>' +

    '<section class="filter-bar"><div class="filter-inner">' +
    '  <button class="filter-item" id="openCity"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg><span id="cityLabel">' + DEFAULT_CITY + '</span><span class="caret">▼</span></button>' +
    '  <button class="filter-item" id="openRegion"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/></svg><span id="regionLabel">区域</span><span class="caret">▼</span></button>' +
    '  <button class="filter-item" id="openFeature"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"/></svg><span id="featureLabel">特点</span><span class="caret">▼</span></button>' +
    '  <button class="filter-search" id="applyBtn" title="搜索"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></button>' +
    '  <button class="filter-clear" id="clearBtn">清除筛选</button>' +
    '</div></section>' +

    '<nav class="tabs" id="tabs">' +
    '  <button class="tab active" type="button">全部类型</button>' +
    CATS.map(function (c) { return '<button class="tab" type="button">' + c + '</button>'; }).join("") +
    '</nav>' +

    '<main class="grid" id="grid"></main>' +

    /* 城市 */
    '<div class="overlay" id="sheetCity"><div class="sheet"><div class="handle"></div>' +
    '  <div class="sheet-head"><h3>选择城市</h3><button class="sheet-close" data-close="sheetCity" type="button">×</button></div>' +
    '  <div class="search-box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input id="citySearch" placeholder="搜索"></div>' +
    '  <div class="sheet-list" id="cityList"></div></div></div>' +

    /* 区域 */
    '<div class="overlay" id="sheetRegion"><div class="sheet"><div class="handle"></div>' +
    '  <div class="sheet-head"><h3>区域</h3><button class="sheet-close" data-close="sheetRegion" type="button">×</button></div>' +
    '  <div class="search-box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input id="regionSearch" placeholder="搜索"></div>' +
    '  <div class="sheet-list" id="regionList"></div></div></div>' +

    /* 特点 */
    '<div class="overlay" id="sheetFeature"><div class="sheet"><div class="handle"></div>' +
    '  <div class="sheet-head"><h3>特点</h3><button class="sheet-close" data-close="sheetFeature" type="button">×</button></div>' +
    '  <div class="feature-grid" id="featureGrid"></div>' +
    '  <div class="sheet-actions"><button class="btn btn-outline" id="featReset" type="button">重置</button><button class="btn btn-gold" id="featOk" type="button">确定</button></div>' +
    '</div></div>' +

    /* 联系客服 */
    '<div class="overlay" id="sheetService"><div class="sheet sheet-service"><div class="handle"></div>' +
    '  <div class="sheet-head"><h3>联系客服</h3><button class="sheet-close" data-close="sheetService" type="button">×</button></div>' +
    '  <div class="service-body">' +
    '    <p class="service-desc"></p>' +
    '    <p class="service-line">微信：<span class="service-val"></span></p>' +
    '    <p class="service-line">QQ：<span class="service-val"></span></p>' +
    '  </div></div></div>';

  /* ===== 图片放大预览层（追加到 body，不随 grid 重渲染） ===== */
  var lb = document.createElement("div");
  lb.className = "lightbox";
  lb.id = "lightbox";
  lb.setAttribute("aria-hidden", "true");
  lb.innerHTML =
    '<button class="lb-close" id="lbClose" type="button" aria-label="关闭">×</button>' +
    '<div class="lb-stage" id="lbStage">' +
    '  <button class="lb-btn prev" id="lbPrev" type="button" aria-label="上一张">' +
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' +
    '  </button>' +
    '  <div id="lbMedia"></div>' +
    '  <button class="lb-btn next" id="lbNext" type="button" aria-label="下一张">' +
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>' +
    '  </button>' +
    '</div>' +
    '<div class="lb-count" id="lbCount"></div>';
  document.body.appendChild(lb);

  var viewer = { list: [], pos: 0, code: "" };

  function $(id) { return document.getElementById(id); }

  function phStyle(i) {
    var c = PALETTE[i % PALETTE.length];
    return "background:linear-gradient(160deg," + c[0] + "," + c[1] + ")";
  }

  function filtered() {
    return PHOTOS.filter(function (it) {
      if (state.city !== "全部城市" && it.city !== state.city) return false;
      if (state.region !== "全部区域" && it.district !== state.region) return false;
      if (state.features.length && !state.features.some(function (f) { return (it.chips || []).indexOf(f) >= 0; })) return false;
      if (state.cat !== "全部类型" && (it.cats || []).indexOf(state.cat) < 0) return false;
      return true;
    });
  }

  function mediaWrap(it, i) {
    var list = it.media || [];
    var k = idx[it.code] || 0;
    if (!list.length) return "";
    if (k >= list.length) k = 0;
    var m = list[k];
    if (!m || !m.src) return "";
    if (m.type === "video") {
      return '<video class="media" src="' + m.src + '" controls loop muted playsinline></video>';
    }
    return '<img class="media" src="' + m.src + '" alt="' + it.title + '" onerror="this.style.display=\'none\'">';
  }

  function dotsHTML(it) {
    var n = (it.media || []).length;
    if (n <= 1) return "";
    var k = idx[it.code] || 0;
    var dots = "";
    for (var t = 0; t < n; t++) {
      dots += '<button class="page-dot ' + (t === k ? "on" : "") + '" type="button" data-code="' + it.code + '" data-i="' + t + '">' + (t + 1) + "</button>";
    }
    return '<span class="dots">' + dots + "</span>";
  }

  function districtHTML(it) {
    if (it.map) {
      return '<a class="district" href="' + it.map + '" target="_blank" rel="noopener noreferrer">' + it.district + "</a>";
    }
    return '<span class="district">' + it.district + "</span>";
  }

  function render() {
    var grid = $("grid");
    var list = filtered();
    if (!list.length) { grid.innerHTML = '<div class="empty">暂无符合条件的相册</div>'; return; }
    grid.innerHTML = list.map(function (it, i) {
      return '<article class="card">' +
        '<div class="cover" data-code="' + it.code + '">' +
        '  <div class="media-wrap">' + mediaWrap(it, i) + "</div>" +
        '  <div class="ph" style="' + phStyle(i) + '">PHOTO ' + String(i + 1).padStart(2, "0") + "</div>" +
        '  <span class="badge">精选</span><span class="tag-rose">推荐</span>' +
        "</div>" +
        '<div class="info">' +
        '  <div class="title">' + it.title + "</div>" +
        "  " + districtHTML(it) +
        '  <div class="chips">' + (it.chips || []).map(function (f) { return '<span class="chip">' + f + "</span>"; }).join("") + "</div>" +
        '  <div class="actions">' +
        '    <span class="code-pill">编号 ' + it.code + "</span>" +
        '    <span class="act spacer"></span>' + dotsHTML(it) +
        "  </div>" +
        "</div></article>";
    }).join("");
  }

  /* ---------- 图片放大预览逻辑 ---------- */
  function renderSlide() {
    var box = $("lbMedia");
    var m = viewer.list[viewer.pos];
    if (!m) { box.innerHTML = ""; return; }
    if (m.type === "video") {
      box.innerHTML = '<video class="lb-media video" src="' + m.src + '" controls autoplay muted loop playsinline></video>';
    } else {
      box.innerHTML = '<img class="lb-media" src="' + m.src + '" alt="放大预览" onerror="this.style.display=\'none\'">';
    }
    var multi = viewer.list.length > 1;
    $("lbPrev").classList.toggle("hide", !multi);
    $("lbNext").classList.toggle("hide", !multi);
    $("lbCount").textContent = multi ? (viewer.pos + 1) + " / " + viewer.list.length : "";
  }

  function openViewer(code, start) {
    var item = PHOTOS.filter(function (p) { return p.code === code; })[0];
    if (!item || !(item.media || []).length) return;
    viewer.list = item.media;
    viewer.code = code;
    viewer.pos = Math.min(Math.max(start || 0, 0), viewer.list.length - 1);
    renderSlide();
    lb.classList.add("show");
    lb.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeViewer() {
    lb.classList.remove("show");
    lb.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    var v = $("lbMedia").querySelector("video");
    if (v) v.pause();
  }

  function step(dir) {
    if (!viewer.list.length) return;
    viewer.pos = (viewer.pos + dir + viewer.list.length) % viewer.list.length;
    renderSlide();
  }

  $("lbClose").addEventListener("click", closeViewer);
  $("lbPrev").addEventListener("click", function () { step(-1); });
  $("lbNext").addEventListener("click", function () { step(1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) closeViewer(); });

  /* 触摸左右滑动切换 */
  var touchX = null;
  $("lbStage").addEventListener("touchstart", function (e) {
    if (e.touches && e.touches.length) touchX = e.touches[0].clientX;
  }, { passive: true });
  $("lbStage").addEventListener("touchend", function (e) {
    if (touchX === null) return;
    var dx = (e.changedTouches && e.changedTouches[0].clientX) - touchX;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    touchX = null;
  }, { passive: true });

  /* 键盘左右方向键切换 */
  document.addEventListener("keydown", function (e) {
    if (!lb.classList.contains("show")) return;
    if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "Escape") closeViewer();
  });

  /* ---------- 弹层开关 ---------- */
  function openSheet(id) { $(id).classList.add("show"); }
  function closeSheet(id) { $(id).classList.remove("show"); }
  document.querySelectorAll("[data-close]").forEach(function (b) {
    b.addEventListener("click", function () { closeSheet(b.dataset.close); });
  });
  document.querySelectorAll(".overlay").forEach(function (ov) {
    ov.addEventListener("click", function (e) { if (e.target === ov) ov.classList.remove("show"); });
  });

  /* ---------- 联系客服 ---------- */
  $("serviceBtn").addEventListener("click", function () {
    var body = document.querySelector("#sheetService .service-body");
    body.querySelector(".service-desc").textContent = SERVICE.desc || "";
    var vals = body.querySelectorAll(".service-val");
    vals[0].textContent = SERVICE.wechat || "";
    vals[1].textContent = SERVICE.phone || "";
    openSheet("sheetService");
  });

  /* ---------- 城市 ---------- */
  function renderCityList(kw) {
    kw = kw || "";
    var list = CITIES.filter(function (c) { return c.indexOf(kw) >= 0; });
    $("cityList").innerHTML = list.map(function (c) {
      return '<div class="pick-row ' + (draft.city === c ? "active" : "") + '" data-city="' + c + '"><span>' + c + "</span>" +
        '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg></div>';
    }).join("") || '<div class="empty">未找到城市</div>';
  }
  $("openCity").addEventListener("click", function () { draft.city = state.city; renderCityList(); openSheet("sheetCity"); });
  $("citySearch").addEventListener("input", function (e) { renderCityList(e.target.value.trim()); });
  $("cityList").addEventListener("click", function (e) {
    var row = e.target.closest(".pick-row"); if (!row) return;
    state.city = draft.city = row.dataset.city;
    var avail = regionsFor(state.city);
    if (avail.indexOf(state.region) < 0) {
      state.region = draft.region = "全部区域";
      $("regionLabel").textContent = "区域";
      $("openRegion").classList.remove("active");
    }
    $("cityLabel").textContent = state.city;
    closeSheet("sheetCity"); render();
  });

  /* ---------- 区域 ---------- */
  function renderRegionList(kw) {
    kw = kw || "";
    var list = regionsFor(draft.city).filter(function (r) { return r.indexOf(kw) >= 0; });
    $("regionList").innerHTML = list.map(function (r) {
      return '<div class="pick-row ' + (draft.region === r ? "active" : "") + '" data-region="' + r + '"><span>' + r + "</span>" +
        '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg></div>';
    }).join("") || '<div class="empty">未找到区域</div>';
  }
  $("openRegion").addEventListener("click", function () { draft.city = state.city; draft.region = state.region; renderRegionList(); openSheet("sheetRegion"); });
  $("regionSearch").addEventListener("input", function (e) { renderRegionList(e.target.value.trim()); });
  $("regionList").addEventListener("click", function (e) {
    var row = e.target.closest(".pick-row"); if (!row) return;
    state.region = draft.region = row.dataset.region;
    $("regionLabel").textContent = state.region === "全部区域" ? "区域" : state.region;
    $("openRegion").classList.toggle("active", state.region !== "全部区域");
    closeSheet("sheetRegion"); render();
  });

  /* ---------- 特点 ---------- */
  function renderFeatureGrid() {
    var all = draft.features.length === 0;
    $("featureGrid").innerHTML = '<button class="fchip all ' + (all ? "on" : "") + '" type="button" data-feat="__all">全部特点</button>' +
      CHIPS.map(function (f) { return '<button class="fchip ' + (draft.features.indexOf(f) >= 0 ? "on" : "") + '" type="button" data-feat="' + f + '">' + f + "</button>"; }).join("");
  }
  $("openFeature").addEventListener("click", function () { draft.features = state.features.slice(); renderFeatureGrid(); openSheet("sheetFeature"); });
  $("featureGrid").addEventListener("click", function (e) {
    var chip = e.target.closest(".fchip"); if (!chip) return;
    var f = chip.dataset.feat;
    if (f === "__all") { draft.features = []; }
    else {
      var i = draft.features.indexOf(f);
      if (i >= 0) draft.features.splice(i, 1); else draft.features.push(f);
    }
    renderFeatureGrid();
  });
  $("featReset").addEventListener("click", function () { draft.features = []; renderFeatureGrid(); });
  $("featOk").addEventListener("click", function () {
    state.features = draft.features.slice();
    $("featureLabel").textContent = state.features.length ? "特点(" + state.features.length + ")" : "特点";
    $("openFeature").classList.toggle("active", state.features.length > 0);
    closeSheet("sheetFeature"); render();
  });

  /* ---------- 卡片：轮播页码 + 封面点击放大 ---------- */
  $("grid").addEventListener("click", function (e) {
    var dot = e.target.closest(".page-dot");
    if (dot) {
      idx[dot.dataset.code] = parseInt(dot.dataset.i, 10);
      render();
      return;
    }
    var cover = e.target.closest(".cover");
    if (cover) {
      var code = cover.dataset.code;
      openViewer(code, idx[code] || 0);
    }
  });

  /* ---------- 搜索 / 清除 ---------- */
  $("applyBtn").addEventListener("click", render);
  $("clearBtn").addEventListener("click", function () {
    state.city = DEFAULT_CITY; state.region = "全部区域"; state.features = []; state.cat = "全部类型";
    draft.city = DEFAULT_CITY; draft.region = "全部区域"; draft.features = [];
    $("cityLabel").textContent = DEFAULT_CITY;
    $("regionLabel").textContent = "区域";
    $("featureLabel").textContent = "特点";
    $("openRegion").classList.remove("active");
    $("openFeature").classList.remove("active");
    document.querySelectorAll(".tab").forEach(function (t) { t.classList.toggle("active", t.textContent === "全部类型"); });
    render();
  });

  /* ---------- 类型 Tab（cats） ---------- */
  $("tabs").addEventListener("click", function (e) {
    var t = e.target.closest(".tab"); if (!t) return;
    document.querySelectorAll(".tab").forEach(function (x) { x.classList.remove("active"); });
    t.classList.add("active");
    state.cat = t.textContent;
    render();
  });

  /* ---------- 主题 ---------- */
  function initTheme() {
    var p = "auto";
    try { p = localStorage.getItem("mj.t") || "auto"; } catch (e) {}
    var d = p === "dark" || (p === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-t", d ? "dark" : "light");
  }
  initTheme();
  $("themeBtn").addEventListener("click", function () {
    var root = document.documentElement;
    var cur = root.getAttribute("data-t") === "dark" ? "light" : "dark";
    root.setAttribute("data-t", cur);
    try { localStorage.setItem("mj.t", cur); } catch (e) {}
  });

  render();
  }

  /* ---------- 密码登录门 ---------- */
  var PWD = window.PASSWORD || "123456";
  function gateUnlocked() { try { return sessionStorage.getItem("album_unlocked") === "1"; } catch (e) { return false; } }

  function showGate() {
    var gate = document.createElement("div");
    gate.className = "gate";
    gate.innerHTML =
      '<div class="gate-card">' +
      '  <div class="gate-title"><span class="lock-ico">🔒</span><span>😃·相册</span></div>' +
      '  <input class="gate-input" id="pwdInput" type="password" placeholder="请输入密码" autocomplete="off">' +
      '  <div class="gate-error" id="pwdErr"></div>' +
      '  <button class="gate-btn" id="pwdBtn" type="button">进入</button>' +
      '</div>';
    document.body.appendChild(gate);
    document.body.classList.add("locked");

    var input = gate.querySelector("#pwdInput");
    var err = gate.querySelector("#pwdErr");
    var btn = gate.querySelector("#pwdBtn");
    var card = gate.querySelector(".gate-card");

    function tryEnter() {
      if (input.value.trim() === PWD) {
        try { sessionStorage.setItem("album_unlocked", "1"); } catch (e) {}
        gate.remove();
        document.body.classList.remove("locked");
        initAlbum();
      } else {
        err.textContent = "密码错误，请重试";
        input.classList.add("err");
        card.classList.add("shake");
        setTimeout(function () { card.classList.remove("shake"); }, 350);
        input.focus();
      }
    }
    btn.addEventListener("click", tryEnter);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") tryEnter(); });
    input.focus();
  }

  if (gateUnlocked()) { initAlbum(); } else { showGate(); }
})();
//（注：内容由AI生成）
