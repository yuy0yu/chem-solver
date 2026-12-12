/* quiz.js —— 「练习自测」模块（纯前端 · 零依赖 · 可离线）
 * ---------------------------------------------------------------------------
 * 作用：在已有解析/配平/可视化之外，补上「真的能做题并判分」的一环。
 *   1) 题目只来自 core.js 的反应库（REACTIONS）与最近一次分析结果（window.CUR），
 *      不联网、不读文件、不编造答案；
 *   2) 每道题都有唯一且可复算的标准答案（选择题字母），点击后立即判定；
 *   3) 一轮结束后给出得分、按知识点统计的错题分布与错题回看。
 *
 * 铁律（本文件自我约束）：
 *   - ES5 语法（function / var / IIFE），不用 import/export、不用 fetch；
 *   - 只读 window.HWCore / window.CUR / window.HWNotes，绝不修改它们；
 *   - 所有对外入口 try/catch，本模块出错只记录日志，不影响整页；
 *   - 判分确定：Math.random 一律不用，打乱只用固定种子的伪随机数，
 *     所以同一 seed 下同一轮题目与选项顺序完全可复现，答案永远由数据算出。
 *
 * 对外 API：window.HWQuiz = { mount, start, state, reset }
 * ---------------------------------------------------------------------------
 */
(function () {
  "use strict";

  /* ======================================================================
   * 0. 常量与运行时状态
   * ==================================================================== */

  var VERSION = "1.0.0";
  var ROOT_ID = "quizRoot";          // 挂载点（index.html 里若没有这个节点，本模块静默不渲染）
  var STYLE_ID = "quiz-style";       // 样式只注入一次
  var BEST_KEY = "hw_quiz_best_v1";  // 历史最好成绩的 localStorage 键
  var DEFAULT_N = 6;                 // 默认一轮 6 题
  var N_LIST = [4, 6, 8];            // 可选题量
  var MAX_WALK = 8;                  // 事件委托向上找 data-act 的最大层数

  // 一轮自测的全部内部状态。对外只通过 state() 暴露只读快照。
  var STATE = {
    active: false,        // 是否处于答题中
    finished: false,      // 是否已交卷（结果页）
    index: 0,             // 当前第几题（0 基）
    total: 0,             // 本轮总题数
    items: [],            // 本轮题目对象
    answers: [],          // 与 items 等长；未作答为 null，作答为 { chosen, correct }
    opts: { n: DEFAULT_N, source: "current" },
    round: 0,             // 轮次计数（仅参与造 seed）
    notice: "",           // 本轮降级提示（例如没有 CUR 时自动改成「全部反应」）
    noteSaved: 0          // 本轮成功写入错题本的条数
  };

  /* ======================================================================
   * 1. 基础工具（ES5）
   * ==================================================================== */

  function now() { return Date.now ? Date.now() : new Date().getTime(); }

  function logErr(e) {
    try {
      if (window.console && typeof window.console.error === "function") {
        window.console.error("[HWQuiz]", e);
      }
    } catch (x) { /* 日志失败也不能影响页面 */ }
  }

  // 取核心库；拿不到（脚本没加载 / 结构被改）时返回 null，由调用方降级
  function core() {
    try {
      var C = window.HWCore;
      if (C && C.REACTIONS && C.REACTIONS.length) return C;
    } catch (e) { /* ignore */ }
    return null;
  }

  // 转义：优先复用 core 的实现，保证与整站一致；取不到就自带一份
  function esc(s) {
    var C = core();
    if (C && typeof C.esc === "function") {
      try { return C.esc(s); } catch (e) { /* 落到下面的实现 */ }
    }
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // 固定种子伪随机数（Park–Miller）。只用于「抽题顺序 / 选项顺序」这类展示层打乱，
  // 不参与任何答案计算，因此答案的确定性不受影响。
  function makeRng(seed) {
    var s = Math.abs(seed | 0) % 2147483647;
    if (s === 0) s = 20251130;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function shuffle(list, rand) {
    var a = [], i, j, t;
    for (i = 0; i < list.length; i++) a.push(list[i]);
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(rand() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 0 基序号 → 选项字母
  function letterAt(i) { return String.fromCharCode(65 + i); }

  // 字母 → 0 基序号（"B" → 1）；非法返回 -1
  function letterIndex(ch) {
    if (!ch || typeof ch !== "string") return -1;
    var c = ch.charCodeAt(0);
    if (c >= 65 && c <= 90) return c - 65;
    if (c >= 97 && c <= 122) return c - 97;
    return -1;
  }

  // 去掉选项自带的 "A. " / "A、" 前缀，只留正文
  function stripLetter(s) {
    return String(s == null ? "" : s).replace(/^\s*[A-Za-z]\s*[\.、．:：]\s*/, "").trim();
  }

  // 把 "A. 氧化剂" 拆成 { k:"A", t:"氧化剂" }，用于渲染选项按钮左侧的字母徽标
  function splitOpt(s) {
    var t = String(s == null ? "" : s);
    var m = /^\s*([A-Za-z])\s*[\.、．:：]\s*([\s\S]*)$/.exec(t);
    if (m) return { k: m[1].toUpperCase(), t: m[2] };
    return { k: "", t: t };
  }

  // 取某字母对应的完整选项文本（"B. 氧化剂"）
  function optionText(item, letter) {
    var list = item && item.options ? item.options : [], i, s;
    if (!letter) return "";
    for (i = 0; i < list.length; i++) {
      s = String(list[i]);
      if (s.charAt(0) === letter) return s;
    }
    return "";
  }

  // 数据里的物质名常带注释，如 "H⁺（酸中的氢离子）"、"Cu（铁）"。
  // 作为选项时只保留主体（括号前的部分），否则选项长得没法看。
  function labelOf(s) {
    var t = String(s == null ? "" : s).trim();
    if (!t) return "";
    var cut = t.indexOf("（");
    if (cut > 0) t = t.slice(0, cut);
    t = t.trim();
    if (t === "无") return "";
    return t;
  }

  function clampInt(v, min, max, dft) {
    var n = parseInt(v, 10);
    if (!isFinite(n)) n = dft;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  /* ======================================================================
   * 2. 选择题构造器：统一处理「正确答案 + 干扰项 → 打乱 → 重写答案字母」
   *    任何一道题都必须经过 buildChoice，避免各处手写字母出错。
   * ==================================================================== */

  /**
   * @param {string}   correct     正确答案的正文（不带字母）
   * @param {string[]} distractors 干扰项候选（不带字母），按可信度排序
   * @param {function} rand        伪随机函数
   * @return {object|null} { options:["A. xx", ...], answer:"B" }；干扰项不足返回 null
   */
  function buildChoice(correct, distractors, rand) {
    var texts = [], i, t, idx, order = [], options = [], answer = "";

    t = String(correct == null ? "" : correct).trim();
    if (!t) return null;
    texts.push(t);

    for (i = 0; i < (distractors || []).length && texts.length < 4; i++) {
      t = String(distractors[i] == null ? "" : distractors[i]).trim();
      if (t && texts.indexOf(t) < 0) texts.push(t);
    }
    if (texts.length < 2) return null;   // 只有 1 个选项 = 没有干扰项，这题不出

    for (i = 0; i < texts.length; i++) order.push(i);
    order = shuffle(order, rand);

    for (i = 0; i < order.length; i++) {
      idx = order[i];
      options.push(letterAt(i) + ". " + texts[idx]);
      if (idx === 0) answer = letterAt(i);   // texts[0] 永远是正确答案
    }
    return { options: options, answer: answer };
  }

  /* ======================================================================
   * 3. 题目生成：全部由 REACTIONS 的真实字段推导，答案不写死
   * ==================================================================== */

  // 3.1 直接使用反应库里现成的 predict 题（唯一「标准选择题」来源）
  function qPredict(r, rand) {
    var p = r.predict;
    if (!p || !p.question || !p.options || !p.options.length) return null;

    var idx = letterIndex(p.answer), texts = [], i;
    if (idx < 0 || idx >= p.options.length) return null;

    for (i = 0; i < p.options.length; i++) texts.push(stripLetter(p.options[i]));
    if (!texts[idx]) return null;

    var distractors = [];
    for (i = 0; i < texts.length; i++) if (i !== idx) distractors.push(texts[i]);

    var c = buildChoice(texts[idx], distractors, rand);
    if (!c) return null;
    return {
      stem: String(p.question),
      options: c.options,
      answer: c.answer,
      explain: String(p.explain || "答案由反应库中该反应的化合价变化推导得出。"),
      tag: "选择题"
    };
  }

  // 3.2 电子转移数：答案 = r.electrons，干扰项都是学生真会算错的数（×2、±1、÷2、×3 …）
  function qElectron(r, rand) {
    var e = Number(r.electrons);
    if (!isFinite(e) || !(e > 0)) return null;   // 非氧化还原反应（electron 为 0）不出此题

    var cands = [e * 2, e + 1, e * 3, Math.round(e / 2), e + 2, e * 2 + 1, e - 1, e + 3, e - 2];
    var ds = [], i, v;
    for (i = 0; i < cands.length; i++) {
      v = cands[i];
      if (v > 0 && v !== e && Math.floor(v) === v && ds.indexOf(v) < 0) ds.push(v);
    }
    var unit = function (x) { return x + " mol e⁻"; };
    var dsText = [];
    for (i = 0; i < ds.length; i++) dsText.push(unit(ds[i]));

    var c = buildChoice(unit(e), dsText, rand);
    if (!c) return null;

    var detail = [];
    var ox = r.oxidationStates || [];
    for (i = 0; i < ox.length; i++) {
      detail.push(ox[i].element + "：" + fmtVal(ox[i].before) + " → " + fmtVal(ox[i].after) +
        "（" + ox[i].changed + "）");
    }
    return {
      stem: "按方程式系数计，该反应转移的电子数为？",
      options: c.options,
      answer: c.answer,
      explain: (detail.length ? "化合价变化：" + detail.join("；") + "。" : "") +
        "电子守恒可得共转移 " + e + " mol 电子。",
      tag: "计算选择"
    };
  }

  // 化合价数字的符号美化：正数补 "+"，负数用 "−"
  function fmtVal(v) {
    var n = Number(v);
    if (!isFinite(n)) return String(v);
    if (n > 0) return "+" + n;
    if (n < 0) return "−" + Math.abs(n);
    return "0";
  }

  // 3.3 氧化剂 / 还原剂 / 得电子 / 失电子：四个问法共用同一套数据与干扰项
  function qRole(r, rand) {
    var oxRaw = String(r.oxidant || ""), reRaw = String(r.reductant || "");
    var ox = labelOf(oxRaw), re = labelOf(reRaw);
    if (!ox || !re) return null;         // 非氧化还原反应（"无"）不出此题
    if (ox === re) return null;          // 歧化：同一物质既是氧化剂又是还原剂，拆成两题会自相矛盾

    // 干扰项优先取其它反应里真实出现过的氧化剂/还原剂（比随手编的更像）
    var C = core(), all = C ? C.REACTIONS : [], i, cand = [], t;
    for (i = 0; i < all.length; i++) {
      if (all[i].id === r.id) continue;
      t = labelOf(all[i].oxidant); if (t) cand.push(t);
      t = labelOf(all[i].reductant); if (t) cand.push(t);
    }
    cand = shuffle(cand, rand);

    // 四种问法：题干 → 正确正文
    var forms = [
      { stem: "该反应中，氧化剂是？", body: ox, why: "氧化剂在反应中得电子、被还原，所含元素化合价降低。" },
      { stem: "该反应中，还原剂是？", body: re, why: "还原剂在反应中失电子、被氧化，所含元素化合价升高。" },
      { stem: "该反应中，失去电子（被氧化）的物质是？", body: re, why: "失电子即被氧化，对应还原剂。" },
      { stem: "该反应中，得到电子（被还原）的物质是？", body: ox, why: "得电子即被还原，对应氧化剂。" }
    ];
    var f = forms[Math.floor(rand() * forms.length) % forms.length];

    var ds = [];
    for (i = 0; i < cand.length; i++) {
      if (cand[i] !== f.body && ds.indexOf(cand[i]) < 0) ds.push(cand[i]);
    }
    var c = buildChoice(f.body, ds, rand);
    if (!c) return null;

    var detail = [], os = r.oxidationStates || [];
    for (i = 0; i < os.length; i++) {
      detail.push(os[i].element + " " + fmtVal(os[i].before) + "→" + fmtVal(os[i].after) +
        "（" + os[i].changed + "）");
    }
    return {
      stem: f.stem,
      options: c.options,
      answer: c.answer,
      explain: f.why + (detail.length ? "本题中 " + detail.join("，") + "。" : "") +
        "故氧化剂为 " + ox + "，还原剂为 " + re + "。",
      tag: "概念辨析"
    };
  }

  // 3.4 化合价升降：只在该反应里「升高元素」与「降低元素」互不相交时出题，
  //     否则（歧化反应，同一元素既升又降）题干会有歧义，判分会变得不严谨。
  function qValence(r, rand) {
    var os = r.oxidationStates || [], i, e;
    var up = [], down = [];
    for (i = 0; i < os.length; i++) {
      e = String(os[i].element || "");
      if (!e) continue;
      if (os[i].changed === "升高" && up.indexOf(e) < 0) up.push(e);
      if (os[i].changed === "降低" && down.indexOf(e) < 0) down.push(e);
    }
    if (!up.length && !down.length) return null;
    for (i = 0; i < up.length; i++) if (down.indexOf(up[i]) >= 0) return null;  // 歧化，跳过

    // 一道题只问一个元素：元素数 > 1 时答案不唯一，宁可不问
    var askUp = up.length === 1, askDown = down.length === 1;
    if (!askUp && !askDown) return null;
    var isUp = askUp;
    var target = askUp ? up[0] : down[0];

    // 干扰项：先放同反应里反方向的那个元素（最容易被误选），再放常见元素
    var base = ["H", "O", "C", "Cl", "N", "S", "Fe", "Cu", "Zn", "Mn", "Cr", "Na", "Al", "Mg"];
    var ds = [], pool = (isUp ? down : up).concat(base), t;
    for (i = 0; i < pool.length; i++) {
      t = pool[i];
      if (t && t !== target && ds.indexOf(t) < 0) ds.push(t);
    }
    var c = buildChoice(target, ds, rand);
    if (!c) return null;

    var detail = [];
    for (i = 0; i < os.length; i++) {
      detail.push(os[i].element + " " + fmtVal(os[i].before) + " → " + fmtVal(os[i].after));
    }
    return {
      stem: "该反应中，化合价" + (isUp ? "升高" : "降低") + "的元素是？",
      options: c.options,
      answer: c.answer,
      explain: "各元素化合价变化：" + detail.join("；") + "。故化合价" +
        (isUp ? "升高（被氧化）" : "降低（被还原）") + "的是 " + target + "。",
      tag: "化合价"
    };
  }

  // 3.5 反应类别：直接以 category 字段为答案，干扰项取其它反应的真实类别
  function qCategory(r, rand) {
    var cat = String(r.category || "").trim();
    if (!cat) return null;
    var C = core(), all = C ? C.REACTIONS : [], i, t, seen = {}, ds = [];
    for (i = 0; i < all.length; i++) {
      t = String(all[i].category || "").trim();
      if (t && t !== cat && !seen[t]) { seen[t] = 1; ds.push(t); }
    }
    ds = shuffle(ds, rand);
    var c = buildChoice(cat, ds, rand);
    if (!c) return null;
    return {
      stem: "从反应分类看，该反应属于？",
      options: c.options,
      answer: c.answer,
      explain: "该反应在反应库中的分类为「" + cat + "」。" +
        (Number(r.electrons) > 0 ? "反应中有元素化合价变化，属于氧化还原范畴。" : "反应中各元素化合价不变，不属于氧化还原反应。"),
      tag: "分类判断"
    };
  }

  // 3.6 基本反应类型（置换/复分解/化合/分解）：只有 category 首段是这四类之一时才出题
  var BASE_TYPES = ["置换反应", "复分解反应", "化合反应", "分解反应"];
  function baseTypeOf(cat) {
    var first = String(cat || "").split("·")[0].trim();
    var i;
    for (i = 0; i < BASE_TYPES.length; i++) {
      if (first.indexOf(BASE_TYPES[i]) === 0) return BASE_TYPES[i];
    }
    return "";   // 滴定反应 / 歧化反应 / 氧化还原 都不是基本反应类型，不出题
  }
  function qBaseType(r, rand) {
    var t = baseTypeOf(r.category);
    if (!t) return null;
    var ds = [], i;
    for (i = 0; i < BASE_TYPES.length; i++) if (BASE_TYPES[i] !== t) ds.push(BASE_TYPES[i]);
    var c = buildChoice(t, shuffle(ds, rand), rand);
    if (!c) return null;
    return {
      stem: "从基本反应类型看，该反应属于？",
      options: c.options,
      answer: c.answer,
      explain: "按反应物与生成物的组成关系，该反应属于" + t + "（反应库分类：" + r.category + "）。",
      tag: "基本类型"
    };
  }

  // 3.7 是非判断：是否为氧化还原反应。判据由化合价列表/电子数共同给出，不依赖随机数
  function qRedox(r, rand) {
    var os = r.oxidationStates || [];
    var isRedox = os.length > 0 || Number(r.electrons) > 0;
    var yes = "是，属于氧化还原反应";
    var no = "否，不属于氧化还原反应";
    var c = buildChoice(isRedox ? yes : no, [isRedox ? no : yes], rand);
    if (!c) return null;
    return {
      stem: "该反应是否属于氧化还原反应？",
      options: c.options,
      answer: c.answer,
      explain: isRedox
        ? "反应中有元素化合价发生变化（共转移 " + Number(r.electrons) + " mol 电子），所以属于氧化还原反应。"
        : "反应前后各元素化合价均未改变，因此不是氧化还原反应。",
      tag: "是非判断"
    };
  }

  /* ======================================================================
   * 4. 题库组织：按反应维度生成，再按需抽取
   * ==================================================================== */

  // 给生成好的题目补上下文（反应名 + 方程式），让学生知道「该反应」指谁
  function finalize(r, q, kind, group) {
    if (!q) return null;
    var item = {
      id: r.id + "#" + kind,
      rid: r.id,
      kind: kind,
      group: group || kind,
      tag: q.tag || "选择题",
      stem: q.stem,
      options: q.options,
      answer: q.answer,
      explain: q.explain,
      knowledge: (r.knowledge || []).slice(),
      ctx: {
        name: String(r.name || ""),
        equation: String(r.equation || ""),
        category: String(r.category || "")
      }
    };
    return item;
  }

  // 单个反应的题库：每类题独立生成，失败只跳过该题
  function buildReactionItems(r, rand) {
    var out = [], q;
    q = finalize(r, qPredict(r, rand), "predict", "predict"); if (q) out.push(q);
    q = finalize(r, qElectron(r, rand), "electron", "electron"); if (q) out.push(q);
    q = finalize(r, qRole(r, rand), "role", "role"); if (q) out.push(q);
    q = finalize(r, qValence(r, rand), "valence", "valence"); if (q) out.push(q);
    q = finalize(r, qCategory(r, rand), "category", "category"); if (q) out.push(q);
    q = finalize(r, qBaseType(r, rand), "basetype", "basetype"); if (q) out.push(q);
    q = finalize(r, qRedox(r, rand), "redox", "redox"); if (q) out.push(q);
    return out;
  }

  function buildPool(rand) {
    var C = core();
    if (!C) return [];
    var out = [], i, list = C.REACTIONS;
    for (i = 0; i < list.length; i++) {
      try {
        out = out.concat(buildReactionItems(list[i], rand));
      } catch (e) {
        logErr(e);   // 某一道题生成失败不影响整个题库
      }
    }
    return out;
  }

  function reactionById(id) {
    var C = core(), i, list = C ? C.REACTIONS : [];
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // 最近一次分析结果里的反应（current 模式的锚点）
  function currentReaction() {
    try {
      var d = window.CUR;
      if (!d) return null;
      var r = (d.parse && d.parse.reaction) ? d.parse.reaction : (d.reaction || null);
      if (!r) return null;
      if (r.id) return reactionById(r.id) || (r.predict ? r : null);
      return null;
    } catch (e) { return null; }
  }

  // 与当前反应知识点重合度排序（重合越多越靠前），用于「围绕当前题目」补题
  function relatedOrder(primaryId, ridList) {
    var cur = reactionById(primaryId), out = [], i, j, s;
    for (i = 0; i < ridList.length; i++) {
      if (ridList[i] === primaryId) continue;
      var rr = reactionById(ridList[i]);
      s = 0;
      if (cur && rr && cur.knowledge && rr.knowledge) {
        for (j = 0; j < cur.knowledge.length; j++) {
          if (rr.knowledge.indexOf(cur.knowledge[j]) >= 0) s++;
        }
      }
      out.push({ id: ridList[i], score: s, i: i });
    }
    out.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.i - b.i;      // 同分按传入顺序，保证结果可复现
    });
    var ids = [];
    for (i = 0; i < out.length; i++) ids.push(out[i].id);
    return ids;
  }

  /**
   * 抽题：按「反应 → 题型分组」轮转，保证同一轮里
   *   - 不会出现同一个反应的同一题型两道（例如不会连考两次「氧化剂是」）；
   *   - all 模式尽量覆盖不同反应；
   *   - current 模式优先当前反应的 3~4 道，再补 2 道知识点相近的其它反应。
   */
  function pickRound(pool, n, source, primaryId, rand) {
    var byRid = {}, ridList = [], i, it;
    for (i = 0; i < pool.length; i++) {
      it = pool[i];
      if (!byRid[it.rid]) { byRid[it.rid] = []; ridList.push(it.rid); }
      byRid[it.rid].push(it);
    }
    if (!ridList.length) return [];

    // 每个反应内部先打乱（题目顺序也随机，但每题内容/答案不变）
    var buckets = {}, cursor = {};
    for (i = 0; i < ridList.length; i++) {
      buckets[ridList[i]] = shuffle(byRid[ridList[i]], rand);
      cursor[ridList[i]] = 0;
    }

    var ridOrder;
    if (source === "current" && primaryId && byRid[primaryId]) {
      var rest = shuffle(ridList, rand);
      ridOrder = [primaryId].concat(relatedOrder(primaryId, rest));
    } else {
      ridOrder = shuffle(ridList, rand);
    }

    // current 模式下当前反应的题目上限：3~4 道（题量小则至少 2 道），
    // 其余名额留给知识点相近的其它反应。all 模式不设上限（quota = -1）。
    var anchored = (source === "current" && primaryId && byRid[primaryId]) ? primaryId : "";
    var primaryQuota = anchored ? Math.max(2, Math.min(4, n - 2)) : -1;
    var primaryCount = 0;

    var out = [], used = {};
    function takeOne(rid) {
      // 已达上限：当前反应不再出题，把名额让给其它反应
      if (rid === anchored && primaryCount >= primaryQuota) return false;
      var list = buckets[rid], c = cursor[rid] || 0, q, key;
      while (c < list.length) {
        q = list[c];
        c++;
        key = rid + "|" + q.group;
        if (used[key]) continue;      // 该反应该题型本轮已经出过
        used[key] = 1;
        cursor[rid] = c;
        out.push(q);
        if (rid === anchored) primaryCount++;
        return true;
      }
      cursor[rid] = c;
      return false;
    }

    // 阶段一：current 模式先保证当前反应的份额，抽满 quota 为止
    if (anchored) {
      var got = 0;
      while (got < primaryQuota && takeOne(anchored)) got++;
    }

    // 阶段二：按 ridOrder 轮流补，直到够数
    var guard = 0, needMore = true;
    while (out.length < n && needMore && guard++ < 64) {
      needMore = false;
      for (i = 0; i < ridOrder.length && out.length < n; i++) {
        if (takeOne(ridOrder[i])) needMore = true;
      }
    }

    return shuffle(out, rand);   // 最后整体打乱，避免按反应聚堆
  }

  /* ======================================================================
   * 5. 成绩 / 错题本
   * ==================================================================== */

  function readBest() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(BEST_KEY) : null;
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || typeof d.pct !== "number" || !isFinite(d.pct)) return null;
      return {
        pct: Math.max(0, Math.min(100, Math.round(d.pct))),
        score: Number(d.score) || 0,
        total: Number(d.total) || 0,
        ts: Number(d.ts) || 0
      };
    } catch (e) { return null; }   // 隐私模式 / 配额满 / 脏数据，一律当没有
  }

  function writeBest(rec) {
    try {
      if (!window.localStorage) return false;
      window.localStorage.setItem(BEST_KEY, JSON.stringify(rec));
      return true;
    } catch (e) { return false; }
  }

  function saveBest(pct, score, total) {
    try {
      var prev = readBest();
      if (!prev || pct > prev.pct || (pct === prev.pct && score > prev.score)) {
        var rec = { pct: pct, score: score, total: total, ts: now() };
        writeBest(rec);
        return rec;
      }
      return prev;
    } catch (e) { return null; }
  }

  function scoreOf() {
    var s = 0, i;
    for (i = 0; i < STATE.answers.length; i++) {
      if (STATE.answers[i] && STATE.answers[i].correct) s++;
    }
    return s;
  }

  /* 把一道错题拼成人能读的文字，写进笔记的「备注」里。
   * 错题本原本是给「整题解析结果」设计的，只有 question/equation 这些字段；
   * 自测的选项、我的选择、正确答案、解析没地方放，就统一并进备注，
   * 这样用户在错题本里点开这条也能完整复盘，不会只剩一个题干。 */
  function wrongNoteText(it, ans) {
    var L = [];
    L.push("【来源】练习自测 · " + it.tag + (it.ctx.name ? " · " + it.ctx.name : ""));
    L.push("【题干】" + it.stem);
    if (it.options && it.options.length) L.push("【选项】" + it.options.join("　"));
    L.push("【我的选择】" + ((ans && ans.chosen) ? optionText(it, ans.chosen) : "未作答"));
    L.push("【正确答案】" + optionText(it, it.answer));
    if (it.explain) L.push("【解析】" + it.explain);
    if (it.knowledge && it.knowledge.length) L.push("【知识点】" + it.knowledge.join("、"));
    return L.join("\n");
  }

  /* 错题本联动：HWNotes 可能不存在、可能只实现了部分方法，还可能自己抛错。
   * 这里全部 try/catch，任何失败都只影响「有没有存进错题本」，绝不影响成绩页。
   *
   * 注意接入方式：HWNotes.addFromResult(d) 内部的 noteFromResult 读的是
   * d.parse.raw_question / d.parse.model / d.payload.equation / d.diagnosis.weak_points
   * 这套「分析结果」结构，直接塞扁平字段进去会存成一条空笔记。
   * 所以这里按它的真实结构拼 d，再把错题细节写进 note（备注）字段。 */
  function pushWrongToNotes(list) {
    var saved = 0, i;
    try {
      var N = window.HWNotes;
      if (!N || typeof N !== "object") return 0;
      if (typeof N.addFromResult !== "function") return 0;   // 没有这个入口就干脆不存

      for (i = 0; i < list.length; i++) {
        try {
          var it = list[i].item, ans = list[i].ans;
          // 题干用「反应上下文 + 题目本身」，否则单看一行题干不知道说的是哪个反应
          var qText = (it.ctx.name ? it.ctx.name + "：" : "") + it.stem;
          var d = {
            parse: {
              subject: "化学",
              model: it.ctx.name || "",
              raw_question: qText,
              reaction: it.rid,
              match_level: "exact"
            },
            payload: {
              equation: it.ctx.equation || "",
              category: it.ctx.category || ""
            },
            verify: { passed: true },
            diagnosis: {
              weak_points: it.knowledge ? it.knowledge.slice() : [],
              suggestion: "自测错题，建议回看该反应的化合价变化与电子转移。"
            }
          };
          var ret = N.addFromResult(d);
          var id = null;
          if (typeof ret === "string" || typeof ret === "number") id = ret;
          else if (ret && typeof ret === "object") id = (ret.id != null) ? ret.id : null;

          // 备注与「错题」标记尽量贴上；update 有字段白名单，贴不上就算了，不影响主流程
          if (id != null && typeof N.update === "function") {
            try {
              N.update(id, { note: wrongNoteText(it, ans), wrong: true });
            } catch (e2) { /* 更新失败不影响已保存的那条 */ }
          }
          saved++;
        } catch (e1) { /* 单条失败，继续下一条 */ }
      }
    } catch (e) { return saved; }
    return saved;
  }

  /* ======================================================================
   * 6. 样式（自注入一次，类名统一 quiz- 前缀，颜色全部走整站 CSS 变量）
   * ==================================================================== */

  var CSS = [
    /* 容器：把用到的设计变量收进局部变量，缺失时用整站默认值兜底 */
    ".quiz-wrap{--q-pri:var(--primary,#202524);--q-pri-d:var(--primary-d,#0e1211);",
    "  --q-soft:var(--primary-soft,#eceeec);--q-line:var(--line,#e7e9e8);",
    "  --q-line2:var(--line-strong,#dcdfdc);--q-muted:var(--muted,#848c89);",
    "  --q-txt:var(--txt,#232827);--q-card:var(--card,#fff);--q-ok:var(--ok,#536a5c);",
    "  --q-bad:var(--bad,#855b56);--q-r:var(--r,14px);",
    "  color:var(--q-txt);font-size:14px;line-height:1.65;}",

    /* 头部 */
    ".quiz-head{margin:0 0 14px;}",
    ".quiz-title{font-size:17px;font-weight:600;letter-spacing:.3px;display:flex;align-items:center;gap:8px;}",
    ".quiz-title::before{content:'';width:3px;height:15px;background:var(--q-pri);border-radius:2px;}",
    ".quiz-sub{margin-top:6px;font-size:12.5px;color:var(--q-muted);}",
    ".quiz-mini{font-size:11px;font-weight:500;color:var(--q-pri-d);background:var(--q-soft);",
    "  border:1px solid var(--q-line2);border-radius:999px;padding:2px 9px;letter-spacing:.2px;}",

    /* 卡片 */
    ".quiz-card{background:var(--q-card);border:1px solid var(--q-line);border-radius:var(--q-r);",
    "  padding:20px 22px;box-shadow:0 1px 2px rgba(20,25,24,.03);}",
    ".quiz-field{margin:0 0 16px;}",
    ".quiz-label{font-size:12.5px;color:var(--q-muted);letter-spacing:.2px;margin-bottom:7px;}",
    ".quiz-hint{font-size:12px;color:var(--q-muted);margin-top:7px;line-height:1.6;}",

    /* 分段选择（题量 / 来源） */
    ".quiz-seg{display:flex;flex-wrap:wrap;gap:8px;}",
    ".quiz-segbtn{flex:1 1 0;min-width:96px;min-height:42px;padding:9px 12px;cursor:pointer;",
    "  background:#fff;border:1px solid var(--q-line2);border-radius:10px;color:var(--q-pri-d);",
    "  font-size:13.5px;font-family:inherit;transition:background .18s,border-color .18s,transform .18s;}",
    ".quiz-segbtn:hover{background:var(--q-soft);border-color:var(--q-line2);}",
    ".quiz-segbtn.is-on{background:var(--q-pri);border-color:var(--q-pri);color:#fff;font-weight:600;}",
    ".quiz-segbtn:active{transform:translateY(1px);}",

    /* 按钮 */
    ".quiz-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px;align-items:center;}",
    ".quiz-btn{min-height:42px;padding:10px 22px;border-radius:10px;cursor:pointer;font-size:13.5px;",
    "  font-family:inherit;font-weight:600;letter-spacing:.2px;background:#fff;color:var(--q-pri-d);",
    "  border:1px solid var(--q-line2);transition:background .18s,border-color .18s,box-shadow .18s,color .18s;}",
    ".quiz-btn:hover{background:var(--q-soft);}",
    ".quiz-btn:disabled{opacity:.45;cursor:not-allowed;}",
    ".quiz-btn.is-primary{background:var(--q-pri);border-color:var(--q-pri);color:#fff;",
    "  box-shadow:0 4px 14px rgba(32,37,36,.16);}",
    ".quiz-btn.is-primary:hover{background:var(--q-pri-d);}",

    /* 历史最好成绩 */
    ".quiz-best{margin-top:16px;padding-top:14px;border-top:1px dashed var(--q-line);",
    "  font-size:12.5px;color:var(--q-muted);display:flex;flex-wrap:wrap;gap:6px;align-items:baseline;}",
    ".quiz-best b{color:var(--q-txt);font-size:14px;}",

    /* 进度条 */
    ".quiz-top{display:flex;align-items:center;gap:14px;margin-bottom:14px;}",
    ".quiz-progress{flex:1 1 auto;min-width:0;}",
    ".quiz-bar{height:6px;background:var(--q-line);border-radius:99px;overflow:hidden;}",
    ".quiz-bar>i{display:block;height:100%;width:0;background:var(--q-pri);border-radius:99px;",
    "  transition:width .28s cubic-bezier(.22,.61,.36,1);}",
    ".quiz-count{margin-top:7px;font-size:12.5px;color:var(--q-muted);}",
    ".quiz-link{flex:0 0 auto;min-height:36px;padding:7px 14px;background:transparent;cursor:pointer;",
    "  border:1px solid var(--q-line2);border-radius:9px;color:var(--q-pri-d);font-size:12.5px;",
    "  font-family:inherit;}",
    ".quiz-link:hover{background:var(--q-soft);}",

    /* 题干与选项 */
    ".quiz-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;}",
    ".quiz-tag{font-size:11.5px;font-weight:600;color:#fff;background:var(--q-pri);",
    "  border-radius:6px;padding:2px 9px;letter-spacing:.4px;white-space:nowrap;}",
    ".quiz-ctx{font-size:12px;color:var(--q-muted);word-break:break-word;}",
    ".quiz-stem{font-size:15.5px;font-weight:600;line-height:1.7;margin:0 0 16px;",
    "  word-break:break-word;letter-spacing:.2px;}",
    ".quiz-opts{display:flex;flex-direction:column;gap:9px;}",
    ".quiz-opt{display:flex;align-items:center;gap:11px;width:100%;min-height:44px;padding:12px 14px;",
    "  text-align:left;cursor:pointer;background:#fff;border:1px solid var(--q-line2);",
    "  border-radius:11px;color:var(--q-txt);font-size:14px;font-family:inherit;line-height:1.5;",
    "  transition:background .16s,border-color .16s,transform .16s;}",
    ".quiz-opt:hover{background:var(--q-soft);border-color:var(--q-line2);}",
    ".quiz-opt:active{transform:translateY(1px);}",
    ".quiz-opt:disabled{cursor:default;opacity:1;transform:none;}",
    ".quiz-opt::after{content:'';margin-left:auto;flex:0 0 18px;text-align:center;font-weight:700;}",
    ".quiz-k{flex:0 0 22px;height:22px;line-height:22px;text-align:center;border-radius:6px;",
    "  background:var(--q-soft);color:var(--q-pri-d);font-size:12px;font-weight:700;}",
    ".quiz-t{flex:1 1 auto;word-break:break-word;}",
    /* 判定配色：绿=正确，红=选错；底色用与 --ok/--bad 同色的低透明度 */
    ".quiz-opt.is-ok{border-color:var(--q-ok);background:rgba(83,106,92,.10);}",
    ".quiz-opt.is-ok::after{content:'✓';color:var(--q-ok);}",
    ".quiz-opt.is-ok .quiz-k{background:var(--q-ok);color:#fff;}",
    ".quiz-opt.is-bad{border-color:var(--q-bad);background:rgba(133,91,86,.10);}",
    ".quiz-opt.is-bad::after{content:'✗';color:var(--q-bad);}",
    ".quiz-opt.is-bad .quiz-k{background:var(--q-bad);color:#fff;}",
    ".quiz-opt.is-dim{opacity:.55;}",

    /* 解析 */
    ".quiz-expl{margin-top:16px;padding:13px 15px;border-radius:11px;background:var(--q-soft);",
    "  border-left:3px solid var(--q-pri);font-size:13px;line-height:1.75;color:var(--q-txt);",
    "  word-break:break-word;}",
    ".quiz-expl b{color:var(--q-pri-d);}",
    ".quiz-expl .quiz-verdict{font-weight:700;margin-right:6px;}",
    ".quiz-expl .quiz-verdict.ok{color:var(--q-ok);}",
    ".quiz-expl .quiz-verdict.bad{color:var(--q-bad);}",

    /* 底部导航 */
    ".quiz-foot{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;}",
    ".quiz-foot .quiz-btn{flex:1 1 0;min-width:100px;text-align:center;}",
    ".quiz-foot .quiz-btn.is-primary{flex:1.4 1 0;}",

    /* 结果页 */
    ".quiz-score{text-align:center;padding:6px 0 4px;}",
    ".quiz-big{font-size:44px;font-weight:700;line-height:1.1;letter-spacing:-1px;color:var(--q-pri-d);}",
    ".quiz-big span{font-size:20px;font-weight:500;color:var(--q-muted);letter-spacing:0;}",
    ".quiz-pct{margin-top:4px;font-size:14px;color:var(--q-muted);}",
    ".quiz-verdict{margin-top:12px;font-size:13.5px;color:var(--q-txt);}",
    ".quiz-block{margin-top:22px;padding-top:18px;border-top:1px solid var(--q-line);}",
    ".quiz-h4{margin:0 0 12px;font-size:13.5px;font-weight:600;color:var(--q-txt);",
    "  display:flex;align-items:center;gap:8px;}",
    ".quiz-h4::before{content:'';width:3px;height:13px;background:var(--q-pri);border-radius:2px;opacity:.85;}",
    ".quiz-dist{display:flex;flex-direction:column;gap:9px;}",
    ".quiz-distrow{display:flex;align-items:center;gap:10px;font-size:12.5px;}",
    ".quiz-distname{flex:0 0 auto;min-width:96px;max-width:46%;color:var(--q-txt);word-break:break-word;}",
    ".quiz-distbar{flex:1 1 auto;height:8px;background:var(--q-line);border-radius:99px;overflow:hidden;}",
    ".quiz-distbar>i{display:block;height:100%;background:var(--q-bad);opacity:.75;border-radius:99px;}",
    ".quiz-distnum{flex:0 0 auto;color:var(--q-muted);font-variant-numeric:tabular-nums;}",
    ".quiz-wrong{display:flex;flex-direction:column;gap:12px;}",
    ".quiz-wcard{border:1px solid var(--q-line);border-radius:11px;padding:13px 15px;background:#fcfcfb;}",
    ".quiz-wq{font-size:13.5px;font-weight:600;line-height:1.65;margin-bottom:8px;word-break:break-word;}",
    ".quiz-wq .quiz-tag{font-size:11px;margin-right:6px;}",
    ".quiz-wline{font-size:12.5px;line-height:1.75;color:var(--q-txt);word-break:break-word;}",
    ".quiz-wline b{color:var(--q-muted);font-weight:600;}",
    ".quiz-wline .ok{color:var(--q-ok);font-weight:600;}",
    ".quiz-wline .bad{color:var(--q-bad);font-weight:600;}",
    ".quiz-empty{font-size:13px;color:var(--q-muted);padding:8px 0;}",

    /* 小屏：按钮整行、字号略放大，保证手指能点 */
    "@media (max-width:560px){",
    "  .quiz-card{padding:16px 14px;}",
    "  .quiz-stem{font-size:15px;}",
    "  .quiz-opt{font-size:14px;padding:12px;}",
    "  .quiz-big{font-size:38px;}",
    "  .quiz-distname{min-width:76px;}",
    "  .quiz-foot .quiz-btn{flex:1 1 100%;}",
    "}"
  ].join("\n");

  function injectStyle() {
    try {
      if (document.getElementById(STYLE_ID)) return;
      var st = document.createElement("style");
      st.id = STYLE_ID;
      st.type = "text/css";
      if (st.styleSheet) st.styleSheet.cssText = CSS;   // 老 IE
      else st.appendChild(document.createTextNode(CSS));
      var host = document.head || document.getElementsByTagName("head")[0] || document.documentElement;
      if (host) host.appendChild(st);
    } catch (e) { logErr(e); }   // 样式注入失败只影响外观
  }

  /* ======================================================================
   * 7. 渲染
   * ==================================================================== */

  function rootEl() {
    try { return document.getElementById(ROOT_ID); } catch (e) { return null; }
  }

  function paint(html) {
    var root = rootEl();
    if (!root) return false;      // 页面上没有挂载点：静默跳过（只维护内部状态）
    try { root.innerHTML = html; } catch (e) { logErr(e); return false; }
    return true;
  }

  function optButtons(item, ans) {
    var out = [], i, o, cls;
    for (i = 0; i < item.options.length; i++) {
      o = splitOpt(item.options[i]);
      cls = "quiz-opt";
      if (ans) {
        if (o.k === item.answer) cls += " is-ok";                  // 正确项标绿
        else if (o.k === ans.chosen) cls += " is-bad";             // 选错的标红
        else cls += " is-dim";
      }
      out.push('<button type="button" class="' + cls + '" data-act="pick" data-k="' +
        esc(o.k) + '"' + (ans ? " disabled" : "") + ">" +
        '<span class="quiz-k">' + esc(o.k) + "</span>" +
        '<span class="quiz-t">' + esc(o.t) + "</span></button>");
    }
    return out.join("");
  }

  function homeHtml() {
    var best = readBest();
    var cur = currentReaction();
    var canCurrent = !!cur;
    var src = STATE.opts.source === "all" ? "all" : "current";
    if (!canCurrent) src = "all";        // 还没分析过题目，只能从全部反应抽

    // 用固定 seed 数一下题库规模，仅用于首页文案（不参与本轮抽题）
    var total = 0;
    try { total = buildPool(makeRng(1)).length; } catch (e) { logErr(e); }

    var nBtns = [], i;
    for (i = 0; i < N_LIST.length; i++) {
      nBtns.push('<button type="button" class="quiz-segbtn' +
        (STATE.opts.n === N_LIST[i] ? " is-on" : "") +
        '" data-act="n" data-v="' + N_LIST[i] + '">' + N_LIST[i] + " 题</button>");
    }

    var bestHtml;
    if (best && best.total) {
      bestHtml = "历史最好成绩：<b>" + best.score + " / " + best.total + "</b>" +
        "（" + best.pct + "%）";
    } else {
      bestHtml = "历史最好成绩：<b>暂无</b>　完成一轮后自动记录";
    }

    var ctxHint = canCurrent
      ? "围绕当前题目：从最近一次分析的反应（" + esc(cur.name) + "）出 " +
        Math.max(1, STATE.opts.n - Math.min(2, Math.max(1, STATE.opts.n - 3))) +
        " 道，再用知识点相近的其它反应补足。"
      : "还没有分析结果，暂时只能从全部反应抽题。先去上方解析一道题，就能围绕它自测。";

    return '<div class="quiz-wrap">' +
      '<div class="quiz-head">' +
        '<div class="quiz-title">练习自测 <span class="quiz-mini">可离线 · 自动判分</span></div>' +
        '<div class="quiz-sub">题目由本地反应库生成，每题都有确定的标准答案；点击选项立即判定，'
      + '交卷后看知识点错题分布。当前题库共 <b>' + total + "</b> 道。" +
        "</div>" +
      "</div>" +
      '<div class="quiz-card">' +
        '<div class="quiz-field">' +
          '<div class="quiz-label">本轮题量</div>' +
          '<div class="quiz-seg">' + nBtns.join("") + "</div>" +
        "</div>" +
        '<div class="quiz-field">' +
          '<div class="quiz-label">题目来源</div>' +
          '<div class="quiz-seg">' +
            '<button type="button" class="quiz-segbtn' + (src === "current" ? " is-on" : "") +
              '" data-act="src" data-v="current"' + (canCurrent ? "" : " disabled") +
              ">围绕当前题目</button>" +
            '<button type="button" class="quiz-segbtn' + (src === "all" ? " is-on" : "") +
              '" data-act="src" data-v="all">全部反应</button>' +
          "</div>" +
          '<div class="quiz-hint">' + ctxHint + "</div>" +
        "</div>" +
        '<div class="quiz-actions">' +
          '<button type="button" class="quiz-btn is-primary" data-act="start">开始自测</button>' +
        "</div>" +
        '<div class="quiz-best">' + bestHtml + "</div>" +
      "</div>" +
      "</div>";
  }

  function quizHtml() {
    var i = STATE.index, total = STATE.total, item = STATE.items[i];
    if (!item) return homeHtml();
    var ans = STATE.answers[i] || null;
    var pct = total ? Math.round((i / total) * 100) : 0;
    var answered = 0, k;
    for (k = 0; k < STATE.answers.length; k++) if (STATE.answers[k]) answered++;

    var expl = "";
    if (ans) {
      expl = '<div class="quiz-expl">' +
        '<span class="quiz-verdict ' + (ans.correct ? "ok" : "bad") + '">' +
          (ans.correct ? "✓ 回答正确" : "✗ 回答错误，正确答案是 " + esc(item.answer)) +
        "</span>" +
        "<b>解析：</b>" + esc(item.explain) +
        "</div>";
    }

    var last = i >= total - 1;
    var notice = STATE.notice
      ? '<div class="quiz-hint" style="margin:0 0 10px;">⚠ ' + esc(STATE.notice) + "</div>"
      : "";

    return '<div class="quiz-wrap">' + notice +
      '<div class="quiz-top">' +
        '<div class="quiz-progress">' +
          '<div class="quiz-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="quiz-count">第 ' + (i + 1) + " / " + total + " 题　已答 " + answered +
            " 题　答对 " + scoreOf() + " 题</div>" +
        "</div>" +
        '<button type="button" class="quiz-link" data-act="quit">提前交卷</button>' +
      "</div>" +
      '<div class="quiz-card">' +
        '<div class="quiz-meta">' +
          '<span class="quiz-tag">' + esc(item.tag) + "</span>" +
          '<span class="quiz-ctx">' + esc(item.ctx.name) +
            (item.ctx.equation ? " · " + esc(item.ctx.equation) : "") + "</span>" +
        "</div>" +
        '<div class="quiz-stem">' + esc(item.stem) + "</div>" +
        '<div class="quiz-opts">' + optButtons(item, ans) + "</div>" +
        expl +
        '<div class="quiz-foot">' +
          '<button type="button" class="quiz-btn" data-act="prev"' +
            (i <= 0 ? " disabled" : "") + ">上一题</button>" +
          '<button type="button" class="quiz-btn" data-act="skip">跳过</button>' +
          '<button type="button" class="quiz-btn is-primary" data-act="next">' +
            (last ? "查看成绩" : "下一题") + "</button>" +
        "</div>" +
      "</div>" +
      "</div>";
  }

  function wrongList() {
    var out = [], i, a;
    for (i = 0; i < STATE.items.length; i++) {
      a = STATE.answers[i];
      if (!a || !a.correct) out.push({ item: STATE.items[i], ans: a || null });
    }
    return out;
  }

  function distHtml(wrong) {
    var map = {}, order = [], i, j, kp, it;
    for (i = 0; i < wrong.length; i++) {
      it = wrong[i].item;
      for (j = 0; j < it.knowledge.length; j++) {
        kp = it.knowledge[j];
        if (!kp) continue;
        if (!map[kp]) { map[kp] = 0; order.push(kp); }
        map[kp]++;
      }
    }
    if (!order.length) return "";
    order.sort(function (a, b) { return map[b] - map[a]; });   // 错得多的排前面
    var max = map[order[0]] || 1, rows = [], w;
    for (i = 0; i < order.length && i < 8; i++) {
      w = Math.max(8, Math.round((map[order[i]] / max) * 100));
      rows.push('<div class="quiz-distrow">' +
        '<span class="quiz-distname">' + esc(order[i]) + "</span>" +
        '<span class="quiz-distbar"><i style="width:' + w + '%"></i></span>' +
        '<span class="quiz-distnum">' + map[order[i]] + " 题</span>" +
        "</div>");
    }
    return '<div class="quiz-block">' +
      '<div class="quiz-h4">按知识点统计的错题分布</div>' +
      '<div class="quiz-dist">' + rows.join("") + "</div></div>";
  }

  function resultHtml() {
    var total = STATE.total, score = scoreOf();
    var pct = total ? Math.round((score / total) * 100) : 0;
    var wrong = wrongList();
    var verdict;
    if (!total) verdict = "本轮没有可出的题目。";
    else if (pct === 100) verdict = "全部答对，氧化还原这块已经很稳了。";
    else if (pct >= 80) verdict = "掌握良好，把下面几道错题再过一遍就稳了。";
    else if (pct >= 60) verdict = "基本掌握，建议重点看错题解析里的化合价变化。";
    else verdict = "还有明显漏洞，建议回到分步讲解与参考题再练一轮。";

    var best = readBest();
    var bestLine = best && best.total
      ? "历史最好：" + best.score + " / " + best.total + "（" + best.pct + "%）"
      : "历史最好：暂无";

    var noteLine = STATE.noteSaved > 0
      ? '<div class="quiz-hint">已把 ' + STATE.noteSaved + " 道错题写入错题本。</div>"
      : "";

    var wrongHtml;
    if (!wrong.length) {
      wrongHtml = '<div class="quiz-empty">本轮没有错题，全部答对 🎉</div>';
    } else {
      var cards = [], i, w, it, a, myTxt, corTxt;
      for (i = 0; i < wrong.length; i++) {
        w = wrong[i]; it = w.item; a = w.ans;
        myTxt = a && a.chosen ? optionText(it, a.chosen) : "（未作答）";
        corTxt = optionText(it, it.answer) || String(it.answer);
        cards.push('<div class="quiz-wcard">' +
          '<div class="quiz-wq"><span class="quiz-tag">' + esc(it.tag) + "</span>" +
            esc(it.stem) + "</div>" +
          '<div class="quiz-wline"><b>你的选择：</b><span class="bad">' + esc(myTxt) + "</span></div>" +
          '<div class="quiz-wline"><b>正确答案：</b><span class="ok">' + esc(corTxt) + "</span></div>" +
          '<div class="quiz-wline"><b>解析：</b>' + esc(it.explain) + "</div>" +
          "</div>");
      }
      wrongHtml = '<div class="quiz-wrong">' + cards.join("") + "</div>";
    }

    return '<div class="quiz-wrap">' +
      '<div class="quiz-head">' +
        '<div class="quiz-title">自测结果 <span class="quiz-mini">' + esc(bestLine) + "</span></div>" +
      "</div>" +
      '<div class="quiz-card">' +
        '<div class="quiz-score">' +
          '<div class="quiz-big">' + score + "<span> / " + total + "</span></div>" +
          '<div class="quiz-pct">正确率 ' + pct + "%　答错/未答 " + wrong.length + " 题</div>" +
          '<div class="quiz-verdict">' + esc(verdict) + "</div>" +
          noteLine +
        "</div>" +
        distHtml(wrong) +
        '<div class="quiz-block">' +
          '<div class="quiz-h4">错题回看（' + wrong.length + " 题）</div>" +
          wrongHtml +
        "</div>" +
        '<div class="quiz-actions">' +
          '<button type="button" class="quiz-btn is-primary" data-act="again">再来一轮</button>' +
          '<button type="button" class="quiz-btn" data-act="reset">回到首页</button>' +
        "</div>" +
      "</div>" +
      "</div>";
  }

  function renderHome() { paint(homeHtml()); }
  function renderQuiz() { paint(quizHtml()); }
  function renderResult() { paint(resultHtml()); }

  // 当前该画哪一屏（幂等：mount 多次调用不会叠加监听、不会丢状态）
  function renderCurrent() {
    if (STATE.active && !STATE.finished) renderQuiz();
    else if (STATE.finished) renderResult();
    else renderHome();
  }

  /* ======================================================================
   * 8. 交互
   * ==================================================================== */

  function findAct(el) {
    var guard = 0;
    while (el && guard++ < MAX_WALK) {
      if (el.getAttribute) {
        try { if (el.getAttribute("data-act")) return el; } catch (e) { /* ignore */ }
      }
      if (el.id === ROOT_ID) return null;
      el = el.parentNode;
    }
    return null;
  }

  function pickOption(k) {
    if (!STATE.active || STATE.finished) return;
    var i = STATE.index, item = STATE.items[i];
    if (!item || STATE.answers[i]) return;      // 已作答：不允许改（保证判分与统计的可解释性）
    STATE.answers[i] = { chosen: String(k || ""), correct: String(k) === item.answer };
    renderQuiz();
  }

  function goTo(i) {
    if (!STATE.active || STATE.finished) return;
    if (i < 0 || i >= STATE.total) return;
    STATE.index = i;
    renderQuiz();
  }

  function nextOrFinish() {
    if (!STATE.active || STATE.finished) return;
    if (STATE.index >= STATE.total - 1) finish();
    else { STATE.index++; renderQuiz(); }
  }

  function skipCurrent() {
    if (!STATE.active || STATE.finished) return;
    if (STATE.index >= STATE.total - 1) finish();
    else { STATE.index++; renderQuiz(); }
  }

  function finish() {
    if (!STATE.active) return;
    var total = STATE.total, score = scoreOf();
    var pct = total ? Math.round((score / total) * 100) : 0;
    saveBest(pct, score, total);                       // 内部已 try/catch
    STATE.noteSaved = pushWrongToNotes(wrongList());   // HWNotes 不存在时返回 0
    STATE.active = false;
    STATE.finished = true;
    renderResult();
  }

  function onRootClick(ev) {
    var node, act, v;
    try {
      node = findAct(ev && ev.target);
      if (!node) return;
      act = node.getAttribute("data-act");
      if (act === "n") {
        STATE.opts.n = clampInt(node.getAttribute("data-v"), 4, 8, DEFAULT_N);
        renderHome();
      } else if (act === "src") {
        v = node.getAttribute("data-v");
        STATE.opts.source = (v === "all") ? "all" : "current";
        renderHome();
      } else if (act === "start") {
        start(STATE.opts);
      } else if (act === "pick") {
        pickOption(node.getAttribute("data-k"));
      } else if (act === "prev") {
        goTo(STATE.index - 1);
      } else if (act === "next") {
        nextOrFinish();
      } else if (act === "skip") {
        skipCurrent();
      } else if (act === "quit") {
        finish();
      } else if (act === "again") {
        start(STATE.opts);
      } else if (act === "reset") {
        reset();
      }
    } catch (e) {
      logErr(e);   // 任何交互异常都不能让页面白屏
    }
  }

  /* ======================================================================
   * 9. 对外 API
   * ==================================================================== */

  // 挂载：找 #quizRoot；找不到静默返回；重复调用安全（幂等）
  function mount() {
    try {
      var root = rootEl();
      if (!root) return false;
      injectStyle();
      if (!root.__hwQuizBound) {
        root.addEventListener("click", onRootClick, false);
        root.__hwQuizBound = true;
      }
      renderCurrent();
      return true;
    } catch (e) {
      logErr(e);
      return false;
    }
  }

  /**
   * 开始一轮
   * @param {object} opts { source: "current" | "all", n: 4|6|8 }
   * @return {boolean} 是否成功开始
   */
  function start(opts) {
    try {
      opts = opts || {};
      var n = clampInt(opts.n, 4, 8, STATE.opts.n || DEFAULT_N);
      var source = (opts.source === "all") ? "all" : "current";
      var notice = "";

      var C = core();
      if (!C) {
        STATE.active = false;
        STATE.finished = false;
        STATE.notice = "未找到题库（core.js 未加载），暂时无法自测。";
        renderHome();
        return false;
      }

      // 没有最近一次分析结果时，「围绕当前题目」自动降级为「全部反应」
      var cur = currentReaction();
      if (source === "current" && !cur) {
        source = "all";
        notice = "尚未分析题目，本轮改为从全部反应抽题。";
      }

      STATE.round++;
      // seed 只影响「抽哪些题、选项怎么排」，每题答案始终由数据算出
      var rand = makeRng((now() | 0) + STATE.round * 7919);

      var pool = buildPool(rand);
      if (!pool.length) {
        STATE.active = false;
        STATE.finished = false;
        STATE.notice = "题库为空，无法开始自测。";
        renderHome();
        return false;
      }

      var items = pickRound(pool, n, source, cur ? cur.id : "", rand);
      if (!items.length) {
        STATE.active = false;
        STATE.finished = false;
        STATE.notice = "没有抽到可用题目，请稍后重试。";
        renderHome();
        return false;
      }

      STATE.items = items;
      STATE.total = items.length;
      STATE.index = 0;
      STATE.answers = [];
      var i;
      for (i = 0; i < items.length; i++) STATE.answers.push(null);
      STATE.active = true;
      STATE.finished = false;
      STATE.noteSaved = 0;
      STATE.opts = { n: n, source: source };
      STATE.notice = notice;

      renderQuiz();
      return true;
    } catch (e) {
      logErr(e);
      return false;
    }
  }

  // 对外状态快照（复制，外部改不到内部）
  function state() {
    var answers = [], i, a;
    try {
      for (i = 0; i < STATE.answers.length; i++) {
        a = STATE.answers[i];
        answers.push(a ? { chosen: a.chosen, correct: a.correct } : null);
      }
      return {
        active: !!STATE.active,
        finished: !!STATE.finished,
        index: STATE.index,
        total: STATE.total,
        score: scoreOf(),
        answers: answers
      };
    } catch (e) {
      logErr(e);
      return { active: false, finished: false, index: 0, total: 0, score: 0, answers: [] };
    }
  }

  function reset() {
    try {
      STATE.active = false;
      STATE.finished = false;
      STATE.index = 0;
      STATE.total = 0;
      STATE.items = [];
      STATE.answers = [];
      STATE.notice = "";
      STATE.noteSaved = 0;
      renderHome();
      return true;
    } catch (e) {
      logErr(e);
      return false;
    }
  }

  /* ======================================================================
   * 10. 暴露 + 自动挂载
   * ==================================================================== */

  /* 题库真实规模：首页「题库速览」用了很多年的 "≈131" 是写死的，
   * 反应库从 8 条扩到 18 条后这个数字早就对不上了。这里按同一套生成规则
   * （buildReactionItems）真算一遍，且用固定随机源，保证每次刷新数字一致。 */
  function poolSize() {
    try {
      var pool = buildPool(makeRng(20240101));
      return pool ? pool.length : 0;
    } catch (e) {
      logErr(e);
      return 0;
    }
  }

  window.HWQuiz = {
    version: VERSION,
    mount: mount,
    start: start,
    state: state,
    reset: reset,
    poolSize: poolSize
  };

  // DOM 就绪后自动挂一次。脚本通常在 </body> 前加载，此时 readyState 仍可能是 loading。
  try {
    var auto = function () { try { mount(); } catch (e) { logErr(e); } };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", auto, false);
    } else {
      setTimeout(auto, 0);
    }
  } catch (e) {
    logErr(e);
  }
})();
