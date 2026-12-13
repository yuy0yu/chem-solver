/* notes.js —— 学习笔记 / 错题本 / 历史记录（纯前端、零依赖、可离线）
 *
 * 为什么单独抽一个文件：
 *   这三个功能只跟「学生自己的记录」有关，与解析、配平、三维渲染完全解耦。
 *   独立成文件后，老师可以不加载它（页面照旧可用），也可以把它整段摘走给别的页面用。
 *
 * 为什么不用框架 / 不用 import：
 *   项目是双击 index.html 就能跑的纯前端包，file:// 下 import 与 fetch 都会失败，
 *   所以这里只有 IIFE + window.HWNotes，样式用 <style> 自注入，存储用 localStorage。
 *
 * 入口全部包了 try/catch：笔记模块属于「锦上添花」的功能，
 * 任何情况下都不允许它把整页搞白屏 —— 出错就只在 UI 里显示一行红字。
 *
 * v2（本次增强）：
 *   - 数据结构升级：createdAt/updatedAt/title/category/knowledgePoints/summary/payloadRef 等，
 *     旧数据（只有 ts/note/pinned 等）加载时自动迁移，不白屏。
 *   - 新 API：add/get/list(opts)/toggleStar/updateTags/exportJSON/importJSON/clear/summarize/onReview，
 *     旧 API（addFromResult/togglePin/update/exportJson/...）全部保留并转调新方法。
 *   - 去重：同一 question（去首尾空格）只保留一条，再 add 时 updatedAt 刷新、reviewCount+1。
 *   - 容量：上限 500 条；解析失败回退空数组并显示黄条提示。
 *   - UI：搜索、类别/排序筛选、JSON 导入导出、清空、星标、查看/复习、编辑标签，
 *     保留历史记录与 14 天条形图（折叠区）。
 */
(function () {
  "use strict";

  // ---------------- 常量 ----------------
  var ROOT_ID = "notesRoot";
  var K_NOTES = "hw_notes_v1";       // 笔记
  var K_HIST = "hw_notes_hist_v1";   // 历史记录
  var HIST_MAX = 30;                 // 历史只留最近 30 条，否则 localStorage 很快撑满
  var CHART_DAYS = 371;              // 贡献热力图：近 53 周（含本周），与 GitHub 的年度格子一致
  var NOTES_MAX = 500;               // 笔记容量上限：超限必须提示，不能静默失败
  var SCHEMA_VERSION = 2;            // 导出/导入的备份格式版本
  var STYLE_ID = "notes-style";

  // ---------------- 通用小工具 ----------------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function msgOf(e) { return (e && e.message) ? String(e.message) : String(e); }
  // 深拷贝：对外返回副本，避免调用方直接改到内部数组（localStorage 里的数据就跟着脏了）
  function clone(o) {
    try { return o == null ? o : JSON.parse(JSON.stringify(o)); } catch (e) { return null; }
  }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }

  function fmtTime(ts) {
    var d = new Date(isNum(ts) ? ts : Date.now());
    if (isNaN(d.getTime())) return "—";
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function fmtShort(ts) {
    var d = new Date(isNum(ts) ? ts : Date.now());
    if (isNaN(d.getTime())) return "—";
    return pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  // 按本地时区切天：用 toISOString 会按 UTC 切，晚上 8 点以后的学生记录会跳到第二天
  function dayKey(ts) {
    var d = new Date(isNum(ts) ? ts : Date.now());
    if (isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function stamp() {
    var d = new Date();
    return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "-" + pad2(d.getHours()) + pad2(d.getMinutes());
  }
  // 按字符切而不是按字节切：中文一个字算一个，截断位置才不会出现半个字
  function cut(s, n) {
    var str = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
    if (str.length <= n) return str;
    return str.slice(0, n) + "…";
  }
  function arrOfStr(v) {
    if (!v) return [];
    var list = Object.prototype.toString.call(v) === "[object Array]" ? v : [v];
    var out = [], seen = {}, i, s;
    for (i = 0; i < list.length; i++) {
      s = String(list[i] == null ? "" : list[i]).replace(/\s+/g, " ").trim();
      if (!s || seen[s]) continue;
      seen[s] = 1;
      out.push(s);
    }
    return out;
  }
  function splitTags(s) {
    // 中英文逗号、顿号、分号都当分隔符：学生输入习惯不统一，硬要求英文逗号太苛刻
    return arrOfStr(String(s == null ? "" : s).split(/[,，、;；]/));
  }
  function byId(id) {
    try { return document.getElementById(id); } catch (e) { return null; }
  }
  function trim(s) { return String(s == null ? "" : s).trim(); }
  function oneLine(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function lastOf(v) {
    if (v == null) return "";
    var a = Object.prototype.toString.call(v) === "[object Array]" ? v : [v];
    for (var i = a.length - 1; i >= 0; i--) {
      var s = oneLine(a[i]);
      if (s) return s;
    }
    return "";
  }
  function firstText(obj, keys) {
    if (!obj || typeof obj !== "object") return "";
    for (var i = 0; i < keys.length; i++) {
      if (obj[keys[i]] != null && oneLine(obj[keys[i]])) return oneLine(obj[keys[i]]);
    }
    return "";
  }

  // ---------------- 存储层 ----------------
  /* 部分浏览器（隐私模式、企业策略、某些安卓 WebView）在 file:// 下访问 localStorage
   * 会直接抛 SecurityError。启动时做一次「写-读-删」探测，把结论固化成 persistent，
   * 之后所有读写只看这个标志，不必到处再判断「到底能不能存」。
   */
  var persistent = (function () {
    try {
      var k = "__hw_notes_probe__";
      window.localStorage.setItem(k, "1");
      var v = window.localStorage.getItem(k);
      window.localStorage.removeItem(k);
      return v === "1";
    } catch (e) {
      return false;
    }
  })();

  var notes = [];   // 当前笔记全集
  var hist = [];    // 历史记录（最新在前）
  var lastError = "";
  /* 每次 setError 都自增：交互开始时记下序号，结束时序号没变说明这次操作
   * 没有自己报错，才允许把上一次留下的红字擦掉。这样「用户点了一下就恢复干净」
   * 和「本操作确实失败要一直显示」两件事不会互相踩。 */
  var errSeq = 0;
  var dataWarn = "";  // 数据层黄条：损坏重置 / 容量已满等（区别于操作红字）

  function setError(msg) {
    errSeq++;
    lastError = msg ? String(msg) : "";
    if (lastError) {
      try { if (window.console && console.error) console.error("[HWNotes] " + lastError); } catch (e) {}
    }
    paintError();
  }

  /* 只负责把 lastError 画到 DOM：重绘时用，不动 errSeq，
   * 否则一次 renderAll 就会被当成「又出了一次错」。 */
  function paintError() {
    try {
      var el = byId("notesErr");
      if (el) {
        el.textContent = lastError ? "⚠ " + lastError : "";
        el.hidden = !lastError;
      }
    } catch (e) { /* 连提示都写不进去就只剩 console 了，不能因此再抛 */ }
  }

  /* 只在「这次操作完全成功」时调用，避免把上一次的旧错误一直挂在页面上 */
  function clearErrorIfStale(seqAtStart) {
    if (errSeq === seqAtStart && lastError) setError("");
  }

  function setDataWarn(msg) {
    dataWarn = msg ? String(msg) : "";
    try {
      var el = byId("notesWarn");
      if (el) renderBanner();
    } catch (e) {}
  }

  function readStore(key) {
    if (!persistent) return [];
    var raw = null;
    try { raw = window.localStorage.getItem(key); } catch (e) { return []; }
    if (!raw) return [];
    var v;
    try {
      v = JSON.parse(raw);
    } catch (e) {
      // 存进去的东西坏了（旧版本格式 / 手工改过）：宁可当空处理，也不要让页面卡死
      if (key === K_NOTES) setDataWarn("本地笔记数据损坏，已重置为空");
      else setError("本地记录解析失败，已按空记录处理；下一次保存会覆盖它。");
      return [];
    }
    if (Object.prototype.toString.call(v) !== "[object Array]") {
      if (key === K_NOTES) setDataWarn("本地笔记数据损坏，已重置为空");
      return [];
    }
    return v;
  }

  function writeStore(key, value) {
    if (!persistent) return false;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      // 配额满（QuotaExceeded）时立刻降级为内存存储：本次会话还能继续用，
      // 但不能假装存住了 —— 后面的横幅会一直提示会丢。
      persistent = false;
      setError("本地存储写入失败（" + msgOf(e) + "），已切换为临时存储，关闭页面后记录会丢失。");
      return false;
    }
  }
  function persistNotes() { return writeStore(K_NOTES, notes); }
  function persistHist() { return writeStore(K_HIST, hist); }

  function loadStore() {
    try {
      var rawNotes = readStore(K_NOTES), i, n, list = [];
      for (i = 0; i < rawNotes.length; i++) {
        n = migrate(rawNotes[i]);
        if (n) list.push(n);
      }
      notes = dedupe(list);
      var rawHist = readStore(K_HIST);
      hist = [];
      for (i = 0; i < rawHist.length && hist.length < HIST_MAX; i++) {
        var h = rawHist[i];
        if (!h || typeof h !== "object") continue;
        var q = String(h.q == null ? "" : h.q).trim();
        if (!q) continue;
        hist.push({
          ts: isNum(Number(h.ts)) ? Number(h.ts) : Date.now(),
          q: q,
          model: String(h.model == null ? "" : h.model),
          equation: String(h.equation == null ? "" : h.equation),
          matchLevel: String(h.matchLevel == null ? "" : h.matchLevel),
          verifyPassed: !!h.verifyPassed,
          mode: String(h.mode == null ? "" : h.mode)
        });
      }
    } catch (e) {
      setError("读取本地记录失败（" + msgOf(e) + "），本次以空记录启动。");
      notes = [];
      hist = [];
    }
  }

  // ---------------- 数据模型 ----------------
  // 自增序号：同一毫秒内连续建两条笔记时，id 也必须能分出先后
  var idSeq = 0;
  function newId() {
    // 时间戳 + 自增序号（定长 4 位 36 进制）：
    // 排序在 updatedAt 相同时按 id 字典序兜底，若尾巴是随机串，
    // 同一毫秒建的两条笔记顺序就是随机的（实测「一键复习」用例偶发失败）。
    idSeq = (idSeq + 1) % 1679616;
    return "n" + Date.now().toString(36) + ("000" + idSeq.toString(36)).slice(-4);
  }

  var LEVELS = { exact: "精确匹配", near: "近似匹配", none: "未匹配", ai: "AI 识别" };
  function levelLabel(v) { return LEVELS[v] || (v ? String(v) : "—"); }
  function levelOf(v) { return Object.prototype.hasOwnProperty.call(LEVELS, v) ? v : (v ? String(v) : "none"); }

  var CATS = { redox: "氧化还原", flow: "化工流程", organic: "有机化学" };
  function catOf(v) {
    var s = String(v == null ? "" : v);
    if (s === "flow" || s === "化工流程") return "flow";
    if (s === "organic" || s === "有机化学") return "organic";
    if (s === "redox" || s === "氧化还原") return "redox";
    return "";
  }
  function catLabel(v) { return CATS[v] || (v ? String(v) : "其他"); }

  /* 推断题目类型：flow/organic 关键词优先，否则默认 redox。 */
  function inferCategory(src, question) {
    var d = src || {};
    if (d.type === "flow" || d.flow) return "flow";
    if (d.type === "organic" || d.organic) return "organic";
    var c = catOf(d.category || (d.payload && d.payload.category));
    if (c) return c;
    var hay = oneLine(question || (d.parse && d.parse.raw_question));
    if (/流程|化工|工艺|合成氨|接触法制|冶炼|精馏|萃取/.test(hay)) return "flow";
    if (/有机|聚合|加聚|缩聚|酯化|取代反应|加成反应|高分子/.test(hay)) return "organic";
    return "redox";
  }

  /* 诊断对象里只有 weak_points / error_types / evidence / suggestion 是有用的；
   * 原样整块存进 localStorage 会让每条记录膨胀好几 KB，30 条就把配额吃掉了。 */
  function trimDiagnosis(diag) {
    if (!diag || typeof diag !== "object") return null;
    var out = {
      weak_points: arrOfStr(diag.weak_points || diag.weakPoints),
      suggestion: String(diag.suggestion == null ? "" : oneLine(diag.suggestion))
    };
    if (diag.error_types) out.error_types = arrOfStr(diag.error_types);
    if (diag.evidence) out.evidence = arrOfStr(diag.evidence);
    return out;
  }

  /* 把解析结果里的 payload 压成精简引用卡：保存「答案/错点/产物」的可读摘要，
   * 但不把整棵仪器/三维数据塞进 localStorage。 */
  function buildPayloadRef(src, question, category) {
    var d = src || {};
    var p = (d.payload && typeof d.payload === "object") ? d.payload : {};
    var flow = (d.flow && typeof d.flow === "object") ? d.flow : {};
    var organic = (d.organic && typeof d.organic === "object") ? d.organic : {};
    var branch = category === "flow" ? flow : (category === "organic" ? organic : p);
    var answer = firstText(p, ["answer", "equation", "result"]) ||
      firstText(branch, ["equation", "polymer", "brief", "name", "answer"]);
    var wrongPoints = arrOfStr(
      (d.diagnosis && (d.diagnosis.weak_points || d.diagnosis.weakPoints)) ||
      (branch.mistakes) || (branch.wrongPoints) || p.wrongPoints
    );
    var reactionId = firstText(d, ["reactionId"]) || firstText(p, ["reactionId"]) ||
      firstText(d.parse, ["reaction_id"]) || firstText(branch, ["reactionId", "id"]);
    return {
      question: oneLine(question || (d.parse && d.parse.raw_question) || ""),
      answer: oneLine(answer),
      wrongPoints: wrongPoints.slice(0, 8),
      type: category,
      reactionId: reactionId
    };
  }

  /* 收集知识点：parse.knowledge_points / payload / flow.knowledge / organic.knowledge /
   * payloadRef.wrongPoints 全部并入，去空去重，上限 12 条。 */
  function collectKPs(src, category) {
    var d = src || {};
    var candidates = [];
    if (d.knowledgePoints) candidates = candidates.concat(arrOfStr(d.knowledgePoints));
    var parse = d.parse || {};
    if (parse.knowledge_points) candidates = candidates.concat(arrOfStr(parse.knowledge_points));
    if (parse.knowledge) candidates = candidates.concat(arrOfStr(parse.knowledge));
    var p = d.payload || {};
    if (p.knowledge_points) candidates = candidates.concat(arrOfStr(p.knowledge_points));
    if (p.knowledge) candidates = candidates.concat(arrOfStr(p.knowledge));
    var branch = category === "flow" ? (d.flow || {}) : (category === "organic" ? (d.organic || {}) : {});
    if (branch.knowledge) candidates = candidates.concat(arrOfStr(branch.knowledge));
    if (branch.knowledge_points) candidates = candidates.concat(arrOfStr(branch.knowledge_points));
    var out = [], seen = {};
    for (var i = 0; i < candidates.length; i++) {
      var k = oneLine(candidates[i]);
      if (!k || seen[k]) continue;
      seen[k] = 1;
      out.push(k);
      if (out.length >= 12) break;
    }
    return out;
  }

  function firstParagraph(s) {
    var str = String(s == null ? "" : s).replace(/\r\n/g, "\n");
    var parts = str.split(/\n+/);
    for (var i = 0; i < parts.length; i++) {
      var line = oneLine(parts[i]);
      if (line) return line;
    }
    return "";
  }

  /* summarize(parseResult) —— 纯规则摘要，不调大模型。
   * 输入可能是 redox / flow / organic 三种分析结果，也可能什么都不传；
   * 无字段时给合理默认值，绝不返回空串或抛错。 */
  function summarize(parseResult) {
    try {
      var d = parseResult && typeof parseResult === "object" ? parseResult : {};
      var parse = (d.parse && typeof d.parse === "object") ? d.parse : {};
      var payload = (d.payload && typeof d.payload === "object") ? d.payload : {};
      var flow = (d.flow && typeof d.flow === "object") ? d.flow : {};
      var organic = (d.organic && typeof d.organic === "object") ? d.organic : {};
      var diag = (d.diagnosis && typeof d.diagnosis === "object") ? d.diagnosis : {};
      var category = inferCategory(d, parse.raw_question);

      var question = oneLine(parse.raw_question || d.question || payload.question || flow.name || organic.name);
      var model = oneLine(parse.model || payload.model || flow.name || organic.name);
      var typeWords = category === "flow" ? "化工流程" :
        (category === "organic" ? "有机化学" : "氧化还原/置换反应");
      /* 摘要只写"一句话"：类型 · 核心反应 · 关键考点。
       * 原来这段是把 类型/反应/知识点/易错点/现象/建议 六段用分号串成一个 160 字长句，
       * 而其中知识点、易错点、现象在页面上本来就各有一行，等于同一件事说两遍。
       * 细节留在各自字段里，摘要回归"一眼看懂这是什么题"。 */
      var parts = [];
      parts.push(typeWords);

      var eq = oneLine(payload.equation || flow.equation || organic.equation);
      if (eq) parts.push(cut(eq, 34));

      var kps = collectKPs(d, category);
      // 氧化还原若知识点字段为空，按学科常识补一组默认考点
      if (!kps.length && category === "redox") kps = ["化合价", "电子转移守恒", "离子方程式"];
      if (!kps.length && category === "flow") kps = ["流程分析", "物质转化", "实验操作"];
      if (!kps.length && category === "organic") kps = ["官能团识别", "反应类型", "产物推断"];
      if (kps.length) parts.push(kps.slice(0, 2).join("、"));

      var txt = parts.join(" · ");
      // 卡片里只显示一行，所以硬性截到 46 字以内
      if (txt.length > 46) txt = txt.slice(0, 45) + "…";
      return txt || (model ? model : "已收录本题");
    } catch (e) {
      return "「本题暂无可用解析信息，建议补充题目后重新分析。」";
    }
  }

  /* 把「存储里的旧对象 / 外部传入的新 entry」统一升级成 v2 结构。
   * 保守迁移：旧字段一律保留，新字段从旧字段推导，缺什么补什么，绝不抛错。 */
  function migrate(raw) {
    if (!raw || typeof raw !== "object") return null;
    var now = Date.now();
    var ts = Number(raw.ts);
    if (!isFinite(ts) || ts <= 0) ts = now;
    var created = Number(raw.createdAt);
    if (!isFinite(created) || created <= 0) created = ts;

    var question = oneLine(raw.question);
    var category = catOf(raw.category) || inferCategory(raw, question);
    var note = String(raw.note == null ? "" : raw.note);
    var summary = String(raw.summary == null ? "" : oneLine(raw.summary));
    if (!summary) summary = note ? firstParagraph(note) : ""; // 旧 note → summary（若空）

    var kps = arrOfStr(raw.knowledgePoints);
    if (!kps.length) kps = arrOfStr(raw.weakPoints); // 旧数据没有知识点字段时借薄弱点占位

    var ref = (raw.payloadRef && typeof raw.payloadRef === "object") ? raw.payloadRef : {};
    var payloadRef = {
      question: oneLine(ref.question || question),
      answer: oneLine(ref.answer || raw.equation),
      wrongPoints: arrOfStr(ref.wrongPoints),
      type: catOf(ref.type) || category,
      reactionId: oneLine(ref.reactionId || raw.reactionId)
    };

    var updated = Number(raw.updatedAt);
    if (!isFinite(updated) || updated <= 0) updated = created;
    var review = Number(raw.reviewCount);
    if (!isFinite(review) || review < 0) review = 0;

    return {
      id: raw.id ? String(raw.id) : newId(),
      createdAt: created,
      updatedAt: updated,
      question: question,
      title: oneLine(raw.title) || cut(question, 40),
      category: category,
      reactionId: oneLine(raw.reactionId) || payloadRef.reactionId,
      knowledgePoints: kps,
      summary: summary,
      payloadRef: payloadRef,
      tags: arrOfStr(raw.tags),
      starred: raw.starred === undefined ? !!raw.pinned : !!raw.starred, // 旧 pinned → starred
      reviewCount: Math.floor(review),
      lastReviewedAt: raw.lastReviewedAt == null ? null : (isNum(Number(raw.lastReviewedAt)) ? Number(raw.lastReviewedAt) : null),

      // ↓ 旧字段保留，兼容既有调用方 / 旧导出文件
      ts: created,                                  // 旧 ts → createdAt
      model: String(raw.model == null ? "" : raw.model),
      equation: String(raw.equation == null ? "" : raw.equation),
      verifyPassed: !!raw.verifyPassed,
      matchLevel: levelOf(raw.matchLevel),
      mode: String(raw.mode == null ? "" : raw.mode),
      weakPoints: arrOfStr(raw.weakPoints),
      suggestion: String(raw.suggestion == null ? "" : raw.suggestion),
      note: note,
      pinned: raw.pinned === undefined ? !!(raw.starred) : !!raw.pinned,
      wrong: !!raw.wrong,
      diagnosis: raw.diagnosis && typeof raw.diagnosis === "object" ? clone(raw.diagnosis) : null
    };
  }

  /* 把解析结果 d 映射成「待迁移」的笔记草稿；随后统一走 migrate 补全字段。 */
  function noteFromResult(d) {
    var src = d || (typeof window !== "undefined" ? window.CUR : null) || {};
    var parse = (src.parse && typeof src.parse === "object") ? src.parse : {};
    var payload = (src.payload && typeof src.payload === "object") ? src.payload : {};
    var verify = (src.verify && typeof src.verify === "object") ? src.verify : (payload.verify || {});
    var diag = (src.diagnosis && typeof src.diagnosis === "object") ? src.diagnosis : {};
    var weak = arrOfStr(diag.weak_points || diag.weakPoints);
    var question = oneLine(parse.raw_question || src.question || payload.question);
    var category = inferCategory(src, question);
    var now = Date.now();

    return {
      id: newId(),
      ts: now,
      createdAt: now,
      updatedAt: now,
      question: question,
      title: cut(question, 40),
      category: category,
      reactionId: firstText(src, ["reactionId"]) || firstText(parse, ["reaction_id"]),
      knowledgePoints: collectKPs(src, category),
      summary: summarize(src),
      payloadRef: buildPayloadRef(src, question, category),
      tags: weak.slice(0, 3), // 初始标签取薄弱点，学生不填也有东西可一键删
      starred: false,
      reviewCount: 0,
      lastReviewedAt: null,
      model: oneLine(parse.model),
      equation: oneLine(payload.equation),
      verifyPassed: !!verify.passed,
      matchLevel: levelOf(parse.match_level),
      mode: oneLine(src.mode),
      weakPoints: weak,
      suggestion: oneLine(diag.suggestion),
      note: "",
      pinned: false,
      wrong: false,
      diagnosis: trimDiagnosis(diag)
    };
  }

  function dedupe(list) {
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n) continue;
      var key = trim(n.question);
      if (key && seen.hasOwnProperty(key)) {
        // 同一题只留一条：后者视为一次复习，刷新时间并累计次数
        var prev = seen[key];
        prev.updatedAt = n.updatedAt > prev.updatedAt ? n.updatedAt : prev.updatedAt;
        prev.reviewCount = (Number(prev.reviewCount) || 0) + 1;
        if (n.starred) { prev.starred = true; prev.pinned = true; }
        if (n.tags && n.tags.length) {
          /* 合并标签：整体赋值，不要逐位写回。
           * 早先是 for 循环写前 12 个、再把 length 改成 Math.max(merged.length, 12)，
           * 只要合并结果比原数组短（原数组里有重复标签时就会），
           * 就会把 length 撑到 12 并留下 9 个 undefined —— 卡片上出现一排空标签 "#"，
           * 标签下拉里则冒出一条值为 "undefined" 的选项，这就是"题目标签异常"。 */
          prev.tags = arrOfStr((prev.tags || []).concat(n.tags)).slice(0, 12);
        }
        continue;
      }
      if (key) seen[key] = n;
      out.push(n);
    }
    return out;
  }

  // ---------------- 查询 / 变更 ----------------
  function sortNotes(arr, sortBy) {
    var mode = sortBy || "recent";
    // sort 是不稳定的旧实现，所以补一个 id 比较保证次序确定
    return arr.slice().sort(function (a, b) {
      if (mode === "starred") {
        if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      } else if (mode === "review") {
        var ra = Number(a.reviewCount) || 0, rb = Number(b.reviewCount) || 0;
        if (ra !== rb) return rb - ra;
      } else {
        // 默认 recent：收藏/置顶优先，再按更新时间倒序（兼容旧 pinned 排序）
        if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      }
      var ta = isNum(a.updatedAt) ? a.updatedAt : (Number(a.ts) || 0);
      var tb = isNum(b.updatedAt) ? b.updatedAt : (Number(b.ts) || 0);
      if (tb !== ta) return tb - ta;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
  }

  function matchesKeyword(n, kw) {
    if (!kw) return true;
    var hay = [n.question, n.title, n.model, n.note, n.summary, n.category,
      (n.knowledgePoints || []).join(" "), (n.tags || []).join(" "), n.equation,
      (n.payloadRef && n.payloadRef.answer) || ""].join("\n").toLowerCase();
    return hay.indexOf(kw) >= 0;
  }

  function list(opts) {
    var o = (opts && typeof opts === "object") ? opts : {};
    var kw = oneLine(o.keyword).toLowerCase();
    var category = catOf(o.category);
    var tag = oneLine(o.tag);
    var arr = notes;
    if (category) arr = arr.filter(function (n) { return n.category === category; });
    if (tag) arr = arr.filter(function (n) {
      return (n.tags || []).indexOf(tag) >= 0 || (n.knowledgePoints || []).indexOf(tag) >= 0;
    });
    if (o.starred !== undefined && o.starred !== null) {
      arr = arr.filter(function (n) { return !!n.starred === !!o.starred; });
    }
    if (kw) arr = arr.filter(function (n) { return matchesKeyword(n, kw); });
    var sortBy = o.sortBy === "review" || o.sortBy === "starred" ? o.sortBy : "recent";
    return sortNotes(arr, sortBy).map(clone).filter(Boolean);
  }
  function history() { return hist.map(clone).filter(Boolean); }

  function findNote(id) {
    var key = String(id == null ? "" : id);
    for (var i = 0; i < notes.length; i++) if (notes[i].id === key) return notes[i];
    return null;
  }

  function get(id) {
    var n = findNote(id);
    return n ? clone(n) : null;
  }

  /* 新增一条笔记。去重规则：同一 question（去首尾空格）视为同一条，
   * 更新 updatedAt 与 reviewCount+1，不重复堆积。容量 500 条，超出时明确提示。 */
  function add(entry) {
    var src = entry && typeof entry === "object" ? entry : {};
    var question = oneLine(src.question || (src.parse && src.parse.raw_question));
    if (!question) {
      setError("笔记缺少题目内容，无法保存");
      if (boundRoot) renderAll();
      return null;
    }
    for (var i = 0; i < notes.length; i++) {
      if (trim(notes[i].question) === trim(question)) {
        var old = notes[i];
        old.updatedAt = Date.now();
        old.reviewCount = (Number(old.reviewCount) || 0) + 1;
        old.lastReviewedAt = Date.now();
        // 补全新字段但不冲掉用户手写的 note/tags
        if (src.note && !old.note) old.note = String(src.note);
        var freshTags = arrOfStr(src.tags);
        if (freshTags.length && !(old.tags || []).length) old.tags = freshTags;
        if (!old.summary) old.summary = summarize(src);
        persistNotes();
        if (boundRoot) renderAll();
        return clone(old);
      }
    }
    if (notes.length >= NOTES_MAX) {
      var capMsg = "笔记已达 500 条，请导出后清理";
      setDataWarn(capMsg);
      setError(capMsg);
      if (boundRoot) renderAll();
      // 返回带 __hwError 标记的对象：guard 看到它时保留红字（而不是当成成功清掉），
      // 对外仍表现为「无新笔记」的 null 语义由 API 层还原。
      return { __hwError: capMsg };
    }
    if (dataWarn === "笔记已达 500 条，请导出后清理") setDataWarn("");

    var draft;
    if (src.parse || src.payload || src.diagnosis || src.flow || src.organic) {
      draft = noteFromResult(src);
    } else {
      // 纯手工 entry：至少含 question 即可，其余字段兜底
      var now = Date.now();
      draft = {
        id: newId(),
        ts: now, createdAt: now, updatedAt: now,
        question: question, title: cut(question, 40),
        category: catOf(src.category) || inferCategory(src, question),
        reactionId: oneLine(src.reactionId),
        knowledgePoints: arrOfStr(src.knowledgePoints),
        summary: oneLine(src.summary) || summarize(src),
        payloadRef: buildPayloadRef(src, question, catOf(src.category) || inferCategory(src, question)),
        tags: arrOfStr(src.tags),
        starred: !!(src.starred || src.pinned), pinned: !!(src.starred || src.pinned),
        reviewCount: 0, lastReviewedAt: null,
        model: oneLine(src.model), equation: oneLine(src.equation),
        verifyPassed: !!src.verifyPassed,
        matchLevel: levelOf(src.matchLevel),
        mode: oneLine(src.mode),
        weakPoints: arrOfStr(src.weakPoints),
        suggestion: oneLine(src.suggestion),
        note: String(src.note == null ? "" : src.note),
        wrong: !!src.wrong,
        diagnosis: trimDiagnosis(src.diagnosis)
      };
    }
    var note = migrate(draft);
    if (!note.summary) note.summary = summarize(src); // 自动补摘要，绝不空串
    notes.push(note);
    persistNotes();
    if (boundRoot) renderAll();
    return clone(note);
  }

  function remove(id) {
    var key = String(id == null ? "" : id);
    var before = notes.length;
    notes = notes.filter(function (n) { return n.id !== key; });
    var ok = notes.length !== before;
    if (ok) {
      persistNotes();
      if (notes.length < NOTES_MAX && dataWarn === "笔记已达 500 条，请导出后清理") setDataWarn("");
      if (boundRoot) renderAll();
    }
    return ok;
  }

  function toggleStar(id) {
    var n = findNote(id);
    if (!n) return null;
    n.starred = !n.starred;
    n.pinned = n.starred; // 双向同步旧 pinned
    n.updatedAt = Date.now();
    persistNotes();
    if (boundRoot) renderAll();
    return clone(n);
  }

  function updateTags(id, tags) {
    var n = findNote(id);
    if (!n) return null;
    n.tags = arrOfStr(tags);
    n.updatedAt = Date.now();
    persistNotes();
    if (boundRoot) renderAll();
    return clone(n);
  }

  function setWrong(id, val) {
    var n = findNote(id);
    if (!n) return null;
    n.wrong = val === undefined ? !n.wrong : !!val;
    n.updatedAt = Date.now();
    persistNotes();
    if (boundRoot) renderAll();
    return clone(n);
  }

  var PATCH_STR = { question: 1, model: 1, equation: 1, mode: 1, suggestion: 1, note: 1,
    title: 1, summary: 1, category: 1, reactionId: 1 };
  var PATCH_ARR = { weakPoints: 1, tags: 1, knowledgePoints: 1 };
  var PATCH_BOOL = { verifyPassed: 1, pinned: 1, wrong: 1, starred: 1 };

  /* update(id, patch) 只接受白名单字段：否则调用方一个笔误就能把 id/ts 改掉，
   * 进而出现「两条笔记同一个 id」这种难查的问题。 */
  function update(id, patch) {
    var n = findNote(id);
    if (!n || !patch || typeof patch !== "object") return null;
    var key;
    for (key in patch) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      if (PATCH_STR[key]) {
        n[key] = String(patch[key] == null ? "" : patch[key]);
      } else if (PATCH_ARR[key]) {
        n[key] = arrOfStr(patch[key]);
      } else if (PATCH_BOOL[key]) {
        n[key] = !!patch[key];
        if (key === "starred") n.pinned = n.starred;
        if (key === "pinned") n.starred = n.pinned;
      } else if (key === "category") {
        n.category = catOf(patch[key]) || n.category;
      } else if (key === "matchLevel") {
        n.matchLevel = levelOf(patch[key]);
      } else if (key === "diagnosis") {
        n.diagnosis = patch[key] && typeof patch[key] === "object" ? clone(patch[key]) : null;
      } else if (key === "payloadRef") {
        var r = patch[key] && typeof patch[key] === "object" ? patch[key] : {};
        n.payloadRef = {
          question: oneLine(r.question), answer: oneLine(r.answer),
          wrongPoints: arrOfStr(r.wrongPoints), type: catOf(r.type) || n.category,
          reactionId: oneLine(r.reactionId)
        };
      }
      // 其它键直接忽略，不做兜底写入
    }
    n.updatedAt = Date.now();
    if (!n.summary) n.summary = summarize(n);
    persistNotes();
    if (boundRoot) renderAll();
    return clone(n);
  }

  function addHistory(q, d) {
    var src = d || (typeof window !== "undefined" ? window.CUR : null) || {};
    var question = String(q == null
      ? ((src.parse && src.parse.raw_question) || "")
      : q).replace(/\s+/g, " ").trim();
    if (!question) return null;
    var verify = src.verify || (src.payload && src.payload.verify) || {};
    var entry = {
      ts: Date.now(),
      q: question,
      model: String((src.parse && src.parse.model) || ""),
      equation: String((src.payload && src.payload.equation) || ""),
      matchLevel: levelOf(src.parse && src.parse.match_level),
      verifyPassed: !!verify.passed,
      mode: String(src.mode || "")
    };
    // 去重：同一道题只留最新一条。学生反复点「开始解析」会把历史刷成同一条的复读机
    for (var i = hist.length - 1; i >= 0; i--) {
      if (hist[i].q === question) hist.splice(i, 1);
    }
    hist.unshift(entry);
    if (hist.length > HIST_MAX) hist.length = HIST_MAX;
    persistHist();
    if (boundRoot) renderAll();
    return clone(entry);
  }

  function stats() {
    var total = notes.length, wrong = 0, pinned = 0, reviews = 0;
    var tagMap = {}, dayMap = {};
    for (var i = 0; i < notes.length; i++) {
      var n = notes[i];
      if (n.wrong) wrong++;
      if (n.starred || n.pinned) pinned++;
      reviews += Number(n.reviewCount) || 0;
      for (var t = 0; t < (n.tags || []).length; t++) {
        // 历史脏数据里可能存在 undefined / 空串标签，统计时直接跳过（否则下拉里会出现空选项）
        var tg = oneLine(n.tags[t]);
        if (!tg) continue;
        tagMap[tg] = (tagMap[tg] || 0) + 1;
      }
      var dk = dayKey(isNum(n.updatedAt) ? n.updatedAt : n.ts);
      if (dk) dayMap[dk] = (dayMap[dk] || 0) + 1;
    }
    var tags = Object.keys(tagMap).map(function (tag) {
      return { tag: tag, count: tagMap[tag] };
    }).sort(function (a, b) {
      if (b.count !== a.count) return b.count - a.count;
      return a.tag < b.tag ? -1 : 1;
    });
    // byDay 按日期升序，画条形图时左旧右新，符合阅读习惯
    var byDay = Object.keys(dayMap).sort().map(function (date) {
      return { date: date, count: dayMap[date] };
    });
    return { total: total, wrong: wrong, pinned: pinned, reviews: reviews, tags: tags, byDay: byDay };
  }

  function emptyStats() { return { total: 0, wrong: 0, pinned: 0, reviews: 0, tags: [], byDay: [] }; }

  // ---------------- 导出 / 导入 ----------------
  function quoteBlock(text) {
    var lines = String(text == null ? "" : text).split(/\r?\n/);
    var out = [];
    for (var i = 0; i < lines.length; i++) out.push("> " + lines[i]);
    return out.join("\n");
  }

  function exportMarkdown() {
    var arr = list({});
    var st = stats();
    var L = [];
    L.push("# 化学反应学习笔记");
    L.push("");
    L.push("- 导出时间：" + fmtTime(Date.now()));
    L.push("- 笔记条数：" + st.total + " 条（错题 " + st.wrong + " · 收藏 " + st.pinned + "）");
    if (st.tags.length) {
      L.push("- 标签总览：" + st.tags.map(function (t) { return t.tag + "(" + t.count + ")"; }).join("、"));
    }
    L.push("");
    if (!arr.length) {
      L.push("_（还没有笔记）_");
    } else {
      for (var i = 0; i < arr.length; i++) {
        var n = arr[i];
        L.push("---");
        L.push("");
        L.push("## " + (i + 1) + ". " + (n.question || "（未记录题目）"));
        L.push("");
        L.push("- 创建：" + fmtTime(isNum(n.createdAt) ? n.createdAt : n.ts));
        L.push("- 更新：" + fmtTime(n.updatedAt));
        L.push("- 类别：" + catLabel(n.category));
        L.push("- 反应：" + (n.model || "—"));
        L.push("- 方程式：" + (n.equation || "—"));
        L.push("- 验真：" + (n.verifyPassed ? "✓ 通过" : "✗ 未通过"));
        L.push("- 匹配：" + levelLabel(n.matchLevel));
        L.push("- 标记：" + (n.starred ? "收藏" : "普通") + " / " + (n.wrong ? "错题" : "非错题") +
          " · 复习 " + ((Number(n.reviewCount) || 0)) + " 次");
        if (n.knowledgePoints && n.knowledgePoints.length) {
          L.push("- 知识点：" + n.knowledgePoints.join("、"));
        }
        if (n.summary) L.push("- 自动摘要：" + n.summary);
        if (n.tags.length) L.push("- 标签：" + n.tags.join("、"));
        if (n.weakPoints.length) L.push("- 薄弱点：" + n.weakPoints.join("、"));
        if (n.suggestion) L.push("- 诊断建议：" + n.suggestion);
        if (n.mode) L.push("- 模式：" + n.mode);
        L.push("");
        L.push("**我的笔记：**");
        L.push("");
        L.push(n.note ? quoteBlock(n.note) : "> （空）");
        L.push("");
      }
    }
    var text = L.join("\n");
    download("hw-notes-" + stamp() + ".md", text, "text/markdown;charset=utf-8");
    return text;
  }

  function exportJSON() {
    var payload = {
      tool: "化学反应可视化智能体",
      schema: "hw-notes-export",
      version: SCHEMA_VERSION,
      exported_at: new Date().toISOString(),
      notes: list({}),
      history: hist,
      stats: stats()
    };
    var text = JSON.stringify(payload, null, 2);
    download("hw-notes-" + stamp() + ".json", text, "application/json;charset=utf-8");
    return text;
  }

  /* 合并导入：接受完整备份对象、notes 数组、单条笔记，坏 JSON 返回 ok:false。
   * 逐条 migrate + 去重，已存在的题目计为一次复习（reviewCount+1），不覆盖用户笔记正文。 */
  function importJSON(text) {
    var raw;
    try {
      raw = JSON.parse(String(text == null ? "" : text));
    } catch (e) {
      return { ok: false, count: 0, message: "导入失败：不是有效的 JSON 文件（" + msgOf(e) + "）" };
    }
    var arr = [];
    if (Object.prototype.toString.call(raw) === "[object Array]") arr = raw;
    else if (raw && typeof raw === "object" && Object.prototype.toString.call(raw.notes) === "[object Array]") arr = raw.notes;
    else if (raw && typeof raw === "object" && raw.question) arr = [raw];
    else return { ok: false, count: 0, message: "导入失败：文件中没有找到笔记列表" };

    var added = 0, merged = 0, skipped = 0, i, note;
    for (i = 0; i < arr.length; i++) {
      note = migrate(arr[i]);
      if (!note || !trim(note.question)) { skipped++; continue; }
      var found = null, j;
      for (j = 0; j < notes.length; j++) {
        if (trim(notes[j].question) === trim(note.question)) { found = notes[j]; break; }
      }
      if (found) {
        found.updatedAt = Date.now();
        found.reviewCount = (Number(found.reviewCount) || 0) + 1;
        found.lastReviewedAt = Date.now();
        if (!found.note && note.note) found.note = note.note;
        if (!found.summary && note.summary) found.summary = note.summary;
        if (note.starred) { found.starred = true; found.pinned = true; }
        merged++;
        continue;
      }
      if (notes.length >= NOTES_MAX) { skipped++; continue; }
      notes.push(note);
      added++;
    }
    persistNotes();
    if (boundRoot) renderAll();
    var msg = "导入完成：新增 " + added + " 条，合并 " + merged + " 条" +
      (skipped ? "，跳过 " + skipped + " 条" : "") + "。";
    if (added + merged === 0 && skipped) msg = "导入失败：没有可用笔记（跳过 " + skipped + " 条）。";
    return { ok: added + merged > 0, count: added + merged, message: msg };
  }

  function clear() {
    notes = [];
    persistNotes();
    /* 历史记录是独立数组（K_HIST），早先这里只清 notes，
     * 于是点「清空」后右侧「历史记录」仍然残留，与"清空全部笔记"的语义不符。
     * 一并清掉并落盘，renderAll 会同时刷新列表/历史/热力图。 */
    hist = [];
    persistHist();
    pendingClear = false;
    panelId = null;
    editingId = null;
    expanded = {};
    if (dataWarn === "笔记已达 500 条，请导出后清理") setDataWarn("");
    if (boundRoot) renderAll();
    return true;
  }

  /* 触发下载：Blob + a[download] 在 file:// 下也能用；
   * 老浏览器没有 Blob 就走 data: URI 兜底，避免点了没反应。 */
  function download(filename, text, mime) {
    var a = null, url = "";
    try {
      if (typeof Blob !== "undefined" && window.URL && window.URL.createObjectURL) {
        var blob = new Blob([text], { type: mime });
        url = window.URL.createObjectURL(blob);
      } else {
        url = "data:" + mime + "," + encodeURIComponent(text);
      }
      a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      (document.body || document.documentElement).appendChild(a);
      a.click();
    } catch (e) {
      setError("导出文件失败（" + msgOf(e) + "），可改用「导出 JSON」或复制页面内容。");
      return false;
    }
    // 立刻 revoke 会让部分浏览器取消下载，所以延后清理
    setTimeout(function () {
      try {
        if (a && a.parentNode) a.parentNode.removeChild(a);
        if (url && window.URL && window.URL.revokeObjectURL) window.URL.revokeObjectURL(url);
      } catch (e) {}
    }, 4000);
    return true;
  }

  // ---------------- UI 状态 ----------------
  var ui = { q: "", tag: "", category: "", sortBy: "recent" };
  var expanded = {};       // 哪些卡片展开了正文（跨重绘保留）
  var editingId = null;    // 正在内联编辑的笔记 id
  var editDraft = null;    // 编辑中的草稿：重绘会冲掉 textarea，先存下来再渲染回去
  var editTagDraft = null;
  var panelId = null;      // 「保存笔记」面板对应的笔记 id
  var panelDraft = { note: null, tags: null };  // 面板里未保存的正文与标签（重绘回填用）
  var heatFullYear = false;                     // 热力图：false = 自动按面板宽度显示，true = 强制全年（横向滚动）
  var pendingDel = null;   // 待确认删除的 id（两步确认，手机上没有 hover 也能防误删）
  var pendingClear = false;
  var delTimer = null, clearTimer = null;
  var importInput = null;  // 隐藏 file input（导入 JSON 用）

  var boundRoot = null;    // 已绑定事件的 root（幂等的关键）
  var currentRootId = ROOT_ID;
  var styleReady = false;

  // ---------------- 样式 ----------------
  /* 自注入：项目其它模块都不带 notes.js，样式必须随模块走，
   * 不能指望 index.html 的 <style> 里预先写好。全部选择器都挂在挂载 root 下，
   * 类名统一 notes- 前缀，尽量不污染宿主页面。 */
  var CSS = [
    "#notesRoot{--notes-gap:14px;font-size:14px;}",
    "#notesRoot .notes-wrap{display:block;color:var(--txt,#232827);min-width:0;}",
    /* 工具栏高度必须恒定：早先「清空筛选」用 hidden 隐藏，选中筛选条件时它突然出现，
       多占一格把工具栏挤成两行，页面上方随即"长高"一截（列表整体下移）。
       现在改成常驻占位 + visibility 隐藏（见 .notes-btn.ghost-slot），排布不再随筛选状态变化。 */
    /* 工具栏压成一行：搜索可伸缩，下拉定宽，操作区靠右。
       原来 1 行筛选 + 1 行按钮共两排，白占 40px 且让"哪排是主操作"变得模糊。 */
    "#notesRoot .notes-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px;min-height:36px;}",
    "#notesRoot .notes-actions{display:flex;gap:2px;flex-wrap:wrap;margin-left:auto;align-items:center;}",
    /* quiet = 文字链式按钮：无边框无底色，悬停才浮出底 */
    "#notesRoot .notes-btn.quiet{background:transparent;border-color:transparent;color:var(--muted,#848c89);",
    "  padding:6px 9px;font-size:12px;}",
    "#notesRoot .notes-btn.quiet:hover{background:#f0f1f0;color:var(--primary-d,#0e1211);border-color:transparent;}",
    "#notesRoot .notes-btn.quiet.danger{color:#96706a;background:transparent;border-color:transparent;}",
    "#notesRoot .notes-btn.quiet.danger:hover{background:rgba(133,91,86,.09);color:var(--bad,#855b56);}",
    /* 卡片头里的统计：与折叠标题同一档辅助色 */
    /* 注意：这条规则搬到卡片头（#sec-notes）后已不在 #notesRoot 内，
       所以刻意不加作用域前缀，否则会退回浏览器继承字号（实测变成 16px）。 */
    ".notes-stat-hd{font-size:12px;color:var(--muted,#848c89);white-space:nowrap;}",
    "#notesRoot .notes-search{flex:1 1 180px;min-width:120px;height:34px;padding:0 11px;font-size:13.5px;",
    "  color:var(--txt,#232827);background:#fff;border:1px solid var(--line-strong,#dcdfdc);border-radius:10px;outline:none;}",
    "#notesRoot .notes-search:focus{border-color:var(--primary,#202524);box-shadow:0 0 0 3px rgba(32,37,36,.09);}",
    "#notesRoot .notes-select{height:34px;padding:0 6px;font-size:12px;color:var(--txt,#232827);background:#fff;",
    "  border:1px solid var(--line-strong,#dcdfdc);border-radius:9px;outline:none;max-width:104px;}",
    "#notesRoot .notes-stat{font-size:12px;color:var(--muted,#848c89);white-space:nowrap;}",
    "#notesRoot .notes-btn{min-height:32px;padding:6px 12px;font-size:13px;line-height:1.3;cursor:pointer;",
    "  color:var(--primary-d,#0e1211);background:#fff;border:1px solid var(--line-strong,#dcdfdc);",
    "  border-radius:10px;font-family:inherit;transition:background .15s,border-color .15s,transform .1s;}",
    "#notesRoot .notes-btn:hover{background:var(--primary-soft,#eceeec);border-color:var(--primary-line,#d7dad7);}",
    "#notesRoot .notes-btn:active{transform:translateY(1px);}",
    "#notesRoot .notes-btn.sm{min-height:32px;padding:5px 10px;font-size:12.5px;}",
    "#notesRoot .notes-btn.primary{background:var(--primary,#202524);color:#fff;border-color:var(--primary,#202524);}",
    "#notesRoot .notes-btn.primary:hover{background:var(--primary-d,#0e1211);}",
    "#notesRoot .notes-btn.danger{color:var(--bad,#855b56);border-color:rgba(133,91,86,.35);}",
    "#notesRoot .notes-btn.danger:hover{background:rgba(133,91,86,.08);}",
    "#notesRoot .notes-btn[disabled]{opacity:.45;cursor:not-allowed;}",
    "#notesRoot .notes-btn.quiet[disabled]{opacity:.38;background:transparent;border-color:transparent;}",
    // 有的浏览器对 <button hidden> 会被后续 display 规则盖掉，这里显式关掉
    "#notesRoot .notes-btn[hidden]{display:none;}",
    "#notesRoot .notes-err{margin:0 0 12px;padding:8px 12px;font-size:13px;color:#8a2f28;",
    "  background:#fbf1f0;border:1px solid #efd8d5;border-radius:10px;word-break:break-word;}",
    "#notesRoot .notes-err[hidden]{display:none;}",
    "#notesRoot .notes-warn{margin:0 0 12px;padding:8px 12px;font-size:12.5px;color:#7a5a1e;",
    "  background:#fdf8ec;border:1px solid #efe2c4;border-radius:10px;word-break:break-word;}",
    "#notesRoot .notes-warn[hidden]{display:none;}",
    "#notesRoot .notes-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px;align-items:start;}",
    /* 右侧「历史记录 + 按日期统计」自己滚：左栏是整页滚动，右栏钉在视口内单独滚，
       两边的滚轮互不影响（滚轮在右栏上只滚右栏）。 */
    "#notesRoot .notes-side{position:sticky;top:0;align-self:start;max-height:calc(100vh - 170px);",
    "  overflow-y:auto;overscroll-behavior:contain;padding-right:4px;",
    "  scrollbar-width:thin;scrollbar-color:transparent transparent;}",
    "@supports (max-height:100dvh){#notesRoot .notes-side{max-height:calc(100dvh - 170px);}}",
    "#notesRoot .notes-side:hover{scrollbar-color:rgba(32,37,36,.24) transparent;}",
    "#notesRoot .notes-side::-webkit-scrollbar{width:6px;height:6px;background:transparent;}",
    "#notesRoot .notes-side::-webkit-scrollbar-track,",
    "#notesRoot .notes-side::-webkit-scrollbar-corner{background:transparent;}",
    "#notesRoot .notes-side::-webkit-scrollbar-thumb{background:transparent;border-radius:3px;}",
    "#notesRoot .notes-side:hover::-webkit-scrollbar-thumb{background:rgba(32,37,36,.24);}",
    "#notesRoot .notes-side::-webkit-scrollbar-thumb:hover{background:rgba(32,37,36,.4);}",
    "#notesRoot .notes-panel{background:var(--card,#fff);border:1px solid var(--line,#e7e9e8);",
    "  border-radius:var(--r,14px);padding:14px 16px;margin-bottom:14px;min-width:0;}",
    "#notesRoot .notes-panel h3{margin:0 0 10px;font-size:13.5px;font-weight:600;color:var(--primary-d,#0e1211);",
    "  letter-spacing:.3px;display:flex;align-items:center;justify-content:space-between;gap:8px;}",
    "#notesRoot .notes-panel h3 span{font-size:11.5px;font-weight:400;color:var(--muted,#848c89);}",
    "#notesRoot .notes-main,#notesRoot .notes-side{min-width:0;}",
    "#notesRoot .notes-card{background:var(--card,#fff);border:1px solid var(--line,#e7e9e8);",
    "  border-radius:var(--r,14px);padding:14px 16px;margin-bottom:12px;transition:border-color .15s,box-shadow .15s;min-width:0;}",
    "#notesRoot .notes-card:hover{border-color:var(--primary-line,#d7dad7);box-shadow:0 6px 18px rgba(20,25,24,.05);}",
    "#notesRoot .notes-card.pinned{border-color:var(--primary-line,#d7dad7);box-shadow:inset 3px 0 0 var(--primary,#202524);}",
    "#notesRoot .notes-card.wrong{background:#fdfbfa;}",
    "#notesRoot .notes-card-head{display:flex;align-items:flex-start;gap:8px;cursor:pointer;user-select:none;}",
    "#notesRoot .notes-card-title{flex:1;min-width:0;font-size:14.5px;font-weight:600;color:var(--primary-d,#0e1211);",
    "  line-height:1.5;word-break:break-word;}",
    "#notesRoot .notes-card-chev{flex:0 0 auto;font-size:11px;color:var(--muted,#848c89);padding-top:4px;}",
    "#notesRoot .notes-card-sub{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;font-size:12px;color:var(--muted,#848c89);}",
    "#notesRoot .notes-star{flex:0 0 auto;border:none;background:none;cursor:pointer;font-size:20px;line-height:1;",
    "  padding:2px 4px;color:var(--muted,#848c89);transition:color .15s,transform .15s;}",
    "#notesRoot .notes-star.on{color:#b48b3d;}",
    "#notesRoot .notes-star:hover{transform:scale(1.12);}",
    "#notesRoot .notes-eq{margin-top:8px;padding:8px 10px;font-size:13px;line-height:1.6;word-break:break-word;",
    "  background:var(--primary-soft,#eceeec);border-radius:8px;color:var(--primary-d,#0e1211);",
    "  font-family:Consolas,Menlo,\"Courier New\",monospace;}",
    "#notesRoot .notes-summary{margin-top:8px;padding:8px 10px;font-size:12.5px;line-height:1.7;",
    "  color:var(--txt,#232827);background:#f8f9f8;border-left:3px solid var(--primary-line,#d7dad7);",
    "  border-radius:0 8px 8px 0;word-break:break-word;}",
    "#notesRoot .notes-kps{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center;}",
    "#notesRoot .notes-kp{font-size:11.5px;padding:2px 8px;border-radius:999px;color:var(--ok,#536a5c);",
    "  background:rgba(83,106,92,.08);border:1px solid rgba(83,106,92,.2);}",
    "#notesRoot .notes-badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center;}",
    "#notesRoot .notes-badge{font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid transparent;white-space:nowrap;}",
    "#notesRoot .notes-badge.ok{color:var(--ok,#536a5c);background:rgba(83,106,92,.1);border-color:rgba(83,106,92,.22);}",
    "#notesRoot .notes-badge.bad{color:var(--bad,#855b56);background:rgba(133,91,86,.1);border-color:rgba(133,91,86,.22);}",
    "#notesRoot .notes-badge.plain{color:var(--muted,#848c89);background:#f4f5f4;border-color:var(--line,#e7e9e8);}",
    "#notesRoot .notes-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}",
    "#notesRoot .notes-tag{font-size:11.5px;padding:2px 8px;border-radius:7px;cursor:pointer;",
    "  color:var(--primary-d,#0e1211);background:var(--primary-soft,#eceeec);border:1px solid var(--primary-line,#d7dad7);}",
    "#notesRoot .notes-tag:hover{background:#e2e5e2;}",
    "#notesRoot .notes-meta{font-size:12px;color:var(--muted,#848c89);margin-top:8px;word-break:break-word;}",
    "#notesRoot .notes-note{display:none;margin-top:10px;padding-top:10px;border-top:1px dashed var(--line,#e7e9e8);",
    "  font-size:13px;line-height:1.75;color:var(--txt,#232827);word-break:break-word;}",
    "#notesRoot .notes-card.open .notes-note{display:block;}",
    "#notesRoot .notes-note.quiet{color:var(--muted,#848c89);font-size:12.5px;}",
    "#notesRoot .notes-card-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}",
    "#notesRoot .notes-edit{margin-top:10px;}",
    "#notesRoot .notes-textarea{width:100%;min-height:86px;padding:10px 12px;font-size:14px;line-height:1.7;",
    "  font-family:inherit;color:var(--txt,#232827);background:#fff;border:1px solid var(--line-strong,#dcdfdc);",
    "  border-radius:10px;outline:none;resize:vertical;box-sizing:border-box;}",
    "#notesRoot .notes-textarea:focus{border-color:var(--primary,#202524);box-shadow:0 0 0 3px rgba(32,37,36,.09);}",
    "#notesRoot .notes-input{width:100%;height:34px;margin-top:8px;padding:0 12px;font-size:13px;",
    "  color:var(--txt,#232827);background:#fff;border:1px solid var(--line-strong,#dcdfdc);border-radius:10px;outline:none;box-sizing:border-box;}",
    "#notesRoot .notes-input:focus{border-color:var(--primary,#202524);box-shadow:0 0 0 3px rgba(32,37,36,.09);}",
    "#notesRoot .notes-edit-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;}",
    /* ---------- 卡片两态：收起 = 3 行，展开 = 全部细节 ---------- */
    /* 摘要：收起态只显示一行（超出用省略号），展开后显示完整 */
    "#notesRoot .notes-summary{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;",
    "  overflow:hidden;}",
    "#notesRoot .notes-card.open .notes-summary{display:block;-webkit-line-clamp:unset;overflow:visible;}",
    /* 细节区：知识点 / 标签 / 创建时间 / 笔记正文 */
    "#notesRoot .notes-detail{display:none;}",
    "#notesRoot .notes-card.open .notes-detail{display:block;}",
    /* 动作行：主按钮 + 一条竖分隔 + 文字链 */
    "#notesRoot .notes-card-actions{display:flex;flex-wrap:wrap;align-items:center;gap:2px;",
    "  margin-top:10px;padding-top:9px;border-top:1px solid var(--line,#e7e9e8);}",
    "#notesRoot .notes-card-actions .notes-btn.primary{margin-right:2px;}",
    "#notesRoot .notes-actions-sep{width:1px;height:16px;background:var(--line,#e7e9e8);margin:0 6px;}",
    "#notesRoot .notes-btn.confirm{background:rgba(133,91,86,.10);color:var(--bad,#855b56);",
    "  border-color:rgba(133,91,86,.35);}",
    /* 收紧卡片内边距与行距：一屏要能看 4 张 */
    "#notesRoot .notes-card{padding:12px 15px;margin-bottom:10px;}",
    "#notesRoot .notes-eq{margin-top:7px;padding:5px 9px;font-size:12.5px;}",
    "#notesRoot .notes-summary{margin-top:6px;padding:0;background:none;border:none;",
    "  font-size:12.5px;line-height:1.6;color:#5a625f;}",
    "#notesRoot .notes-card.open .notes-summary{margin-top:8px;padding:8px 10px;background:#f8f9f8;",
    "  border-left:3px solid var(--primary-line,#d7dad7);border-radius:0 8px 8px 0;color:var(--txt,#232827);}",
    "#notesRoot .notes-card-title{font-size:13.5px;line-height:1.45;}",
    "#notesRoot .notes-card-sub{margin-top:2px;font-size:11.5px;}",
    "#notesRoot .notes-badges{margin-top:9px;}",

    "#notesRoot .notes-empty{padding:34px 18px;text-align:center;font-size:13.5px;line-height:1.9;",
    "  color:var(--muted,#848c89);background:var(--card,#fff);border:1px dashed var(--line-strong,#dcdfdc);",
    "  border-radius:var(--r,14px);}",
    "#notesRoot .notes-empty b{color:var(--primary-d,#0e1211);font-weight:600;}",
    "#notesRoot .notes-empty .notes-btn{margin-top:10px;}",
    /* 三块独立的折叠框：各自一个 details，互不影响 */
    "#notesRoot details.notes-fold{background:var(--card,#fff);border:1px solid var(--line,#e7e9e8);",
    "  border-radius:var(--r,14px);margin-bottom:14px;overflow:hidden;}",
    "#notesRoot details.notes-fold>summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--primary-d,#0e1211);",
    "  padding:11px 16px;display:flex;align-items:center;gap:6px;list-style:none;user-select:none;",
    "  transition:background .15s;}",
    "#notesRoot details.notes-fold>summary::-webkit-details-marker{display:none;}",
    /* 三角指示：收起时右向、展开时下向，与整站 details.fold 的节奏一致 */
    "#notesRoot details.notes-fold>summary::before{content:\"▸\";color:var(--muted,#848c89);",
    "  font-size:11px;transition:transform .2s var(--ease,cubic-bezier(.22,.61,.36,1));}",
    "#notesRoot details.notes-fold[open]>summary::before{transform:rotate(90deg);}",
    "#notesRoot details.notes-fold>summary:hover{background:#fafbfa;}",
    "#notesRoot details.notes-fold>summary:focus-visible{outline:2px solid var(--primary,#202524);outline-offset:-2px;}",
    "#notesRoot .notes-fold-n{margin-left:auto;font-size:11.5px;font-weight:400;color:var(--muted,#848c89);}",
    "#notesRoot .notes-fold-body{padding:0 16px 14px;}",
    "#notesRoot .notes-fold-body h3{margin:0 0 8px;font-size:11.5px;font-weight:400;color:var(--muted,#848c89);",
    "  letter-spacing:.3px;}",
    "#notesRoot .notes-hist{list-style:none;margin:0;padding:0;}",
    "#notesRoot .notes-hist li{padding:8px 0;border-bottom:1px solid var(--line,#e7e9e8);cursor:pointer;}",
    "#notesRoot .notes-hist li:last-child{border-bottom:none;}",
    "#notesRoot .notes-hist li:hover .notes-hist-q{color:var(--primary,#202524);text-decoration:underline;}",
    "#notesRoot .notes-hist-q{font-size:12.5px;line-height:1.5;color:var(--txt,#232827);word-break:break-word;}",
    "#notesRoot .notes-hist-meta{font-size:11px;color:var(--muted,#848c89);margin-top:2px;}",
    "#notesRoot .notes-hist-empty{font-size:12.5px;color:var(--muted,#848c89);}",
    /* ---------- 贡献热力图（GitHub 风格） ----------
       整年 53 列 × 7 行，每格代表一天；颜色深浅代表当天记了几道题。
       用 CSS 变量控制格子尺寸，窄屏整体等比缩小而不是换行重排 —— 换行会破坏"一列=一周"的语义。 */
    "#notesRoot .notes-heat{--cell:12px;--gap:2px;padding-top:4px;}",
    /* 自动模式由 JS 保证格子数刚好放得下，所以默认不出现滚动条；
       只有切到「看全年」才需要横向滚动（.full 类打开）。 */
    "#notesRoot .notes-heat-scroll{overflow:hidden;padding-bottom:2px;}",
    "#notesRoot .notes-heat.full .notes-heat-scroll{overflow-x:auto;overflow-y:hidden;",
    "  scrollbar-width:thin;scrollbar-color:transparent transparent;}",
    "#notesRoot .notes-heat-scroll:hover{scrollbar-color:rgba(32,37,36,.24) transparent;}",
    "#notesRoot .notes-heat-scroll::-webkit-scrollbar{height:6px;background:transparent;}",
    "#notesRoot .notes-heat-scroll::-webkit-scrollbar-thumb{background:transparent;border-radius:3px;}",
    "#notesRoot .notes-heat-scroll:hover::-webkit-scrollbar-thumb{background:rgba(32,37,36,.24);}",
    "#notesRoot .notes-heat-grid{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,var(--cell));",
    "  grid-auto-columns:var(--cell);gap:var(--gap);width:max-content;}",
    /* 空档底色：极浅蓝灰，和卡片白底有区分但不抢眼 */
    "#notesRoot .notes-cell{width:var(--cell);height:var(--cell);border-radius:2px;background:#ebf0f7;",
    "  transition:transform .12s,box-shadow .12s,background .12s;}",
    /* 四档蓝色：色相统一（约 210°），亮度等距递减，相邻两档在浅色底上也能一眼分开 */
    "#notesRoot .notes-cell.l1{background:#c6dcf5;}",
    "#notesRoot .notes-cell.l2{background:#8fbce8;}",
    "#notesRoot .notes-cell.l3{background:#4f8fd4;}",
    "#notesRoot .notes-cell.l4{background:#1f5fa8;}",
    "#notesRoot .notes-cell.future{background:transparent;}",
    "#notesRoot .notes-cell:hover{transform:scale(1.35);box-shadow:0 0 0 1px rgba(31,95,168,.55);position:relative;z-index:2;}",
    /* 今天那格加内描边，方便一眼定位 */
    "#notesRoot .notes-cell.today{box-shadow:inset 0 0 0 1px rgba(31,95,168,.65);}",
    "#notesRoot .notes-heat-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;",
    "  margin-top:8px;font-size:11px;color:var(--muted,#848c89);flex-wrap:wrap;}",
    "#notesRoot .notes-heat-legend{display:flex;align-items:center;gap:4px;}",
    "#notesRoot .notes-heat-legend i{width:9px;height:9px;border-radius:2px;display:inline-block;background:#ebf0f7;",
    "  border:1px solid rgba(31,95,168,.10);}",
    "#notesRoot .notes-heat-legend i.l1{background:#c6dcf5;}",
    "#notesRoot .notes-heat-legend i.l2{background:#8fbce8;}",
    "#notesRoot .notes-heat-legend i.l3{background:#4f8fd4;}",
    "#notesRoot .notes-heat-legend i.l4{background:#1f5fa8;}",
    "#notesRoot .notes-heat-months{display:grid;grid-auto-flow:column;grid-auto-columns:var(--cell);gap:var(--gap);",
    "  width:max-content;font-size:9px;color:var(--muted,#848c89);margin-bottom:3px;}",
    "#notesRoot .notes-heat-months span{white-space:nowrap;overflow:visible;}",
    "#notesRoot .notes-heat-empty{font-size:12.5px;color:var(--muted,#848c89);}",
    /* ---------- 小型元素周期表 ----------
       18 列 × 7 行，镧系/锕系单独占两行；格子太小放不下中文名，
       所以面上只放元素符号，完整信息走 title + 悬停浮层。 */
    /* 列宽用 minmax(0,1fr)：默认的 min-content 下限在窄面板下会把列撑宽，
       18 列累计溢出 3px（1100px 视口实测）。gap 改由 padding 补偿也不用，
       直接让列宽可缩到 0 即可。 */
    "#notesRoot .ptable{display:grid;grid-template-columns:repeat(18,minmax(0,1fr));gap:2px;margin-top:2px;",
    "  width:100%;box-sizing:border-box;}",
    "#notesRoot .pt-cell{aspect-ratio:1/1;display:flex;align-items:center;justify-content:center;",
    "  border-radius:3px;cursor:default;background:#f2f4f3;color:#3c4442;border:1px solid rgba(32,37,36,.06);",
    "  position:relative;transition:background .15s,color .15s,border-color .15s,transform .12s;}",
    "#notesRoot .pt-cell b{font-size:9px;font-weight:600;letter-spacing:-.4px;line-height:1;}",
    /* 悬停：格子放大并高亮 */
    /* 放大倍数控制在 1.12：格子只有 8~14px，1.3 倍会在最外圈撑出 3px 溢出，
       而 1.12 已足够让手指/鼠标看清选中的是哪一格。 */
    "#notesRoot .pt-cell:hover{background:var(--primary,#202524);color:#fff;border-color:var(--primary,#202524);",
    "  transform:scale(1.12);z-index:5;}",
    /* 提示浮层做成"一个共享元素 + JS 定位"，不再用每格的 ::after：
       绝对定位的 ::after 即使 opacity:0 也会计入 scrollWidth，
       实测让 291px 的容器冒出 303px 的滚动宽度，面板里凭空多一条横向滚动条。 */
    "#notesRoot #ptable{position:relative;}",
    "#notesRoot .pt-tip{position:absolute;z-index:20;transform:translate(-50%,-100%);",
    "  background:rgba(14,18,17,.94);color:#fff;font-size:11px;line-height:1;padding:5px 8px;",
    "  border-radius:6px;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s;}",
    "#notesRoot .pt-tip.show{opacity:1;}",
    "#notesRoot .pt-cell.blank{background:transparent;border-color:transparent;cursor:default;}",
    "#notesRoot .pt-cell.blank:hover{transform:none;background:transparent;color:inherit;}",
    /* 镧系/锕系占位格：用虚线框表示"这里代表下面两行" */
    "#notesRoot .pt-cell.blank.lu{background:#f7f8f7;border:1px dashed var(--line-strong,#dcdfdc);color:#a9b0ad;}",
    "#notesRoot .pt-cell.blank.lu b{font-size:8px;letter-spacing:0;line-height:1;}",
    "#notesRoot .pt-cell.blank.lu:hover{transform:none;background:#f7f8f7;}",
    /* 八大分区着色：只用来区分区域，不用来区分元素本身，所以饱和度压得很低 */
    /* 分区底色同时给到图例色块：图例用的是 <i class="c-xxx">，
       没有这条规则的话八个色块会全是空白 */
    "#notesRoot .pt-legend i.c-alkali{background:#ecccaa;}",
    "#notesRoot .pt-legend i.c-alkaline{background:#ecd7a8;}",
    "#notesRoot .pt-legend i.c-transition{background:#c9d3e4;}",
    "#notesRoot .pt-legend i.c-post{background:#c4d8cf;}",
    "#notesRoot .pt-legend i.c-metalloid{background:#c2ddb9;}",
    "#notesRoot .pt-legend i.c-nonmetal{background:#aed5b8;}",
    "#notesRoot .pt-legend i.c-halogen{background:#ecc5b4;}",
    "#notesRoot .pt-legend i.c-noble{background:#cfc4ea;}",
    "#notesRoot .pt-legend i.c-lanthanide{background:#d8caec;}",
    "#notesRoot .pt-legend i.c-actinide{background:#ecc3d1;}",
    "#notesRoot .pt-cell.c-alkali{background:#ecccaa;}",
    "#notesRoot .pt-cell[class*=\"c-\"]:hover{background:var(--primary,#202524);}",
    "#notesRoot .pt-cell.c-alkaline{background:#ecd7a8;}",
    "#notesRoot .pt-cell.c-transition{background:#c9d3e4;}",
    "#notesRoot .pt-cell.c-post{background:#c4d8cf;}",
    "#notesRoot .pt-cell.c-metalloid{background:#c2ddb9;}",
    "#notesRoot .pt-cell.c-nonmetal{background:#aed5b8;}",
    "#notesRoot .pt-cell.c-halogen{background:#ecc5b4;}",
    "#notesRoot .pt-cell.c-noble{background:#cfc4ea;}",
    "#notesRoot .pt-cell.c-lanthanide{background:#d8caec;}",
    "#notesRoot .pt-cell.c-actinide{background:#ecc3d1;}",
    "#notesRoot .pt-cell.c-unknown{background:#f3f4f3;}",
    "#notesRoot .pt-note{font-size:11px;color:var(--muted,#848c89);margin-top:8px;line-height:1.6;}",
    /* 周期表格子可点 */
    "#notesRoot .pt-cell[data-z]{cursor:pointer;}",
    "#notesRoot .pt-cell.sel{box-shadow:0 0 0 2px var(--primary,#202524);}",
    /* ---------- 元素详情面板（中间版块） ---------- */
    "#notesRoot .el-detail{border:1px solid var(--line,#e7e9e8);border-radius:14px;background:#fff;",
    "  padding:16px 18px;margin-bottom:14px;box-shadow:0 1px 2px rgba(20,25,24,.03),0 8px 28px rgba(20,25,24,.05);}",
    "#notesRoot .el-hd{display:flex;align-items:flex-start;gap:12px;}",
    /* 图标：底色 = 该元素在周期表里的分区色，字色用深墨绿（浅底上够对比）。
       与 .pt-cell.c-* 用同一组色值，"点的是哪一格"和"看到的是哪个元素"就对得上。 */
    "#notesRoot .el-badge{flex:none;width:56px;height:56px;border-radius:13px;display:flex;flex-direction:column;",
    "  align-items:center;justify-content:center;line-height:1.1;color:#2b3230;",
    "  background:#eef1ef;border:1px solid rgba(32,37,36,.10);",
    "  transition:background .2s,border-color .2s,color .2s;}",
    "#notesRoot .el-badge b{font-size:21px;font-weight:600;letter-spacing:-.5px;}",
    "#notesRoot .el-badge s{text-decoration:none;font-size:10px;opacity:.62;margin-top:2px;font-weight:600;}",
    "#notesRoot .el-badge.c-alkali{background:#ecccaa;border-color:#e0b98f;}",
    "#notesRoot .el-badge.c-alkaline{background:#ecd7a8;border-color:#e0c98e;}",
    "#notesRoot .el-badge.c-transition{background:#c9d3e4;border-color:#b3c1d8;}",
    "#notesRoot .el-badge.c-post{background:#c4d8cf;border-color:#aec9bd;}",
    "#notesRoot .el-badge.c-metalloid{background:#c2ddb9;border-color:#a9d09d;}",
    "#notesRoot .el-badge.c-nonmetal{background:#aed5b8;border-color:#95c7a2;}",
    "#notesRoot .el-badge.c-halogen{background:#ecc5b4;border-color:#e0ae98;}",
    "#notesRoot .el-badge.c-noble{background:#cfc4ea;border-color:#b9abdd;}",
    "#notesRoot .el-badge.c-lanthanide{background:#d8caec;border-color:#c4b1e2;}",
    "#notesRoot .el-badge.c-actinide{background:#ecc3d1;border-color:#e0a9bd;}",
    "#notesRoot .el-badge.c-unknown{background:#eef1ef;border-color:#dcdfdc;}",
    "#notesRoot .el-title{flex:1;min-width:0;}",
    "#notesRoot .el-title h3{margin:0;font-size:16px;font-weight:600;color:var(--primary-d,#0e1211);}",
    "#notesRoot .el-title p{margin:3px 0 0;font-size:12px;color:var(--muted,#848c89);}",
    "#notesRoot .el-close{flex:none;width:26px;height:26px;border-radius:8px;border:1px solid var(--line-strong,#dcdfdc);",
    "  background:#fff;color:var(--muted,#848c89);cursor:pointer;font-size:13px;line-height:1;font-family:inherit;}",
    "#notesRoot .el-close:hover{background:#f2f4f3;color:var(--primary-d,#0e1211);}",
    "#notesRoot .el-body{display:grid;grid-template-columns:220px minmax(0,1fr);gap:16px;margin-top:14px;align-items:start;}",
    "#notesRoot .el-left{display:flex;flex-direction:column;gap:10px;min-width:0;}",
    "#notesRoot .el-extra{padding-top:2px;}",
    "#notesRoot .el-extra h4{margin-bottom:4px;}",
    "#notesRoot .el-atom{border:1px solid var(--line,#e7e9e8);border-radius:12px;background:#fafbfa;padding:8px 8px 4px;}",
    "#notesRoot .el-atom canvas{display:block;cursor:grab;border-radius:8px;}",
    "#notesRoot .el-atom .el-hint{font-size:10.5px;color:var(--muted,#848c89);text-align:center;padding:2px 0 4px;line-height:1.4;}",
    "#notesRoot .el-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px 16px;min-width:0;}",
    "#notesRoot .el-sec{min-width:0;}",
    "#notesRoot .el-sec h4{margin:0 0 6px;font-size:12px;font-weight:600;color:var(--primary-d,#0e1211);",
    "  display:flex;align-items:center;gap:6px;letter-spacing:.2px;}",
    "#notesRoot .el-sec h4::before{content:'';width:3px;height:11px;background:var(--primary,#202524);",
    "  border-radius:2px;opacity:.8;}",
    "#notesRoot .el-sec ul{margin:0;padding-left:16px;font-size:12px;line-height:1.75;color:#4a504e;}",
    "#notesRoot .el-sec li{margin:3px 0;overflow-wrap:anywhere;}",
    "#notesRoot .el-chips{display:flex;flex-wrap:wrap;gap:6px;}",
    "#notesRoot .el-chip{font-size:11.5px;padding:2px 9px;border-radius:999px;background:#f2f4f3;",
    "  color:#4a504e;border:1px solid var(--line,#e7e9e8);overflow-wrap:anywhere;}",
    "#notesRoot .el-chip.ox{background:rgba(83,106,92,.08);color:var(--ok,#536a5c);border-color:rgba(83,106,92,.2);}",
    /* ---------- 产物 chip：可悬停预览 ---------- */
    "#notesRoot .el-chip-look{cursor:help;transition:background .15s,border-color .15s,transform .12s;}",
    "#notesRoot .el-chip-look:hover,#notesRoot .el-chip-look:focus-visible{background:#fff;",
    "  border-color:var(--primary-line,#d7dad7);transform:translateY(-1px);outline:none;}",
    "#notesRoot .el-chip-look:focus-visible{box-shadow:0 0 0 2px rgba(32,37,36,.14);}",
    "#notesRoot .el-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px;",
    "  vertical-align:0;border:1px solid rgba(32,37,36,.16);flex:none;}",
    /* 浮层（挂在 body 下，用固定定位，不受卡片 overflow 影响） */
    ".el-prod-tip{position:fixed;z-index:9998;width:232px;padding:11px 13px;border-radius:11px;",
    "  background:rgba(255,255,255,.98);border:1px solid var(--line-strong,#dcdfdc);",
    "  box-shadow:0 6px 24px rgba(20,25,24,.14),0 1px 3px rgba(20,25,24,.08);",
    "  opacity:0;visibility:hidden;transform:translateY(3px);",
    "  transition:opacity .15s,transform .15s,visibility .15s;pointer-events:none;",
    "  font-family:\"PingFang SC\",\"Microsoft YaHei\",-apple-system,sans-serif;font-size:12.5px;color:#232827;}",
    ".el-prod-tip.show{opacity:1;visibility:visible;transform:none;}",
    ".el-prod-tip .pt-head{padding-bottom:7px;margin-bottom:7px;border-bottom:1px solid #eef0ef;}",
    ".el-prod-tip .pt-head b{font-size:13px;font-weight:600;color:#0e1211;letter-spacing:.2px;}",
    ".el-prod-tip .pt-rows{display:flex;flex-direction:column;gap:4px;}",
    ".el-prod-tip .pt-row{display:flex;justify-content:space-between;gap:10px;line-height:1.5;}",
    ".el-prod-tip .pt-row span{color:#848c89;flex:none;}",
    ".el-prod-tip .pt-row b{font-weight:600;color:#232827;text-align:right;display:flex;align-items:center;gap:4px;}",
    ".el-prod-tip .pt-dot{width:9px;height:9px;border-radius:50%;border:1px solid rgba(32,37,36,.18);flex:none;}",
    ".el-prod-tip .pt-note{margin-top:8px;padding-top:7px;border-top:1px dashed #eef0ef;",
    "  font-size:11.5px;line-height:1.6;color:#5a625f;}",
    /* 触屏内联卡片（点击 chip 后就地展开，不依赖 fixed 定位） */
    "#notesRoot .el-prod-inline{margin:6px 0 2px;padding:10px 12px;border-radius:10px;",
    "  background:#fafbfa;border:1px solid var(--line-strong,#dcdfdc);",
    "  animation:elInlineIn .18s ease both;}",
    "#notesRoot .el-prod-inline .pi-head{display:flex;align-items:center;justify-content:space-between;",
    "  gap:10px;padding-bottom:7px;margin-bottom:7px;border-bottom:1px solid #eef0ef;}",
    "#notesRoot .el-prod-inline .pi-head b{font-size:13px;color:var(--primary-d,#0e1211);}",
    "#notesRoot .el-prod-inline .pi-x{width:22px;height:22px;border-radius:6px;border:1px solid var(--line-strong,#dcdfdc);",
    "  background:#fff;color:var(--muted,#848c89);font-size:13px;line-height:1;cursor:pointer;font-family:inherit;flex:none;}",
    "#notesRoot .el-prod-inline .pi-x:hover{background:#f2f4f3;color:var(--primary-d,#0e1211);}",
    "#notesRoot .el-prod-inline .pi-rows{display:flex;flex-direction:column;gap:4px;}",
    "#notesRoot .el-prod-inline .pi-row{display:flex;justify-content:space-between;gap:10px;font-size:12px;line-height:1.5;}",
    "#notesRoot .el-prod-inline .pi-row span{color:var(--muted,#848c89);}",
    "#notesRoot .el-prod-inline .pi-row b{display:flex;align-items:center;gap:4px;color:var(--txt,#232827);}",
    "#notesRoot .el-prod-inline .pi-note{margin-top:7px;padding-top:6px;border-top:1px dashed #eef0ef;",
    "  font-size:11.5px;line-height:1.6;color:#5a625f;}",
    "@keyframes elInlineIn{from{opacity:0;transform:translateY(-3px);}to{opacity:1;transform:none;}}",
    "@media(max-width:640px){",
    "  .el-prod-tip{width:200px;font-size:12px;}",
    "}",

    "#notesRoot .el-rx{font-size:12px;line-height:1.7;color:#3c4442;background:#fafbfa;border:1px solid var(--line,#e7e9e8);",
    "  border-radius:8px;padding:7px 10px;margin:5px 0;overflow-wrap:anywhere;font-family:Consolas,'Courier New',monospace;}",
    "#notesRoot .el-kv{display:flex;justify-content:space-between;gap:10px;font-size:12px;padding:4px 0;",
    "  border-bottom:1px dashed var(--line,#e7e9e8);}",
    "#notesRoot .el-kv:last-child{border-bottom:none;}",
    "#notesRoot .el-kv span{color:var(--muted,#848c89);}",
    "#notesRoot .el-kv b{color:var(--primary-d,#0e1211);font-weight:600;text-align:right;}",
    "#notesRoot .el-brief{font-size:12px;color:var(--muted,#848c89);background:#fafbfa;border:1px dashed var(--line-strong,#dcdfdc);",
    "  border-radius:8px;padding:8px 10px;line-height:1.7;}",
    /* 电子层示意（文字版，配合 3D 图） */
    "#notesRoot .el-shells{display:flex;flex-direction:column;gap:4px;margin-top:2px;}",
    /* 电子层行：整行可点，悬停浮底色，选中时变蓝并与 3D 高亮同色 */
    "#notesRoot .el-shell{display:flex;align-items:center;gap:8px;font-size:11.5px;color:#4a504e;",
    "  width:100%;padding:3px 6px;margin:1px 0;border:1px solid transparent;border-radius:7px;",
    "  background:none;font-family:inherit;cursor:pointer;text-align:left;",
    "  transition:background .15s,border-color .15s,color .15s;}",
    "#notesRoot .el-shell:hover{background:#f2f4f3;border-color:var(--line,#e7e9e8);}",
    "#notesRoot .el-shell.on{background:rgba(31,95,168,.10);border-color:rgba(31,95,168,.35);",
    "  color:#1f5fa8;font-weight:600;}",
    "#notesRoot .el-shell i{font-style:normal;width:14px;color:var(--muted,#848c89);flex:none;}",
    "#notesRoot .el-shell.on i{color:#1f5fa8;}",
    "#notesRoot .el-shell .bar{flex:1;height:5px;border-radius:3px;background:#eef1f0;overflow:hidden;}",
    "#notesRoot .el-shell .bar b{display:block;height:100%;background:var(--primary,#202524);opacity:.55;border-radius:3px;",
    "  transition:background .15s,opacity .15s;}",
    "#notesRoot .el-shell.on .bar b{background:#1f5fa8;opacity:1;}",
    "#notesRoot .el-kv-click{cursor:pointer;border-radius:6px;padding:4px 6px;margin:0 -6px;transition:background .15s;}",
    "#notesRoot .el-kv-click:hover{background:#f2f4f3;}",
    "@media (max-width:900px){",
    "  #notesRoot .el-body{grid-template-columns:minmax(0,1fr);}",
    "  #notesRoot .el-left{max-width:340px;}",
    "}",

    "#notesRoot .pt-legend{display:flex;flex-wrap:wrap;gap:4px 8px;margin-top:7px;font-size:10px;",
    "  color:var(--muted,#848c89);}",
    "#notesRoot .pt-legend span{display:inline-flex;align-items:center;gap:4px;}",
    "#notesRoot .pt-legend i{width:9px;height:9px;border-radius:2px;display:inline-block;border:1px solid rgba(32,37,36,.14);}",
    "#notesRoot .notes-chart-empty{font-size:12.5px;color:var(--muted,#848c89);}",
    "#notesRoot .notes-panel-form{margin-bottom:14px;border-color:var(--primary-line,#d7dad7);}",
    "#notesRoot .notes-panel-form .notes-q{font-size:13px;line-height:1.7;color:var(--primary-d,#0e1211);",
    "  background:#f7f8f7;border-left:3px solid var(--primary-line,#d7dad7);padding:8px 12px;border-radius:0 8px 8px 0;",
    "  word-break:break-word;margin-bottom:10px;}",
    "#notesRoot .notes-check{display:inline-flex;align-items:center;gap:6px;margin-top:10px;font-size:13px;",
    "  color:var(--txt,#232827);cursor:pointer;}",
    "#notesRoot .notes-check input{width:16px;height:16px;accent-color:var(--primary,#202524);cursor:pointer;}",
    "#notesRoot .notes-hint{font-size:12px;color:var(--muted,#848c89);margin-top:6px;}",
    "#notesRoot .notes-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9999;",
    "  max-width:calc(100vw - 32px);padding:9px 16px;font-size:13px;color:#fff;background:rgba(14,18,17,.9);",
    "  border-radius:999px;pointer-events:none;opacity:0;transition:opacity .2s;box-sizing:border-box;}",
    "#notesRoot .notes-toast.show{opacity:1;}",
    "@media (max-width:760px){",
    "  #notesRoot .notes-grid{grid-template-columns:minmax(0,1fr);}",
    /* 热力图与周期表在窄屏整体缩小：宁可格子小一点，也别让它横向撑破面板 */
    "  #notesRoot .notes-heat{--cell:9px;--gap:2px;}",
    "  #notesRoot .pt-cell{font-size:6.5px;border-radius:2px;}",
    "  #notesRoot .pt-cell b{font-size:7px;}",
    "  #notesRoot .notes-side{position:static;max-height:none;overflow:visible;padding-right:0;}",
    "  #notesRoot .notes-actions{margin-left:0;width:100%;}",
    "  #notesRoot .notes-search{flex:1 1 100%;font-size:16px;}",
    "  #notesRoot .notes-select{max-width:100%;flex:1 1 140px;font-size:16px;}",
    "  #notesRoot .notes-stat{flex:1 1 100%;}",
    "  #notesRoot .notes-textarea{font-size:16px;}",
    "  #notesRoot .notes-btn{min-height:36px;}",
    "  #notesRoot .notes-btn.sm{min-height:34px;}",
    "  #notesRoot .notes-card{padding:12px;}",
    "}",
    /* 窄屏工具栏：3 个下拉合成一行、操作按钮单行横向滚动。
       默认规则下第三个下拉会独占一行、5 个按钮再占一行，工具栏高达 232px。 */
    "@media (max-width:760px){",
        /* flex-basis 用 0 而不是 30%：30%×3 再加两处 gap 就超过 100%，仍然会换行 */
    "  #notesRoot .notes-select{flex:1 1 0;min-width:0;max-width:none;font-size:12px;padding:0 4px;}",
    "  #notesRoot .notes-actions{width:100%;flex-wrap:nowrap;overflow-x:auto;margin-left:0;",
    "    scrollbar-width:none;padding-bottom:1px;}",
    "  #notesRoot .notes-actions::-webkit-scrollbar{display:none;}",
    "  #notesRoot .notes-actions .notes-btn{flex:0 0 auto;}",
    "}",
    "@media (max-width:420px){",
    "  #notesRoot .notes-card-actions .notes-btn{flex:1 1 45%;text-align:center;}",
    "  #notesRoot .notes-actions .notes-btn{flex:1 1 45%;text-align:center;}",
    "}",
    "@media (prefers-reduced-motion:reduce){",
    "  #notesRoot *{transition:none!important;animation:none!important;scroll-behavior:auto!important;}",
    "}"
  ].join("\n");

  function ensureStyle(rootId) {
    var sel = "#" + (rootId || ROOT_ID);
    var css = rootId && rootId !== ROOT_ID ? CSS.split("#notesRoot").join(sel) : CSS;
    if (styleReady && byId(STYLE_ID)) return;
    if (byId(STYLE_ID)) { styleReady = true; return; }
    var head = document.head || document.getElementsByTagName("head")[0] || document.documentElement;
    if (!head) return;
    var el = document.createElement("style");
    el.id = STYLE_ID;
    el.type = "text/css";
    // 老 IE 只认 styleSheet.cssText，这里顺带兼容一下；现代浏览器走 textContent
    if (el.styleSheet) el.styleSheet.cssText = css;
    else el.appendChild(document.createTextNode(css));
    head.appendChild(el);
    styleReady = true;
  }

  // ---------------- 渲染 ----------------
  function buildSkeleton(root) {
    var tools = [
      '<div class="notes-wrap">',
      '  <div class="notes-toolbar">',
      '    <input id="notesSearch" class="notes-search" type="text" autocomplete="off" spellcheck="false"',
      '           placeholder="搜索题目 / 知识点 / 标签 / 摘要">',
      '    <select id="notesCatSel" class="notes-select" title="按类别筛选">',
      '      <option value="">全部类别</option><option value="redox">氧化还原</option>',
      '      <option value="flow">化工流程</option><option value="organic">有机化学</option></select>',
      '    <select id="notesSortSel" class="notes-select" title="排序方式">',
      '      <option value="recent">最近更新</option><option value="review">最多复习</option>',
      '      <option value="starred">收藏优先</option></select>',
      '    <select id="notesTagSel" class="notes-select" title="按标签筛选"><option value="">全部标签</option></select>',
      '    <button class="notes-btn sm quiet" type="button" id="notesResetBtn" data-act="reset-filter" disabled title="当前没有筛选条件">清空筛选</button>',
      /* 统计信息移到卡片标题右侧（见 mount 里的 relocateStat）：
         它原来占着工具栏 230px，把 5 个操作按钮硬挤到了第二行。 */
      '    <span class="notes-stat" id="notesStat"></span>',
      /* 5 个操作按钮与筛选条件同排；视觉上降为"文字链"，
         只在悬停时出底色，避免与「查看/复习」这类主操作抢注意力。 */
      '    <div class="notes-actions">',
      '      <button class="notes-btn sm quiet" type="button" data-act="save-cur" title="把当前解析的题目存进笔记">保存当前题</button>',
      '      <button class="notes-btn sm quiet" type="button" data-act="export-md" title="导出为 Markdown 文件">导出 MD</button>',
      '      <button class="notes-btn sm quiet" type="button" data-act="export-json" title="导出为 JSON 备份">导出 JSON</button>',
      '      <button class="notes-btn sm quiet" type="button" data-act="import-json" title="从 JSON 备份导入">导入 JSON</button>',
      '      <button class="notes-btn sm quiet danger" type="button" data-act="clear" title="清空全部笔记（需二次确认）">清空</button>',
      '    </div>',
      '  </div>',
      '  <div class="notes-err" id="notesErr" hidden></div>',
      '  <div class="notes-warn" id="notesWarn" hidden></div>',
      '  <div class="notes-grid">',
      '    <section class="notes-main">',
      /* 元素详情：点击右侧周期表后在中间版块展开，不跳页、不占侧栏宽度 */
      '      <div id="elDetail" class="el-detail" hidden></div>',
      '      <div id="notesPanel"></div>',
      '      <div id="notesList"></div>',
      '    </section>',
      '    <aside class="notes-side">',
      /* 三个功能各用一个独立的折叠框：它们之间没有从属关系，
         摞在一个 details 里时只能"全开或全关"，想单看热力图就得连周期表一起滚。 */
      '      <details class="notes-fold fold-hist" data-fold="hist" open>',
      '        <summary>历史记录<span class="notes-fold-n" id="notesHistCount"></span></summary>',
      /* 折叠标题右侧已经显示"1 / 30"，这里不再重复写"最近 30 条" */
      '        <div class="notes-fold-body"><div id="notesHist"></div></div>',
      '      </details>',
      '      <details class="notes-fold fold-heat" data-fold="heat" open>',
      '        <summary>做题热力图<span class="notes-fold-n">近一年</span></summary>',
      '        <div class="notes-fold-body"><div id="notesChart"></div></div>',
      '      </details>',
      '      <details class="notes-fold fold-pt" data-fold="pt" open>',
      '        <summary>元素周期表<span class="notes-fold-n">118 种元素</span></summary>',
      '        <div class="notes-fold-body"><div id="ptable"></div></div>',
      '      </details>',
      '    </aside>',
      '  </div>',
      '  <div class="notes-toast" id="notesToast"></div>',
      '</div>'
    ];
    root.innerHTML = tools.join("\n");
  }

  function toast(msg) {
    var el = byId("notesToast");
    if (!el) return;
    el.textContent = String(msg || "");
    el.className = "notes-toast show";
    if (toast.timer) clearTimeout(toast.timer);
    toast.timer = setTimeout(function () {
      try { el.className = "notes-toast"; } catch (e) {}
    }, 2600);
  }

  function renderBanner() {
    var el = byId("notesWarn");
    if (!el) return;
    var msgs = [];
    if (dataWarn) msgs.push("⚠ " + dataWarn);
    if (!persistent) {
      msgs.push("⚠ 当前环境无法持久化（浏览器禁用了本地存储），关闭页面后笔记会丢失。建议用普通窗口、非隐私模式打开，或先导出 JSON 备份。");
    }
    if (notes.length >= NOTES_MAX) msgs.push("⚠ 笔记已达 500 条，请导出后清理");
    el.hidden = msgs.length === 0;
    el.textContent = msgs.join(" ");
  }

  function renderStat() {
    var el = byId("notesStat");
    if (!el) return;
    var st = stats();
    el.textContent = "共 " + st.total + " / " + NOTES_MAX + " 条 · 复习 " + st.reviews +
      " 次 · 收藏 " + st.pinned + " · 错题 " + st.wrong;
  }

  /* 「清空筛选」常驻工具栏：空态里也有一个，
   * 但列表非空时用户找不到它，总得有个随时能退出的出口。
   * 关键：这里绝不能把按钮隐藏（hidden / display:none）—— 一旦它从无到有，
   * 工具栏就会多挤一格并换行，页面上方突然"拉长"一截，正是玩家反馈的那个 bug。
   * 改为常驻占位，用 disabled + 视觉降权表示"当前没有可清空的筛选"。 */
  function renderResetBtn() {
    var el = byId("notesResetBtn");
    if (!el) return;
    var filtering = !!(String(ui.q || "").trim() || ui.tag || ui.category || ui.sortBy !== "recent");
    el.disabled = !filtering;
    el.title = filtering ? "清空搜索与筛选条件" : "当前没有筛选条件";
    if ("hidden" in el) el.hidden = false;
  }

  function renderTagOptions() {
    var sel = byId("notesTagSel");
    if (!sel) return;
    var st = stats();
    var opts = ['<option value="">全部标签</option>'];
    for (var i = 0; i < st.tags.length; i++) {
      var t = st.tags[i];
      opts.push('<option value="' + esc(t.tag) + '">' + esc(t.tag) + " (" + t.count + ")</option>");
    }
    sel.innerHTML = opts.join("");
    // 选中项可能因为删笔记而消失，这时回落到「全部标签」，不能让下拉框指向不存在的值
    var keep = false;
    for (var j = 0; j < st.tags.length; j++) if (st.tags[j].tag === ui.tag) keep = true;
    if (!keep) ui.tag = "";
    sel.value = ui.tag;
  }

  function renderSelects() {
    var cat = byId("notesCatSel"), sort = byId("notesSortSel");
    if (cat) cat.value = ui.category || "";
    if (sort) sort.value = ui.sortBy || "recent";
  }

  function filterNotes() {
    return list({
      keyword: ui.q,
      category: ui.category,
      tag: ui.tag,
      sortBy: ui.sortBy
    });
  }

  function badgeHtml(n) {
    var out = [];
    out.push('<span class="notes-badge plain">' + esc(catLabel(n.category)) + "</span>");
    out.push('<span class="notes-badge ' + (n.verifyPassed ? "ok" : "bad") + '">' +
      (n.verifyPassed ? "✓ 验真通过" : "✗ 未通过") + "</span>");
    out.push('<span class="notes-badge plain">' + esc(levelLabel(n.matchLevel)) + "</span>");
    if (n.wrong) out.push('<span class="notes-badge bad">错题</span>');
    if (n.reviewCount) out.push('<span class="notes-badge plain">复习 ' + (Number(n.reviewCount) || 0) + " 次</span>");
    return out.join("");
  }

  function tagsHtml(n) {
    var tags = arrOfStr(n.tags);   // 去空去重：脏数据不该渲染成一排空的 "#" 芯片
    if (!tags.length) return "";
    var out = ['<div class="notes-tags">'];
    for (var i = 0; i < tags.length; i++) {
      out.push('<span class="notes-tag" data-act="tag" data-tag="' + esc(tags[i]) + '" title="按此标签筛选">#' +
        esc(tags[i]) + "</span>");
    }
    out.push("</div>");
    return out.join("");
  }

  function kpHtml(n) {
    var kps = n.knowledgePoints || [];
    if (!kps.length) return "";
    var out = ['<div class="notes-kps"><span class="notes-badge plain">知识点</span>'];
    for (var i = 0; i < Math.min(kps.length, 6); i++) {
      out.push('<span class="notes-kp">' + esc(kps[i]) + "</span>");
    }
    out.push("</div>");
    return out.join("");
  }

  function cardHtml(n) {
    var id = esc(n.id);
    var isEditing = editingId === n.id;
    var open = !!expanded[n.id] || isEditing;
    var draft = editDraft != null ? editDraft : (n.note || "");
    var tagDraft = editTagDraft != null ? editTagDraft : n.tags.join(", ");

    var body;
    if (isEditing) {
      body = '<div class="notes-edit">' +
        '<textarea id="notesEdit" class="notes-textarea" placeholder="写下这题的思路、易错点、下次怎么避免…">' +
        esc(draft) + "</textarea>" +
        '<input id="notesEditTags" class="notes-input" type="text" value="' + esc(tagDraft) +
        '" placeholder="标签，用逗号分隔（如：氧化剂判断, 半反应）">' +
        '<div class="notes-edit-actions">' +
        '<button class="notes-btn primary sm" type="button" data-act="save-edit" data-id="' + id + '">保存</button>' +
        '<button class="notes-btn sm" type="button" data-act="cancel-edit" data-id="' + id + '">取消</button>' +
        "</div></div>";
    } else if (n.note) {
      body = '<div class="notes-note">' + esc(n.note).replace(/\r?\n/g, "<br>") + "</div>";
    } else {
      body = '<div class="notes-note quiet">还没有写笔记，点「编辑笔记」补充思路或易错点。</div>';
    }

    var delLabel = pendingDel === n.id ? "确认删除？" : "删除";
    // 确认删除时给实心警示底色，其余时刻跟其它次要操作一样是文字链
    var delCls = pendingDel === n.id ? "notes-btn sm danger confirm" : "notes-btn sm quiet danger";
    var created = isNum(n.createdAt) ? n.createdAt : n.ts;
    var reviewed = isNum(n.lastReviewedAt) ? (" · 上次复习 " + fmtShort(n.lastReviewedAt)) : "";

    return '<div class="notes-card' + (open ? " open" : "") + (n.starred || n.pinned ? " pinned" : "") +
      (n.wrong ? " wrong" : "") + '" data-id="' + id + '">' +
      '<div class="notes-card-head" data-act="toggle" data-id="' + id + '" role="button" tabindex="0"' +
      ' aria-expanded="' + (open ? "true" : "false") + '">' +
      '<div class="notes-card-title">' + esc(cut(n.question, 40) || "（未记录题目）") +
      '<div class="notes-card-sub"><span>' + esc(catLabel(n.category)) + "</span><span>" +
      esc(fmtTime(created)) + "</span></div>" +
      "</div>" +
      '<button class="notes-star' + (n.starred || n.pinned ? " on" : "") + '" type="button" data-act="star" data-id="' +
      id + '" title="' + (n.starred ? "取消收藏" : "收藏") + '" aria-label="收藏">' +
      (n.starred || n.pinned ? "★" : "☆") + "</button>" +
      '<div class="notes-card-chev">' + (open ? "▾" : "▸") + "</div>" +
      "</div>" +
      '<div class="notes-eq">' + esc(n.equation || "（无方程式）") + "</div>" +
      '<div class="notes-summary">' + esc(n.summary || summarize(n)) + "</div>" +
      /* 收起态只保留上面三行；知识点、标签、创建/更新时间、笔记正文都放进 .notes-detail，
         点标题展开才显示 —— 一张卡原来有 9 行、376px 高，一屏只看得到 2 张。 */
      '<div class="notes-detail">' +
      '<div class="notes-badges">' + badgeHtml(n) + "</div>" +
      kpHtml(n) +
      tagsHtml(n) +
      '<div class="notes-meta">创建 ' + esc(fmtTime(created)) + " · 更新 " + esc(fmtTime(n.updatedAt)) +
      " · 复习 " + ((Number(n.reviewCount) || 0)) + " 次" + reviewed +
      (n.reactionId ? " · 反应 " + esc(n.reactionId) : "") + "</div>" +
      body +
      "</div>" +
      /* 动作行常驻：主操作保留按钮形态，其余 4 个降为文字链，
         视觉上不再与「查看/复习」抢注意力。 */
      '<div class="notes-card-actions">' +
      '<button class="notes-btn primary sm" type="button" data-act="review" data-id="' + id + '">查看 / 复习</button>' +
      '<span class="notes-actions-sep"></span>' +
      '<button class="notes-btn sm quiet" type="button" data-act="' + (isEditing ? "cancel-edit" : "edit") + '" data-id="' + id + '">' +
      (isEditing ? "收起编辑" : "编辑笔记") + "</button>" +
      '<button class="notes-btn sm quiet" type="button" data-act="edit-tags" data-id="' + id + '">标签</button>' +
      '<button class="notes-btn sm quiet" type="button" data-act="wrong" data-id="' + id + '">' +
      (n.wrong ? "取消错题" : "标记错题") + "</button>" +
      '<button class="' + delCls + '" type="button" data-act="del" data-id="' + id + '">' + delLabel + "</button>" +
      "</div></div>";
  }

  function emptyHtml() {
    var filtering = !!(String(ui.q || "").trim() || ui.tag || ui.category || ui.sortBy !== "recent");
    if (filtering) {
      return '<div class="notes-empty">没有匹配的笔记。换个关键词，或清空筛选看看全部。<br>' +
        '<button class="notes-btn sm" type="button" data-act="reset-filter">清空筛选</button></div>';
    }
    return '<div class="notes-empty">还没有笔记，去解析一道题吧。<br>' +
      '<span class="notes-hint">解析一道题后会自动收进这里；也可以点上方「保存当前题目」，或导入之前导出的 JSON 备份。</span>' +
      '<br><button class="notes-btn sm" type="button" data-act="go-parse">去解析一道题</button></div>';
  }

  function renderList() {
    var el = byId("notesList");
    if (!el) return;
    renderResetBtn();
    var arr = filterNotes();
    if (!arr.length) {
      el.innerHTML = emptyHtml();
      return;
    }
    var out = [];
    for (var i = 0; i < arr.length; i++) out.push(cardHtml(arr[i]));
    el.innerHTML = out.join("");
  }

  function renderPanel() {
    var el = byId("notesPanel");
    if (!el) return;
    if (!panelId) { el.innerHTML = ""; return; }
    var n = findNote(panelId);
    if (!n) { panelId = null; el.innerHTML = ""; return; }
    /* 重绘时必须优先用草稿：面板是「原题已入库、补充笔记」的表单，
     * 而「标记错题 / 收藏 / 删除」任何一次操作都会触发 renderAll。
     * 早先直接拿存储值回填，用户刚敲进去的笔记和标签就被冲回旧值，
     * 再点一次「保存」等于把旧标签又写回去 —— 表现就是"标记错题后题目标签异常"。 */
    var noteVal = panelDraft.note != null ? panelDraft.note : (n.note || "");
    var tagsVal = panelDraft.tags != null ? panelDraft.tags : n.tags.join(", ");
    /* 勾选状态永远取自记录本身：面板是"这条笔记的编辑视图"，
     * 而卡片上的「标记错题」改的也是同一个字段。若让草稿优先，
     * 卡片刚改完就被回填成旧勾选，用户会看到标记"自己变回去"。 */
    var wrongVal = !!n.wrong;
    var html = '<div class="notes-panel notes-panel-form">' +
      '<h3>保存笔记 <span>已存入笔记列表，可补充下面的内容</span></h3>' +
      '<div class="notes-q">' + esc(cut(n.question, 90) || "（未记录题目）") + "</div>" +
      '<textarea id="notesPanelNote" class="notes-textarea" placeholder="我的笔记：这题的思路、踩了什么坑…">' +
      esc(noteVal) + "</textarea>" +
      '<input id="notesPanelTags" class="notes-input" type="text" value="' + esc(tagsVal) +
      '" placeholder="标签，用逗号分隔">' +
      '<label class="notes-check"><input type="checkbox" id="notesPanelWrong"' + (wrongVal ? " checked" : "") +
      "> 标记为错题</label>" +
      '<div class="notes-edit-actions">' +
      '<button class="notes-btn primary sm" type="button" data-act="panel-save">保存</button>' +
      '<button class="notes-btn sm" type="button" data-act="panel-cancel">关闭</button>' +
      "</div>" +
      (persistent ? "" : '<div class="notes-hint">⚠ 当前环境无法持久化，关闭页面后这条会丢失。</div>') +
      "</div>";
    el.innerHTML = html;
  }

  /* 把面板里未保存的输入读进草稿，供下一次重绘回填；换笔记时由 resetPanelDraft 清空。
   * 注意：这里只采集两个文本输入。勾选框（标记为错题）走的是「记录本身」，
   * 卡片上的「标记错题 / 取消错题」改的也是同一个字段 ——
   * 如果重绘时拿旧勾选值回填，刚点在卡片上的标记就会被它悄悄撤销。
   * 勾选框只在用户亲手改动时才写进草稿（见 onInput）。 */
  function capturePanelDraft() {
    if (!panelId) return;
    var ta = byId("notesPanelNote"), ti = byId("notesPanelTags");
    if (ta) panelDraft.note = ta.value;
    if (ti) panelDraft.tags = ti.value;
  }
  function resetPanelDraft() { panelDraft = { note: null, tags: null }; }

  function renderHistory() {
    var el = byId("notesHist");
    var cnt = byId("notesHistCount");
    if (cnt) cnt.textContent = hist.length ? hist.length + " / " + HIST_MAX : "";
    if (!el) return;
    if (!hist.length) {
      el.innerHTML = '<div class="notes-hist-empty">还没有历史记录。每解析一道题就会记一条（同一道题只留最新一次）。</div>';
      return;
    }
    var out = ['<ul class="notes-hist">'];
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      out.push('<li data-act="hist-use" data-idx="' + i + '" title="点击把这道题填回输入框">' +
        '<div class="notes-hist-q">' + esc(cut(h.q, 46)) + "</div>" +
        '<div class="notes-hist-meta">' + esc(fmtShort(h.ts)) + " · " + esc(h.model || "—") +
        (h.verifyPassed ? " · ✓" : " · ✗") + "</div></li>");
    }
    out.push("</ul>");
    el.innerHTML = out.join("");
  }

  /* ---------- 贡献热力图（GitHub 风格） ----------
   * 每格一天，一列一周（周日在最上），颜色深浅 = 当天新增/更新的笔记数。
   * 按周对齐的关键：末尾要补到本周六，否则最后一列只有几天，看起来像"缺失"。
   * 数据来自 stats().byDay（按 updatedAt 归日），与下面「历史记录」同源。 */
  /* 一列 = 一周。面板宽度只有 ~290px，塞 53 列的话每格不到 4px，根本看不出深浅；
   * 所以默认按可用宽度自动取最近若干周（约半年），想看整年再点「看全年」（横向滚动）。
   * 这比强行压缩格子好：GitHub 自己在窄屏也是少显示几周。 */
  var HEAT_CELL = 12, HEAT_GAP = 2;   // 与 CSS 里的 --cell / --gap 保持一致

  function renderChart() {
    var el = byId("notesChart");
    if (!el) return;
    var st = stats();
    var map = {};
    for (var i = 0; i < st.byDay.length; i++) map[st.byDay[i].date] = st.byDay[i].count;

    /* 可用宽度 → 能放几列（每列 = 1 格 + 1 间隙）。
     * 必须量 #notesChart 自己的宽度：它的父级 .notes-panel 还有 16px 左右内边距，
     * 用父级 clientWidth 会算多一列（实测多出 15px，最后一列露在视野外）。 */
    var avail = 0;
    try {
      avail = el.clientWidth || (el.parentNode ? el.parentNode.clientWidth : 0);
    } catch (e) { avail = 0; }
    if (!avail || avail < 60) avail = 288;   // 尚未布局（隐藏视图里）时用经验值兜底
    /* 减 4px 安全余量：面板本身有 1px 边框、内部还有 padding，
     * 用满 clientWidth 会算多一列，最后一列被挤到视野外（实测多出 29px）。 */
    var fitWeeks = Math.floor((avail - 4 + HEAT_GAP) / (HEAT_CELL + HEAT_GAP));
    var weeks = heatFullYear ? 53 : Math.max(6, Math.min(53, fitWeeks));

    // 网格右边界：本周六；左边界：从右边界往前 weeks 周，并落在周日
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    var end = new Date(now.getTime() + (6 - now.getDay()) * 86400000);   // 本周六
    var start = new Date(end.getTime() - (weeks * 7 - 1) * 86400000);
    start = new Date(start.getTime() - start.getDay() * 86400000);       // 回退到那一周的周日

    function keyOf(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }

    var days = [], cur = new Date(start), total = 0, activeDays = 0;
    var todayKey = keyOf(now);
    while (cur.getTime() <= end.getTime()) {
      var k = keyOf(cur);
      var c = map[k] || 0;
      var future = cur.getTime() > now.getTime();
      if (!future) {
        total += c;
        if (c > 0) activeDays++;
      }
      days.push({ date: k, count: c, future: future, today: k === todayKey,
        label: (cur.getMonth() + 1) + "月" + cur.getDate() + "日" });
      cur = new Date(cur.getTime() + 86400000);
    }

    /* 分级：按"当前窗口内的实际分布"自适应，而不是写死 1/3/6。
     * 写死阈值的问题：刚开始用的人每天只有 1~2 条，整张图会全是同一个最浅档，
     * 看起来像"没数据"；而刷题多的人又可能全部堆到最深档。
     * 这里先看有记录的日子里的最大条数 maxN，再把它均分成 4 档：
     *   maxN=1 → 1 条即最深档（一眼能看出"今天做过了"）
     *   maxN=8 → 1~2 / 3~4 / 5~6 / 7~8
     * 这样无论数据多少，四档颜色都用得上。 */
    var maxN = 0;
    for (var mi = 0; mi < days.length; mi++) if (!days[mi].future && days[mi].count > maxN) maxN = days[mi].count;
    function level(c) {
      if (!c) return 0;
      // 只有零星记录时直接给最深色：1 条也是"今天做过了"，不该只染最浅一档
      if (maxN <= 1) return 4;
      var lv = Math.ceil(c / maxN * 4);   // 按窗口内最大值均分四段
      return lv < 1 ? 1 : (lv > 4 ? 4 : lv);
    }

    /* 月刻度只在该月第一列标一次，并且两列以内不重复标：
     * 面板窄时一个月只占 3~4 列，紧挨着的两个标签（"7月""8月"）会粘在一起。 */
    var totalWeeks = Math.ceil(days.length / 7);
    var monthCells = [], lastMonth = -1, lastLabeledCol = -99;
    for (var w = 0; w < totalWeeks; w++) {
      var first = days[w * 7];
      var m = parseInt(first.date.slice(5, 7), 10);
      if (m !== lastMonth && (w - lastLabeledCol) >= 3) {
        monthCells.push(m + "月");
        lastLabeledCol = w;
      } else {
        monthCells.push(null);
      }
      if (m !== lastMonth) lastMonth = m;
    }

    var out = ['<div class="notes-heat' + (heatFullYear ? " full" : "") + '">'];
    out.push('<div class="notes-heat-scroll"><div>');
    out.push('<div class="notes-heat-months">');
    for (var w2 = 0; w2 < monthCells.length; w2++) {
      out.push('<span>' + (monthCells[w2] ? esc(monthCells[w2]) : "") + '</span>');
    }
    out.push('</div>');
    out.push('<div class="notes-heat-grid" role="img" aria-label="最近' + (heatFullYear ? "一年" : "一段时间") + '的做题记录，共 ' + total + ' 条">');
    for (var d2 = 0; d2 < days.length; d2++) {
      var it = days[d2];
      var lv = level(it.count);
      var cls = "notes-cell" + (it.future ? " future" : (lv ? " l" + lv : "")) + (it.today ? " today" : "");
      var tip = it.future ? "" : (it.label + " · " + (it.count ? it.count + " 条" : "没有记录"));
      out.push('<div class="' + cls + '"' + (tip ? ' title="' + esc(tip) + '"' : '') + '></div>');
    }
    out.push('</div></div></div>');

    out.push('<div class="notes-heat-foot"><span>共 ' + total + ' 条 · ' + activeDays + ' 天有记录</span>');
    out.push('<span class="notes-heat-legend">少<i></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i>多</span></div>');
    // 宽度够放全年时不必给切换按钮
    if (fitWeeks < 53) {
      out.push('<button class="notes-btn sm" type="button" data-act="heat-toggle" style="margin-top:6px">' +
        (heatFullYear ? "只看最近几周" : "看全年（可横向滚动）") + '</button>');
    }
    out.push('</div>');
    el.innerHTML = out.join("");

    /* 切到「全年」后必须把视口移到最新一端：
     * 否则 scrollLeft 停在 0，看到的是去年那段（多半没记录）的空白 ——
     * 格子数明明从 161 变成 371，用户却觉得"点了没反应"。
     * 赋值要放到下一帧：innerHTML 刚写完时新内容还没布局，
     * 此刻读到的 scrollWidth 仍是旧值，赋进去会被浏览器夹回 0。 */
    try {
      var sc = el.querySelector(".notes-heat-scroll");
      if (sc) {
        var toEnd = function () { sc.scrollLeft = heatFullYear ? sc.scrollWidth : 0; };
        toEnd();
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(toEnd);
      }
    } catch (e) {}
  }

  /* ==================================================================
   * 小型元素周期表
   * 数据：原子序数 + 符号 + 中文名 + 分区类别。
   * 只放符号（格子太小放不下中文名），中文名与序数走 title 与悬停态。
   * 布局：主表 7 行 × 18 列；镧系（57-71）与锕系（89-103）按惯例
   * 抽出来单独放两行，主表里对应位置留占位，避免整表被撑成 32 行。
   * ================================================================ */
  var PT_ELEMENTS = [
    [1,"H","氢","非金属",1,1],[2,"He","氦","稀有气体",1,18],
    [3,"Li","锂","碱金属",2,1],[4,"Be","铍","碱土金属",2,2],[5,"B","硼","类金属",2,13],
    [6,"C","碳","非金属",2,14],[7,"N","氮","非金属",2,15],[8,"O","氧","非金属",2,16],
    [9,"F","氟","卤素",2,17],[10,"Ne","氖","稀有气体",2,18],
    [11,"Na","钠","碱金属",3,1],[12,"Mg","镁","碱土金属",3,2],[13,"Al","铝","贫金属",3,13],
    [14,"Si","硅","类金属",3,14],[15,"P","磷","非金属",3,15],[16,"S","硫","非金属",3,16],
    [17,"Cl","氯","卤素",3,17],[18,"Ar","氩","稀有气体",3,18],
    [19,"K","钾","碱金属",4,1],[20,"Ca","钙","碱土金属",4,2],[21,"Sc","钪","过渡金属",4,3],
    [22,"Ti","钛","过渡金属",4,4],[23,"V","钒","过渡金属",4,5],[24,"Cr","铬","过渡金属",4,6],
    [25,"Mn","锰","过渡金属",4,7],[26,"Fe","铁","过渡金属",4,8],[27,"Co","钴","过渡金属",4,9],
    [28,"Ni","镍","过渡金属",4,10],[29,"Cu","铜","过渡金属",4,11],[30,"Zn","锌","过渡金属",4,12],
    [31,"Ga","镓","贫金属",4,13],[32,"Ge","锗","类金属",4,14],[33,"As","砷","类金属",4,15],
    [34,"Se","硒","非金属",4,16],[35,"Br","溴","卤素",4,17],[36,"Kr","氪","稀有气体",4,18],
    [37,"Rb","铷","碱金属",5,1],[38,"Sr","锶","碱土金属",5,2],[39,"Y","钇","过渡金属",5,3],
    [40,"Zr","锆","过渡金属",5,4],[41,"Nb","铌","过渡金属",5,5],[42,"Mo","钼","过渡金属",5,6],
    [43,"Tc","锝","过渡金属",5,7],[44,"Ru","钌","过渡金属",5,8],[45,"Rh","铑","过渡金属",5,9],
    [46,"Pd","钯","过渡金属",5,10],[47,"Ag","银","过渡金属",5,11],[48,"Cd","镉","过渡金属",5,12],
    [49,"In","铟","贫金属",5,13],[50,"Sn","锡","贫金属",5,14],[51,"Sb","锑","类金属",5,15],
    [52,"Te","碲","类金属",5,16],[53,"I","碘","卤素",5,17],[54,"Xe","氙","稀有气体",5,18],
    [55,"Cs","铯","碱金属",6,1],[56,"Ba","钡","碱土金属",6,2],
    [72,"Hf","铪","过渡金属",6,4],[73,"Ta","钽","过渡金属",6,5],[74,"W","钨","过渡金属",6,6],
    [75,"Re","铼","过渡金属",6,7],[76,"Os","锇","过渡金属",6,8],[77,"Ir","铱","过渡金属",6,9],
    [78,"Pt","铂","过渡金属",6,10],[79,"Au","金","过渡金属",6,11],[80,"Hg","汞","过渡金属",6,12],
    [81,"Tl","铊","贫金属",6,13],[82,"Pb","铅","贫金属",6,14],[83,"Bi","铋","贫金属",6,15],
    [84,"Po","钋","类金属",6,16],[85,"At","砹","卤素",6,17],[86,"Rn","氡","稀有气体",6,18],
    [87,"Fr","钫","碱金属",7,1],[88,"Ra","镭","碱土金属",7,2],
    [104,"Rf","𬬻","过渡金属",7,4],[105,"Db","𬭊","过渡金属",7,5],[106,"Sg","𬭳","过渡金属",7,6],
    [107,"Bh","𬭛","过渡金属",7,7],[108,"Hs","𬭶","过渡金属",7,8],[109,"Mt","鿏","过渡金属",7,9],
    [110,"Ds","𨭎","过渡金属",7,10],[111,"Rg","𬬭","过渡金属",7,11],[112,"Cn","鿔","过渡金属",7,12],
    [113,"Nh","鿭","贫金属",7,13],[114,"Fl","𫓧","贫金属",7,14],[115,"Mc","镆","贫金属",7,15],
    [116,"Lv","𫟼","贫金属",7,16],[117,"Ts","石田","卤素",7,17],[118,"Og","鿫","稀有气体",7,18]
  ];
  /* 镧系 / 锕系：单独两行，宽 15 格。 */
  var PT_LANTHANIDES = [
    [57,"La","镧"],[58,"Ce","铈"],[59,"Pr","镨"],[60,"Nd","钕"],[61,"Pm","钷"],[62,"Sm","钐"],
    [63,"Eu","铕"],[64,"Gd","钆"],[65,"Tb","铽"],[66,"Dy","镝"],[67,"Ho","钬"],[68,"Er","铒"],
    [69,"Tm","铥"],[70,"Yb","镱"],[71,"Lu","镥"]
  ];
  var PT_ACTINIDES = [
    [89,"Ac","锕"],[90,"Th","钍"],[91,"Pa","镤"],[92,"U","铀"],[93,"Np","镎"],[94,"Pu","钚"],
    [95,"Am","镅"],[96,"Cm","锔"],[97,"Bk","锫"],[98,"Cf","锎"],[99,"Es","锿"],[100,"Fm","镄"],
    [101,"Md","钔"],[102,"No","锘"],[103,"Lr","铹"]
  ];
  var PT_CLASS = {
    "碱金属":"alkali","碱土金属":"alkaline","过渡金属":"transition","贫金属":"post",
    "类金属":"metalloid","非金属":"nonmetal","卤素":"halogen","稀有气体":"noble",
    "镧系":"lanthanide","锕系":"actinide"
  };
  var PT_LEGEND = [
    ["碱金属","alkali"],["碱土金属","alkaline"],["过渡金属","transition"],["贫金属","post"],
    ["类金属","metalloid"],["非金属","nonmetal"],["卤素","halogen"],["稀有气体","noble"]
  ];

  /* 面板只有 ~290px 宽，18 列摊下来每格约 14px：放"符号 + 序数"两行会糊成一团。
   * 所以面上只留符号（一眼能认出 Fe、Na 这些常用元素就够），
   * 序号与中文名放进 title，并用 ::after 在悬停时浮出完整信息。 */
  function ptCellHTML(z, sym, name, cls) {
    var title = z + " " + name + "（" + sym + "）";
    return '<div class="pt-cell ' + cls + '" title="' + esc(title) + '" ' +
      'data-z="' + z + '" data-sym="' + esc(sym) + '" data-name="' + esc(name) + '">' +
      '<b>' + esc(sym) + '</b></div>';
  }

  function renderPeriodic() {
    var el = byId("ptable");
    if (!el) return;
    // 定位表：(周期, 族) → 元素
    var byPos = {};
    PT_ELEMENTS.forEach(function (e) { byPos[e[4] + "-" + e[5]] = e; });
    var out = ['<div class="ptable" role="img" aria-label="元素周期表">'];
    for (var r = 1; r <= 7; r++) {
      for (var c = 1; c <= 18; c++) {
        // 第 6/7 周期第 3 族是镧系/锕系的占位
        if ((r === 6 || r === 7) && c === 3) {
          var tag = r === 6 ? "La-Lu" : "Ac-Lr";
          // 占位格只画三个点，不写元素符号 —— 写成 Lu/Ac 会让人以为主表第 3 族真的放着 Lu
          out.push('<div class="pt-cell blank lu" title="' + (r === 6 ? "镧系 57-71，见下方第一行" : "锕系 89-103，见下方第二行") + '">' +
            '<b>···</b></div>');
          continue;
        }
        var e = byPos[r + "-" + c];
        if (!e) { out.push('<div class="pt-cell blank"></div>'); continue; }
        out.push(ptCellHTML(e[0], e[1], e[2], "c-" + (PT_CLASS[e[3]] || "unknown")));
      }
    }
    out.push("</div>");
    // 镧系 / 锕系两行：左侧留 2 格空白对齐主表第 3 族
    function row(list, cls) {
      var h = ['<div class="ptable" style="margin-top:2px">'];
      h.push('<div class="pt-cell blank"></div><div class="pt-cell blank"></div>');
      for (var i = 0; i < 15; i++) {
        var x = list[i];
        h.push(x ? ptCellHTML(x[0], x[1], x[2], cls) : '<div class="pt-cell blank"></div>');
      }
      h.push('<div class="pt-cell blank"></div>');   // 第 18 列留空
      h.push("</div>");
      return h.join("");
    }
    out.push(row(PT_LANTHANIDES, "c-lanthanide"));
    out.push(row(PT_ACTINIDES, "c-actinide"));
    out.push('<div class="pt-legend">');
    PT_LEGEND.forEach(function (x) {
      out.push('<span><i class="' + "c-" + x[1] + '"></i>' + esc(x[0]) + '</span>');
    });
    out.push("</div>");
    out.push('<div class="pt-note">悬停任意元素可看序号与中文名；镧系 57-71、锕系 89-103 单独排在下方两行。</div>');
    out.push('<div class="pt-tip" id="ptTip" aria-hidden="true"></div>');
    el.innerHTML = out.join("");
    bindPeriodicTip();
  }

  /* ==================================================================
   * 元素详情：点周期表 → 中间版块展开这个元素的电子排布 / 3D 电子云 /
   * 常见产物 / 高中相关反应。数据来自 js/element-kb.js（离线、真实数据）。
   * ================================================================ */
  var elAtom = null;            // 当前 3D 原子实例
  var elSelectedZ = null;       // 当前选中的元素序号

  var elHighlight = -1;        // 当前高亮的电子层
  var elCurrentShells = 0;     // 当前元素的电子层数

  /* 设置高亮层：同时更新 3D 与右侧行的选中态。
   * i=-1 表示取消高亮。 */
  function setShellHighlight(i) {
    elHighlight = (typeof i === "number" && i >= 0) ? i : -1;
    if (elAtom && elAtom.setHighlight) elAtom.setHighlight(elHighlight);
    var rows = document.querySelectorAll("#elDetail .el-shell");
    for (var k = 0; k < rows.length; k++) {
      rows[k].classList.toggle("on", Number(rows[k].getAttribute("data-shell")) === elHighlight);
    }
  }

  function closeElDetail() {
    hideProdTip();
    var box = byId("elDetail");
    if (!box) return;
    box.hidden = true;
    box.innerHTML = "";
    if (elAtom) { elAtom.stop(); elAtom = null; }
    elSelectedZ = null;
    elHighlight = -1;
    elCurrentShells = 0;
    var cells = document.querySelectorAll("#ptable .pt-cell.sel");
    for (var i = 0; i < cells.length; i++) cells[i].classList.remove("sel");
  }

  function shellNames(n) {
    return ["K", "L", "M", "N", "O", "P", "Q"].slice(0, n);
  }

  /* ---------- 产物悬停预览 ----------
   * 用一个共享浮层（而非每个 chip 一个 ::after）：
   *   - chip 数量多，逐个生成伪元素会拖慢渲染
   *   - 浮层贴边时可以按容器宽度收回，不会撑出横向滚动条
   * 交互：鼠标进入 chip 或键盘聚焦 → 显示；移出/失焦/滚动 → 隐藏。
   */
  var prodTipEl = null;
  var prodTipLastShow = 0;   // 浮层最近一次被打开的时间戳
  function ensureProdTip() {
    var box = byId("elDetail");
    if (!box) return null;
    var tip = document.getElementById("elProdTip");
    if (!tip) {
      tip = document.createElement("div");
      tip.id = "elProdTip";
      tip.className = "el-prod-tip";
      tip.setAttribute("aria-hidden", "true");
      // 挂在 body 下更稳：不会被卡片/滚动容器的 overflow 裁掉
      document.body.appendChild(tip);
    }
    prodTipEl = tip;
    return tip;
  }
  function hideProdTip() {
    var t = document.getElementById("elProdTip");
    if (t) { t.className = "el-prod-tip"; t.__owner = null; }
  }
  function showProdTip(chip) {
    var tip = ensureProdTip();
    if (!tip || !chip) return;
    var raw = chip.getAttribute("data-look");
    if (!raw) return;
    var lk;
    try { lk = JSON.parse(raw); } catch (e) { return; }
    var name = chip.getAttribute("data-name") || "";
    tip.innerHTML =
      '<div class="pt-head"><b>' + esc(name) + '</b></div>' +
      '<div class="pt-rows">' +
        '<div class="pt-row"><span>形态</span><b>' + esc(lk.state || "—") + '</b></div>' +
        '<div class="pt-row"><span>颜色</span><b>' +
          '<i class="pt-dot" style="background:' + esc(colorSwatch(lk.color)) + '"></i>' +
          esc(lk.color || "—") + '</b></div>' +
        '<div class="pt-row"><span>气味</span><b>' + esc(lk.odor || "—") + '</b></div>' +
      '</div>' +
      (lk.note ? '<div class="pt-note">' + esc(lk.note) + '</div>' : '');
    tip.className = "el-prod-tip show";
    tip.__owner = chip;
    prodTipLastShow = Date.now();

    // 定位：默认在 chip 上方居中；贴边时向内收
    var r = chip.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var vw = window.innerWidth, vh = window.innerHeight;
    var left = r.left + r.width / 2 - tw / 2;
    left = Math.max(8, Math.min(vw - tw - 8, left));
    var top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;          // 上方放不下就放下面
    if (top + th > vh - 8) top = Math.max(8, vh - th - 8);
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  }
  function bindProductPreview() {
    var box = byId("elDetail");
    if (!box || box.__previewBound) return;
    box.__previewBound = true;
    function chipOf(el) { return el && el.closest ? el.closest(".el-chip-look") : null; }

    /* 触屏与鼠标走完全不同的路径，互不干扰：
     *   触屏（无 hover）：点击 → 在 chip 下方就地展开一张说明卡（非浮层），
     *                     再点一次收起。没有浮层就没有定位/滚动/合成事件的问题。
     *   鼠标（有 hover）：悬停 → 浮层；移开 → 收起（原有体验）。
     * 用能力检测分流，而不是靠事件时序猜测。 */
    var canHover = false;
    try { canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch (e) {}

    if (canHover) {
      box.addEventListener("mouseover", function (e) {
        var chip = chipOf(e.target);
        if (chip) showProdTip(chip);
      });
      box.addEventListener("mouseout", function (e) {
        var chip = chipOf(e.target);
        if (!chip) return;
        var to = e.relatedTarget;
        if (to && chip.contains(to)) return;
        hideProdTip();
      });
      box.addEventListener("focusin", function (e) {
        var chip = chipOf(e.target);
        if (chip) showProdTip(chip);
      });
      box.addEventListener("focusout", hideProdTip);
      var onScrollHide = function () { hideProdTip(); };
      var mc0 = document.querySelector("#notesRoot .main-col") || document.querySelector(".main-col");
      if (mc0) mc0.addEventListener("scroll", onScrollHide, { passive: true });
      window.addEventListener("scroll", onScrollHide, { passive: true });
      return;   // 鼠标设备到此为止，不再绑点击
    }

    /* ---------- 触屏：内联展开 ---------- */
    box.addEventListener("click", function (e) {
      var chip = chipOf(e.target);
      if (!chip) return;
      // 已经展开在同一块 → 收起
      if (chip.getAttribute("aria-expanded") === "true") {
        collapseInline();
        return;
      }
      collapseInline();
      expandInline(chip);
    });
  }

  /* 触屏内联卡片：插在 chip 所在的 .el-chips 之后，随文档流排布，
   * 不涉及 fixed 定位，也就不会被滚动/合成事件影响。 */
  function collapseInline() {
    var old = document.getElementById("elProdInline");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var open = document.querySelectorAll("#elDetail .el-chip-look[aria-expanded='true']");
    for (var i = 0; i < open.length; i++) open[i].setAttribute("aria-expanded", "false");
  }
  function expandInline(chip) {
    var raw = chip.getAttribute("data-look");
    if (!raw) return;
    var lk;
    try { lk = JSON.parse(raw); } catch (e) { return; }
    var name = chip.getAttribute("data-name") || "";
    var card = document.createElement("div");
    card.id = "elProdInline";
    card.className = "el-prod-inline";
    card.innerHTML =
      '<div class="pi-head"><b>' + esc(name) + '</b>' +
      '<button type="button" class="pi-x" aria-label="收起">×</button></div>' +
      '<div class="pi-rows">' +
        '<div class="pi-row"><span>形态</span><b>' + esc(lk.state || "—") + '</b></div>' +
        '<div class="pi-row"><span>颜色</span><b>' +
          '<i class="pt-dot" style="background:' + esc(colorSwatch(lk.color)) + '"></i>' +
          esc(lk.color || "—") + '</b></div>' +
        '<div class="pi-row"><span>气味</span><b>' + esc(lk.odor || "—") + '</b></div>' +
      '</div>' +
      (lk.note ? '<div class="pi-note">' + esc(lk.note) + '</div>' : "");
    var host = chip.parentNode;
    if (host && host.parentNode) host.parentNode.insertBefore(card, host.nextSibling);
    chip.setAttribute("aria-expanded", "true");
    var x = card.querySelector(".pi-x");
    if (x) x.addEventListener("click", function (ev) { ev.stopPropagation(); collapseInline(); });
  }

  /* 把一条产物字符串拆成可独立预览的物质：
   *   "FeO、Fe₂O₃、Fe₃O₄（氧化物）"
   *     → [{bare:'FeO',text:'FeO',look:…}, {bare:'Fe₂O₃',…}, …]
   * 括号里的补充说明（氧化物 / 白色沉淀 / 铁红，颜料）跟随最后一个物质，
   * 但预览查询只用 bare 化学式。 */
  function splitProduct(p) {
    var raw = String(p == null ? "" : p).trim();
    if (!raw) return [];
    // 拆出尾部括号注释
    var tail = "";
    var m = /[（(]([^）)]*)[）)]\s*$/.exec(raw);
    if (m) { tail = m[1]; raw = raw.slice(0, m.index).trim(); }
    var parts = raw.split(/[、,，]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) return [];
    var LK = (typeof window !== "undefined") ? window.HWSubstanceLook : null;
    return parts.map(function (bare, i) {
      var text = bare;
      if (i === parts.length - 1 && tail) text += "（" + tail + "）";
      return { bare: bare, text: text, look: LK && LK.look ? LK.look(bare) : null };
    });
  }

  /* 颜色名 → 小圆点色值。只覆盖课本里出现过的常见颜色词，
   * 复合描述（"白色固体 / 蓝色溶液"）取第一个能识别的颜色。 */
  function colorSwatch(color) {
    var c = String(color == null ? "" : color);
    var MAP = [
      ["无色", "#eef1ef"], ["白色", "#f3f4f3"], ["银白色", "#d9dcdb"], ["青白色", "#cfd6d2"],
      ["灰黑色", "#5b6361"], ["黑色", "#2e3331"], ["灰绿", "#8fa39a"],
      ["淡黄色", "#f2e6a8"], ["黄色", "#e8c94a"], ["红棕色", "#9d5b37"],
      ["棕黄", "#b98a3f"], ["棕黑", "#4a3a30"], ["红褐色", "#8a4a3c"],
      ["砖红", "#a85238"], ["紫红", "#7d2f4f"], ["紫黑", "#3b2536"],
      ["蓝色", "#4f8fd4"], ["蓝绿", "#3f9e94"], ["浅绿", "#9fc9a6"],
      ["绿色", "#6aa56b"], ["橙红", "#d9702f"], ["橙色", "#e09a3c"],
      ["深红棕", "#5e2a1c"], ["淡蓝", "#b8d4ec"], ["淡黄绿", "#d8e6a8"],
      ["红", "#c0504d"], ["橙", "#e09a3c"], ["紫", "#8f7bc4"], ["绿", "#6aa56b"]
    ];
    for (var i = 0; i < MAP.length; i++) if (c.indexOf(MAP[i][0]) >= 0) return MAP[i][1];
    return "#d7dad7";   // 识别不出就用中性灰，避免误导
  }

  function renderElDetail(z) {
    var box = byId("elDetail");
    if (!box || !window.HWElementKB) return;
    var e = window.HWElementKB.get(z);
    if (!e) return;

    elSelectedZ = Number(z);
    // 高亮选中的格子
    var cells = document.querySelectorAll("#ptable .pt-cell[data-z]");
    for (var i = 0; i < cells.length; i++) {
      cells[i].classList.toggle("sel", Number(cells[i].getAttribute("data-z")) === elSelectedZ);
    }

    var names = shellNames(e.sh.length);
    var shellsText = e.sh.map(function (c, k) { return (names[k] || "?") + " " + c; }).join(" ｜ ");
    var oxHtml = (e.ox && e.ox.length)
      ? e.ox.map(function (v) { return '<span class="el-chip ox">' + esc(v) + "</span>"; }).join("")
      : '<span class="el-chip">数据待补</span>';

    // 电子层柱状图：以最外层电子数归一
    var maxShell = Math.max.apply(null, e.sh.concat([1]));
    var shellBars = e.sh.map(function (c, k) {
      var w = Math.round(c / maxShell * 100);
      // 每行可点：点哪一层，左边 3D 里那一层就发光高亮
      return '<button type="button" class="el-shell" data-act="el-shell" data-shell="' + k + '"' +
        ' title="点击高亮左图中的第 ' + (k + 1) + ' 层">' +
        '<i>' + (names[k] || "") + '</i>' +
        '<span class="bar"><b style="width:' + w + '%"></b></span>' +
        '<span>' + c + " e⁻</span></button>";
    }).join("");

    /* 产物 chip：鼠标移到上面弹出该物质的形态 / 颜色 / 气味预览。
     * 外观数据来自 js/substance-look.js；未收录的物质不加 data-look，
     * 悬停时什么也不弹（而不是弹一个"暂无数据"的空框）。 */
    var prodHtml = (e.prod && e.prod.length)
      ? '<div class="el-chips el-prod">' + e.prod.map(function (p) {
          var looks = splitProduct(p);
          if (!looks.length) {
            return '<span class="el-chip">' + esc(p) + "</span>";
          }
          /* 一条产物里可能并列多个物质（"FeO、Fe₂O₃（氧化物）"），
             逐个拆成可独立预览的小块，不能整条共用一个预览。 */
          return looks.map(function (it) {
            if (!it.look) return '<span class="el-chip">' + esc(it.text) + "</span>";
            var lk = it.look;
            return '<span class="el-chip el-chip-look" tabindex="0" data-look="' +
              esc(JSON.stringify(lk)) + '" data-name="' + esc(it.bare) + '">' +
              '<i class="el-dot" style="background:' + esc(colorSwatch(lk.color)) + '"></i>' +
              esc(it.text) + "</span>";
          }).join("");
        }).join("") + "</div>"
      : '<div class="el-brief">高中阶段不常考该元素的化合物，此处从略。</div>';

    var rxHtml = (e.rx && e.rx.length)
      ? e.rx.map(function (r) { return '<div class="el-rx">' + esc(r) + "</div>"; }).join("")
      : '<div class="el-brief">高中阶段不涉及该元素的典型反应。</div>';

    var ptsHtml = (e.pts && e.pts.length)
      ? "<ul>" + e.pts.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>"
      : "";

    box.innerHTML =
      '<div class="el-hd">' +
        /* 图标底色跟随该元素在周期表里的分区色，和右侧格子一一对应，
           这样"点的是哪一格"和"看到的是哪个元素"在视觉上连得起来 */
        '<div class="el-badge c-' + (PT_CLASS[e.cat] || 'unknown') + '">' +
          '<b>' + esc(e.sym) + '</b><s>' + e.z + '</s></div>' +
        '<div class="el-title"><h3>' + esc(e.cn) + ' <span style="font-size:12px;font-weight:400;color:var(--muted)">'
          + esc(e.sym) + '</span></h3>' +
          '<p>第 ' + e.p + ' 周期 · ' + esc(e.cat) + ' · 相对原子质量 ' + (e.m == null ? "—" : e.m) +
          (e.brief ? ' · 高中不常考' : '') + '</p></div>' +
        '<button type="button" class="el-close" data-act="el-close" title="关闭">✕</button>' +
      '</div>' +
      '<div class="el-body">' +
        '<div class="el-left">' +
          '<div class="el-atom">' +
            '<canvas id="elAtomCanvas"></canvas>' +
            '<div class="el-hint">拖动旋转 · 滚轮缩放</div>' +
          '</div>' +
          '<div class="el-sec el-extra"><h4>原子结构</h4>' +
            '<div class="el-kv"><span>质子数</span><b>' + e.z + '</b></div>' +
            '<div class="el-kv"><span>核外电子</span><b>' + e.z + ' 个</b></div>' +
            '<div class="el-kv"><span>中子数(约)</span><b>' + (e.m ? Math.round(e.m) - e.z : '—') + '</b></div>' +
            '<div class="el-kv"><span>位置</span><b>第 ' + e.p + " 周期 " + esc(e.cat) + '</b></div>' +
          '</div>' +
        '</div>' +
        '<div class="el-cols">' +
          '<div class="el-sec"><h4>电子层排布</h4>' +
            '<div class="el-kv el-kv-click" data-act="el-shells" title="点击逐层高亮左图中的电子层">' +
              '<span>电子层</span><b>' + esc(shellsText) + '</b></div>' +
            '<div class="el-kv"><span>最外层电子</span><b>' + e.sh[e.sh.length - 1] + ' 个</b></div>' +
            '<div class="el-kv"><span>电子层数</span><b>' + e.sh.length + ' 层</b></div>' +
            '<div class="el-shells">' + shellBars + '</div>' +
          '</div>' +
          '<div class="el-sec"><h4>常见化合价</h4><div class="el-chips">' + oxHtml + '</div>' +
            '<h4 style="margin-top:12px">高中要点</h4>' + (ptsHtml || '<div class="el-brief">—</div>') +
          '</div>' +
          '<div class="el-sec"><h4>常见产物</h4>' + prodHtml + '</div>' +
          '<div class="el-sec"><h4>相关化学反应</h4>' + rxHtml + '</div>' +
        '</div>' +
      '</div>';

    box.hidden = false;

    // 3D 电子云
    var cv = byId("elAtomCanvas");
    if (cv && window.HWElementKB.createAtom3D) {
      if (elAtom) { elAtom.stop(); elAtom = null; }
      elAtom = window.HWElementKB.createAtom3D(cv);
      elAtom.set(e);
      elAtom.resize();
      elAtom.start();
      elCurrentShells = (e.sh || []).length;
      setShellHighlight(-1);   // 换元素时复位高亮
    }
    bindProductPreview();

    // 展开后把面板滚到可见处（用户可能正看着列表底部）
    try { box.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (err) {}
  }

  /* 共享浮层的定位：跟着被悬停的格子走，并夹在容器内不越界。
   * 用事件委托绑一次即可（重绘时节点换掉也不影响，因为绑在 #ptable 这个稳定容器上）。 */
  function bindPeriodicTip() {
    var host = byId("ptable");
    if (!host || host.__tipBound) return;
    host.__tipBound = true;
    /* 关键：每次渲染 host.innerHTML 都会重建 #ptTip 节点，
     * 所以不能在绑定时把 tip 缓存进闭包 —— 那样拿到的是已脱离文档的旧节点，
     * 后续写 className / textContent 都作用在幽灵节点上，页面上永远不显示。 */
    function tipEl() { return byId("ptTip"); }
    function place(cell) {
      var tip = tipEl();
      if (!tip) return;
      var z = cell.getAttribute("data-z"), sym = cell.getAttribute("data-sym"), name = cell.getAttribute("data-name");
      if (!z) { tip.className = "pt-tip"; return; }
      tip.textContent = z + " " + sym + " " + name;
      var hb = host.getBoundingClientRect(), cb = cell.getBoundingClientRect();
      // 水平居中于格子，再夹到容器左右边界内（留 8px 余量）
      var x = cb.left - hb.left + cb.width / 2;
      var half = tip.offsetWidth / 2 || 40;
      x = Math.max(half + 4, Math.min(hb.width - half - 4, x));
      // 默认浮在格子上方；第一行则放到下方，避免被面板顶部裁掉
      var above = cb.top - hb.top > 22;
      var y = above ? (cb.top - hb.top - 4) : (cb.top - hb.top + cb.height + 22);
      tip.style.left = x + "px";
      tip.style.top = y + "px";
      tip.style.transform = above ? "translate(-50%,-100%)" : "translate(-50%,0)";
      tip.className = "pt-tip show";
    }
    /* 用 mousemove 而不是 mouseover：格子加了 transform:scale，
       悬停瞬间会轻微改变命中区域，mouseover 偶尔不触发（实测点击后浮层空白）。
       mousemove 逐次判断当前指向的格子，稳定且能跟着移动。 */
    var bound = null;
    host.addEventListener("mousemove", function (e) {
      var cell = e.target && e.target.closest ? e.target.closest(".pt-cell") : null;
      if (!cell || cell.classList.contains("blank") || !cell.getAttribute("data-z")) {
        var t0 = tipEl(); if (t0) t0.className = "pt-tip";
        bound = null;
        return;
      }
      if (cell !== bound) { bound = cell; place(cell); }
    });
    host.addEventListener("mouseleave", function () { var t = tipEl(); if (t) t.className = "pt-tip"; });
    /* 点击格子 → 在中间版块展开该元素的详情。
     * 用最外层容器上的委托，重绘周期表后依然有效。 */
    host.addEventListener("click", function (e) {
      var cell = e.target && e.target.closest ? e.target.closest(".pt-cell[data-z]") : null;
      if (!cell) return;
      var z = Number(cell.getAttribute("data-z"));
      if (!z) return;
      // 再点同一个元素收起，便于快速对照
      if (elSelectedZ === z) { closeElDetail(); return; }
      renderElDetail(z);
    });
    // 键盘 / 触屏：聚焦也能看到提示
    host.addEventListener("focusin", function (e) {
      var cell = e.target && e.target.closest ? e.target.closest(".pt-cell") : null;
      if (cell && !cell.classList.contains("blank")) place(cell);
    });
  }

  function renderAll() {
    if (!boundRoot) return;
    try {
      renderBanner();
      renderStat();
      renderResetBtn();
      renderTagOptions();
      renderSelects();
      renderPanel();
      renderList();
      renderHistory();
      renderChart();
      renderPeriodic();
      paintError();   // 重绘不动 errSeq，否则每次渲染都像「又报了一次错」
    } catch (e) {
      // 渲染失败只影响本模块：把错误写进红字，页面其它部分照常
      setError("笔记界面渲染失败：" + msgOf(e));
    }
  }

  // ---------------- 交互 ----------------
  /* 重绘前的草稿快照：内联编辑与「保存笔记」面板都要保住用户没保存的输入。
   * 任何会触发 renderAll / renderList 的操作都先调它一次。 */
  function captureDraft() {
    if (editingId) {
      var ta = byId("notesEdit");
      if (ta) editDraft = ta.value;
      var ti = byId("notesEditTags");
      if (ti) editTagDraft = ti.value;
    }
    capturePanelDraft();
  }

  function startEdit(id) {
    captureDraft();
    editingId = id;
    editDraft = null;
    editTagDraft = null;
    expanded[id] = true;
    renderList();
    // 等 DOM 落地再聚焦：渲染和焦点必须在同一个事件里分两步做
    setTimeout(function () {
      var ta = byId("notesEdit");
      if (ta) { try { ta.focus(); ta.selectionStart = ta.value.length; ta.selectionEnd = ta.value.length; } catch (e) {} }
    }, 0);
  }

  function finishEdit(save) {
    if (!editingId) return;
    var id = editingId;
    if (save) {
      var ta = byId("notesEdit");
      var ti = byId("notesEditTags");
      var noteText = ta ? ta.value : (editDraft == null ? "" : editDraft);
      var tagText = ti ? ti.value : (editTagDraft == null ? "" : editTagDraft);
      update(id, { note: noteText, tags: splitTags(tagText) });
    }
    editingId = null;
    editDraft = null;
    editTagDraft = null;
    if (boundRoot) renderAll();
  }

  function armDelete(id) {
    pendingDel = id;
    if (delTimer) clearTimeout(delTimer);
    delTimer = setTimeout(function () {
      pendingDel = null;
      try { renderList(); } catch (e) {}
    }, 4000);
    renderList();
  }

  function armClear() {
    pendingClear = true;
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = setTimeout(function () {
      pendingClear = false;
      try { renderAll(); } catch (e) {}
    }, 4000);
    renderAll();
  }

  function clearAll() {
    clear();
    toast("已清空全部笔记与历史记录");
  }

  function saveCurrent() {
    var d = (typeof window !== "undefined") ? window.CUR : null;
    if (!d) {
      setError("还没有解析过题目，先点「开始解析」。");
      if (boundRoot) renderAll();
      return null;
    }
    var note = add(d);
    if (note) {
      panelId = note.id;
      resetPanelDraft();   // 换了一条笔记：丢弃上一条的未保存草稿
      if (boundRoot) {
        expanded[note.id] = false;
        renderAll();
        try {
          var ta = byId("notesPanelNote");
          if (ta) ta.focus();
        } catch (e) {}
      }
    }
    return note;
  }

  function histUse(idx) {
    var h = hist[idx];
    if (!h) return;
    // 只在本页存在题目输入框时回填；没有就静默忽略，不能让这里报错影响页面
    var ta = byId("question");
    if (ta && typeof ta.value === "string") {
      ta.value = h.q;
      try { ta.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) { try { ta.scrollIntoView(); } catch (e2) {} }
      try { ta.focus(); } catch (e3) {}
      toast("已填入题目输入框");
    } else {
      toast("当前页面没有题目输入框");
    }
  }

  /* 查看/复习：优先调用 index.html 设置的 window.HWNotes.onReview(note)，
   * 未设置时降级为把 question 填回 #question 并触发 analyze()。 */
  function reviewNote(id) {
    var n = get(id);
    if (!n) return;
    var handled = false;
    if (typeof window !== "undefined" && typeof window.HWNotes.onReview === "function") {
      window.HWNotes.onReview(n);
      handled = true;
    }
    if (!handled) {
      var ta = byId("question");
      if (ta && typeof ta.value === "string") {
        ta.value = n.question || "";
        try { ta.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) { try { ta.scrollIntoView(); } catch (e2) {} }
      }
      if (typeof window !== "undefined" && typeof window.analyze === "function") {
        try { window.analyze(); } catch (e) { setError("触发解析失败：" + msgOf(e)); }
      } else {
        toast("当前页面没有 analyze()，已把题目填回输入框");
      }
    }
    n.reviewCount = (Number(n.reviewCount) || 0) + 1;
    n.lastReviewedAt = Date.now();
    update(id, {}); // 触发持久化与重绘（update 内部会刷新 updatedAt）
    var stored = findNote(id);
    if (stored) {
      stored.reviewCount = n.reviewCount;
      stored.lastReviewedAt = n.lastReviewedAt;
      persistNotes();
      if (boundRoot) renderAll();
    }
  }

  function editTags(id) {
    var n = get(id);
    if (!n) return;
    var input = typeof window !== "undefined" ? window.prompt : null;
    if (typeof input !== "function") { toast("当前环境不支持输入标签"); return; }
    var val = input("编辑标签（逗号分隔）", (n.tags || []).join(", "));
    if (val == null) return;
    updateTags(id, splitTags(val));
    toast("标签已更新");
  }

  function importFromFile(file) {
    if (!file || typeof window === "undefined" || typeof window.FileReader === "undefined") {
      setError("当前环境不支持读取文件，请使用支持 FileReader 的浏览器。");
      if (boundRoot) renderAll();
      return;
    }
    var reader = new window.FileReader();
    reader.onload = function () {
      try {
        var res = importJSON(String(reader.result || ""));
        if (res && res.ok) toast(res.message);
        else setError(res ? res.message : "导入失败");
        if (boundRoot) renderAll();
      } catch (e) {
        setError("导入失败：" + msgOf(e));
        if (boundRoot) renderAll();
      }
    };
    reader.onerror = function () {
      setError("读取导入文件失败");
      if (boundRoot) renderAll();
    };
    try { reader.readAsText(file, "utf-8"); } catch (e) {
      setError("读取导入文件失败：" + msgOf(e));
      if (boundRoot) renderAll();
    }
  }

  function resetFilters() {
    ui.q = ""; ui.tag = ""; ui.category = ""; ui.sortBy = "recent";
    var s = byId("notesSearch"); if (s) s.value = "";
    renderSelects();
    renderList();
  }

  function onClick(e) {
    try {
      var seq = errSeq;
      var t = e.target;
      if (!t || !t.closest) return;
      var btn = t.closest("[data-act]");
      if (!btn || !boundRoot || !boundRoot.contains(btn)) return;
      var act = btn.getAttribute("data-act");
      var id = btn.getAttribute("data-id") || "";

      /* 任何一次操作前都把「内联编辑」和「保存笔记面板」里没提交的输入存下来。
       * 早先只在编辑态采集，面板里的输入没保住 —— 点「标记错题」触发重绘后
       * 刚写的笔记与标签被旧值覆盖，再保存就把错值写回去（标签异常的直接成因）。 */
      if (act !== "save-edit" && act !== "cancel-edit" && act !== "panel-save" && act !== "panel-cancel") {
        captureDraft();
      }

      if (act === "toggle") {
        expanded[id] = !expanded[id];
        renderList();
      } else if (act === "edit") {
        startEdit(id);
      } else if (act === "save-edit") {
        finishEdit(true);
      } else if (act === "cancel-edit") {
        if (editingId === id) finishEdit(false);
        else { editingId = null; editDraft = null; editTagDraft = null; renderList(); }
      } else if (act === "star") {
        toggleStar(id);
      } else if (act === "review") {
        reviewNote(id);
      } else if (act === "edit-tags") {
        editTags(id);
      } else if (act === "wrong") {
        /* 卡片上的「标记错题 / 取消错题」直接改记录；面板的勾选框渲染时始终读记录，
         * 所以两边不会出现"标记了又自己变回去"的分叉。 */
        setWrong(id);
      } else if (act === "del") {
        if (pendingDel === id) {
          if (delTimer) clearTimeout(delTimer);
          pendingDel = null;
          remove(id);
          toast("已删除 1 条笔记");
        } else {
          armDelete(id);
        }
      } else if (act === "go-parse") {
        // 笔记现在是独立主视图，空状态要能一键回到解析入口（外壳函数可能不存在，静默失败）
        try {
          if (typeof window.switchView === "function") window.switchView("parse");
        } catch (e2) {}
      } else if (act === "clear") {
        if (pendingClear) {
          if (clearTimer) clearTimeout(clearTimer);
          clearAll();
        } else {
          armClear();
        }
      } else if (act === "export-md") {
        exportMarkdown();
        toast("已生成 Markdown 文件");
      } else if (act === "export-json") {
        exportJSON();
        toast("已生成 JSON 文件");
      } else if (act === "import-json") {
        if (!importInput) {
          importInput = document.createElement("input");
          importInput.type = "file";
          importInput.accept = ".json,application/json";
          importInput.style.display = "none";
          (boundRoot || document.body).appendChild(importInput);
          importInput.addEventListener("change", function () {
            try {
              if (importInput.files && importInput.files[0]) importFromFile(importInput.files[0]);
              importInput.value = "";
            } catch (e) { setError("导入失败：" + msgOf(e)); }
          });
        }
        try { importInput.click(); } catch (e) { setError("无法打开文件选择框：" + msgOf(e)); }
      } else if (act === "el-shell") {
        /* 点某一层：高亮该层；再点同一层则取消 */
        var k = Number(btn.getAttribute("data-shell"));
        var cur = (elHighlight === k) ? -1 : k;
        setShellHighlight(cur);
      } else if (act === "el-shells") {
        /* 点顶部"电子层"概览：逐层轮播，方便一层层看清 */
        var total = (elCurrentShells || 0);
        if (total > 0) setShellHighlight((elHighlight + 1) % total);
      } else if (act === "el-close") {
        closeElDetail();
      } else if (act === "heat-toggle") {
        // 热力图在"最近几周 / 全年"之间切换：面板太窄，全年只能靠横向滚动看
        heatFullYear = !heatFullYear;
        renderChart();
      } else if (act === "reset-filter") {
        resetFilters();
      } else if (act === "save-cur") {
        saveCurrent();
      } else if (act === "tag") {
        ui.tag = btn.getAttribute("data-tag") || "";
        var sel = byId("notesTagSel");
        if (sel) sel.value = ui.tag;
        renderList();
      } else if (act === "hist-use") {
        histUse(parseInt(btn.getAttribute("data-idx"), 10));
      } else if (act === "panel-save") {
        savePanel();
      } else if (act === "panel-cancel") {
        panelId = null;
        resetPanelDraft();
        renderPanel();
      }
      // 走到这里说明这一下点成功了，把上一次遗留的红字擦掉，否则用户会以为又出错了
      clearErrorIfStale(seq);
    } catch (err) {
      setError("操作失败：" + msgOf(err));
      try { renderAll(); } catch (e2) {}
    }
  }

  function onInput(e) {
    try {
      var t = e.target;
      if (!t || !t.id) return;
      if (t.id === "notesSearch") {
        ui.q = t.value || "";
        renderList();   // 只重绘列表，否则输入框会失焦
      } else if (t.id === "notesTagSel") {
        ui.tag = t.value || "";
        renderList();
      } else if (t.id === "notesCatSel") {
        ui.category = t.value || "";
        renderList();
      } else if (t.id === "notesSortSel") {
        ui.sortBy = t.value || "recent";
        renderList();
      }
    } catch (err) {
      setError("筛选失败：" + msgOf(err));
    }
  }

  function onKey(e) {
    try {
      var t = e.target;
      if (!t) return;
      // 卡片标题可用键盘展开（回车 / 空格），触屏之外也照顾只读屏的用户
      if ((e.key === "Enter" || e.key === " ") && t.getAttribute && t.getAttribute("data-act") === "toggle") {
        e.preventDefault();
        expanded[t.getAttribute("data-id")] = !expanded[t.getAttribute("data-id")];
        renderList();
        return;
      }
      // Ctrl / Cmd + Enter 保存编辑，符合写笔记的手感
      if (t.id === "notesEdit" && (e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        finishEdit(true);
      }
    } catch (err) { /* 键盘处理失败不影响主流程 */ }
  }

  function savePanel() {
    if (!panelId) return;
    var n = findNote(panelId);
    if (!n) { panelId = null; resetPanelDraft(); renderPanel(); return; }
    var ta = byId("notesPanelNote");
    var ti = byId("notesPanelTags");
    var ck = byId("notesPanelWrong");
    /* 输入框可能已经被上一次重绘换掉（元素还在，但值被草稿回填），
     * 所以取值为「DOM → 草稿 → 存储」三级兜底，避免把空串当成用户的修改写回去。 */
    var noteText = ta ? ta.value : (panelDraft.note != null ? panelDraft.note : n.note);
    var tagText = ti ? ti.value : (panelDraft.tags != null ? panelDraft.tags : n.tags.join(","));
    var wrongVal = ck ? !!ck.checked : !!n.wrong;
    update(n.id, {
      note: noteText,
      tags: splitTags(tagText),
      wrong: wrongVal
    });
    panelId = null;
    resetPanelDraft();
    renderPanel();
    toast("笔记已保存");
  }

  /* 窗口尺寸变化：重排 3D 画布。用 rAF 节流，避免拖动窗口时反复重建。 */
  var elResizeTimer = null;
  if (typeof window !== "undefined" && !window.__elResizeBound) {
    window.__elResizeBound = true;
    window.addEventListener("resize", function () {
      if (!elAtom) return;
      if (elResizeTimer) clearTimeout(elResizeTimer);
      elResizeTimer = setTimeout(function () {
        try { if (elAtom) elAtom.resize(); } catch (e) {}
      }, 120);
    });
  }

  function bindRoot(root) {
    if (boundRoot === root) return;   // 同一个 root 只绑一次，重复 mount 不会叠加监听
    boundRoot = root;
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);   // input 覆盖文本输入；select 的改动用 change
    root.addEventListener("change", onInput);
    root.addEventListener("keydown", onKey);
  }

  /* 把工具栏里的统计信息搬到卡片标题右侧。
   * 它原来是工具栏里一段 230px 的常驻文字，把 5 个操作按钮硬挤到第二行；
   * 而卡片头右侧那句"解析过的题自动落库 · 只存在本机"和它是同一件事，
   * 正好用实时统计替换掉那句静态文案。 */
  function relocateStat() {
    try {
      var stat = byId("notesStat");
      var host = document.querySelector("#sec-notes .card-hd");
      if (!stat || !host || host.contains(stat)) return;
      var staticTip = host.querySelector(".st");
      if (staticTip) staticTip.style.display = "none";   // 静态说明让位给实时统计
      stat.className = "notes-stat notes-stat-hd";
      host.appendChild(stat);
    } catch (e) { /* 搬不动就留在工具栏，不影响功能 */ }
  }

  /* 切到别的视图 / 浏览器标签页隐藏时停掉 3D 渲染循环：
   * 笔记页隐藏后 canvas 不可见，继续 rAF 只会白烧 CPU。 */
  if (typeof document !== "undefined" && !document.__elVisBound) {
    document.__elVisBound = true;
    document.addEventListener("visibilitychange", function () {
      if (!elAtom) return;
      if (document.hidden) elAtom.stop(); else elAtom.start();
    });
  }

  // ---------------- 对外接口实现 ----------------
  function mount(rootId) {
    var id = rootId ? String(rootId) : ROOT_ID;
    currentRootId = id;
    var root = byId(id);
    if (!root) return;   // 页面没放挂载点就静默退出，绝不报错
    ensureStyle(id);
    if (!root.querySelector || !root.querySelector(".notes-wrap")) buildSkeleton(root);
    relocateStat();
    bindRoot(root);
    // 从别处（另一个标签页 / 之前的调用）改过存储时，重新挂载要能读到最新数据
    if (!notes.length && !hist.length) loadStore();
    renderAll();
  }

  function addFromResult(d) {
    var src = d || (typeof window !== "undefined" ? window.CUR : null) || null;
    if (!src || typeof src !== "object") {
      setError("没有解析结果可保存：请先解析一道题，再点「保存到笔记」。");
      if (boundRoot) renderAll();
      return null;
    }
    var note = add(src);
    if (note) {
      panelId = note.id;
      resetPanelDraft();   // 换了一条笔记：丢弃上一条的未保存草稿
      if (boundRoot) {
        expanded[note.id] = false;
        renderAll();
        try {
          var ta = byId("notesPanelNote");
          if (ta) ta.focus();
        } catch (e) {}
      }
    }
    return note;
  }

  // ---------------- 启动 ----------------
  /* 自动挂载：脚本可能被放在 </body> 前（此时 readyState 已是 interactive），
   * 也可能被提前引入。两种时机都覆盖，且 mount 本身幂等，重复调用无副作用。 */
  try {
    loadStore();
  } catch (e) {
    setError("初始化笔记存储失败：" + msgOf(e));
  }

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        try { mount(); } catch (e) { setError("笔记模块挂载失败：" + msgOf(e)); }
      });
    } else {
      setTimeout(function () {
        try { mount(); } catch (e) { setError("笔记模块挂载失败：" + msgOf(e)); }
      }, 0);
    }
  } catch (e) {
    setError("笔记模块初始化失败：" + msgOf(e));
  }

  // 兜底：所有对外方法再包一层，任何异常都只落到 UI 红字里，不往控制台外冒
  function guard(fallback) {
    return function () {
      var seq = errSeq;
      try {
        var ret = fallback.apply(null, arguments);
        // 容量已满等「软失败」用 __hwError 标记，保留刚写入的红字，对外仍返回 null
        if (ret && typeof ret === "object" && ret.__hwError) {
          setError(ret.__hwError);
          return null;
        }
        // 成功的那次调用顺手把旧红字擦掉；失败路径里 setError 自己会把 errSeq 推走
        clearErrorIfStale(seq);
        return ret;
      } catch (e) {
        setError("笔记模块出错：" + msgOf(e));
        try { renderAll(); } catch (e2) {}
        return null;
      }
    };
  }

  var api = {
    // 新 API（提示词要求）
    add: guard(function (entry) { return add(entry); }),
    list: guard(function (opts) {
      try { return list(opts); } catch (e) { return []; }
    }),
    get: guard(function (id) { return get(id); }),
    remove: guard(function (id) { return remove(id); }),
    toggleStar: guard(function (id) { return toggleStar(id); }),
    updateTags: guard(function (id, tags) { return updateTags(id, tags); }),
    exportJSON: guard(function () {
      try { return exportJSON(); } catch (e) { return ""; }
    }),
    importJSON: guard(function (text) {
      try { return importJSON(text); } catch (e) {
        return { ok: false, count: 0, message: "导入失败：" + msgOf(e) };
      }
    }),
    clear: guard(function () { return clear(); }),
    summarize: guard(function (parseResult) { return summarize(parseResult); }),
    // 旧 API 保留（内部转调新方法）
    mount: guard(function (rootId) { mount(rootId); return null; }),
    addFromResult: guard(function (question, result) {
      // 旧签名 addFromResult(question, result)：question 可能单独传，也可能在 result 里
      if (result === undefined && question && typeof question === "object") {
        return addFromResult(question);
      }
      var src = result && typeof result === "object" ? result : {};
      var parse = (src.parse && typeof src.parse === "object") ? src.parse : {};
      if (!parse.raw_question && question) parse.raw_question = String(question);
      if (question) src.parse = parse;
      return addFromResult(src);
    }),
    addHistory: guard(function (q, d) { return addHistory(q, d); }),
    history: guard(function () {
      try { return history(); } catch (e) { return []; }
    }),
    togglePin: guard(function (id) { return toggleStar(id); }),
    update: guard(function (id, patch) { return update(id, patch); }),
    exportMarkdown: guard(function () {
      try { return exportMarkdown(); } catch (e) { return ""; }
    }),
    exportJson: guard(function () {
      try { return exportJSON(); } catch (e) { return ""; }
    }),
    stats: guard(function () {
      try { return stats(); } catch (e) { return emptyStats(); }
    }),
    isPersistent: function () { try { return persistent; } catch (e) { return false; } },
    // 一键复习回调（由 index.html 设置）：function(note){...}
    onReview: null
  };

  window.HWNotes = api;
})();
