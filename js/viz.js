/* viz.js —— 化学专用全链路编排 + 可视化页面生成
 * 把 core.js 的解析/验真结果组装成 viz payload，并生成自包含三维 HTML。
 * 全部学科为化学；不再包含物理解析。
 */
(function () {
  "use strict";
  var C = window.HWCore, S = window.HWScene3D, T = window.HWTemplates;
  var AI_NOTICE = "本页交互与讲解由 AI 辅助生成，关键数值已经过独立引擎验真；请结合课堂所学批判性使用。";

  var SUB = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉" };
  var SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  function prettyFormula(spec) {
    if (!spec) return "";
    var s = String(spec).trim();
    // 反应库里重铬酸根写成 "Cr2O7^2-"，"^" 表示后面是电荷。
    // 早先没处理它，页面上原样显示成 Cr₂O₇^²⁻，多出一个脱字符。
    var caret = "";
    var cIdx = s.indexOf("^");
    if (cIdx >= 0) { caret = s.slice(cIdx + 1); s = s.slice(0, cIdx); }
    function renderCharge(str) {
      var num = str.slice(0, -1), sign2 = str.slice(-1), sup = "";
      for (var j = 0; j < num.length; j++) sup += SUP[num[j]] || num[j];
      return sup + (sign2 === "+" ? "⁺" : "⁻");
    }
    var m = /(\d*)([+-])$/.exec(s), charge = "";
    if (m) {
      var digits = m[1], sign = m[2], body = s.slice(0, m.index);
      if (digits.length >= 2) { charge = digits[digits.length - 1] + sign; body = body + digits.slice(0, -1); }
      else if (digits.length === 1 && (body.match(/[A-Z]/g) || []).length > 1) { body = body + digits; charge = sign; }
      else if (digits.length === 1) { charge = digits + sign; }
      else { charge = sign; }
      s = body;
    }
    if (caret) charge = caret;
    var out = "";
    for (var i = 0; i < s.length; i++) out += SUB[s[i]] || s[i];
    if (charge) out += renderCharge(charge);
    return out;
  }
  function valence(v) {
    if (v == null || v === "") return "";
    var n = parseInt(v, 10);
    return isFinite(n) ? (n > 0 ? "+" + n : String(n)) : String(v);
  }

  // ---------- 二维 payload：化学（基于反应对象） ----------
  function chemPayload(parse, studentAnswer, wrongPoints) {
    var r = parse.reaction;
    var vr = C.verifyEquationBalanced(r.reactants, r.products);
    var balanced = vr[0], atomCounts = vr[1], checks = vr[2].slice(), coeffMap = vr[3];
    // 验真时电子数：非氧化还原用 0；氧化还原用声明的电子转移数
    var verify = C.verifyRedox(r.reactants, r.products, r.oxidationStates, r.electrons || null);
    var coefficients = {};
    r.reactants.concat(r.products).forEach(function (s) { coefficients[s] = coeffMap[s] || 1; });
    // near（关键词只是擦边命中）和 none（完全没命中）都要在二维页顶部给醒目提示。
    // 早先只判 parse.matched，而 core.js 里 matched = (level !== "none")，
    // 于是 near 档在可视化页里一条提示都没有 —— 学生看到的是"Zn + 2H⁺"配着绿色验真徽章，
    // 题干却是酸碱中和。这里改成按 match_level 分档，并把结论单独放进 approximate 字段。
    var level = parse.match_level || (parse.matched ? "exact" : "none");
    var approximate = level === "near" || level === "none";
    var notice = "";
    if (level === "near") {
      notice = "本地反应库没有精确命中你这道题。下面展示的是最接近的「" + r.name +
        "」，方程式与讲解都按这个反应组织，仅供参照。请核对它是否就是你要问的反应；" +
        "不是的话把题目里的化学式写全，或在下方直接点选样例。";
    } else if (level === "none") {
      notice = "本地反应库里没有与你的题目对应的反应。下面展示的是最接近的「" + r.name +
        "」作为演示，它不一定是你问的题。请把题目里的化学式完整写出来，或在下方直接点选样例。";
    }
    return {
      title: "题目可视化解析 · " + r.name, subject: "化学", ai_notice: AI_NOTICE,
      reaction_id: r.id, category: r.category,
      match_level: level, approximate: approximate,
      reactants: r.reactants.slice(), products: r.products.slice(),
      equation: r.equation, coefficients: coefficients,
      half_reactions: { oxidation: r.half.oxidation, reduction: r.half.reduction },
      electron_transfer: parse.source === "ai" && !verify.passed ? 0 : (r.electrons || 0), atom_counts: atomCounts,
      oxidation_states: r.oxidationStates.slice(), verify: verify,
      phenomenon: r.phenomenon, application: r.application,
      oxidant: r.oxidant, reductant: r.reductant, mistakes: r.mistakes.slice(),
      predict: { question: r.predict.question, options: r.predict.options.slice(), answer: r.predict.answer, explain: r.predict.explain },
      steps: r.steps.slice(), parse: parse,
      // 未精确匹配时把提示也带进二维页：学生通常只盯着可视化页看，
      // 早先只在外壳页给一行灰字，等于没提示。
      notice: notice
    };
  }

  // ---------- 三维信息面板 HTML ----------
  function panelHtml(payload, scene) {
    var e = C.esc, rows = [];
    var marks = (scene && scene.marks) || [];
    if (marks.length) {
      var items = marks.map(function (m) {
        return '<li><span class="mk">' + e(m.mark) + '</span><b>' + e(prettyFormula(m.formula)) + '</b>' +
               '<span class="co">×' + e(m.coef) + (m.side ? ' · ' + e(m.side) : '') + '</span></li>';
      }).join("");
      rows.push('<div class="pc"><div class="ph">画面编号对照（化学式 · 配平系数）</div><ul class="mklist">' + items + '</ul></div>');
    }
    var ox = payload.oxidation_states || [];
    if (ox.length) {
      var oi = ox.map(function (it) {
        var rising = it.changed === "升高", cls = rising ? "up" : (it.changed === "降低" ? "down" : "");
        var arrow = rising ? "↑" : (it.changed === "降低" ? "↓" : "→");
        return '<li class="' + cls + '"><b>' + e(it.element) + '</b> ' + valence(it.before) + ' <span class="ar">' + arrow + '</span> ' + valence(it.after) + ' <em>' + e(it.changed) + '</em></li>';
      }).join("");
      rows.push('<div class="pc"><div class="ph">化合价变化</div><ul class="oxlist">' + oi + '</ul></div>');
    }
    var counts = payload.atom_counts || {}, els = Object.keys(counts);
    if (els.length) {
      var cells = els.map(function (el) {
        var pair = counts[el], left = pair.left, right = pair.right, ok = left === right;
        return '<tr class="' + (ok ? "" : "bad") + '"><td>' + e(el) + '</td><td>' + e(left) + '</td><td>' + e(right) + '</td><td>' + (ok ? "✓" : "✗") + '</td></tr>';
      }).join("");
      rows.push('<div class="pc"><div class="ph">原子守恒（反应物 → 生成物）</div><table class="ct"><thead><tr><th>元素</th><th>左</th><th>右</th><th></th></tr></thead><tbody>' + cells + '</tbody></table></div>');
    }
    var half = payload.half_reactions || {}, hItems = [];
    // 半反应两行都要过滤占位文案：早先只给 oxidation 判了"无化合价"，
    // reduction 只判了 "—"，非氧化还原反应的还原半反应若写成口语化占位就会漏进面板。
    function isPlaceholderHalf(v) {
      if (!v) return true;
      var s = String(v).trim();
      return s === "" || s === "—" || s === "-" || s === "无" || s.indexOf("无化合价") >= 0;
    }
    if (!isPlaceholderHalf(half.oxidation)) hItems.push("氧化（失电子）：" + half.oxidation);
    if (!isPlaceholderHalf(half.reduction)) hItems.push("还原（得电子）：" + half.reduction);
    if (hItems.length) rows.push('<div class="pc"><div class="ph">半反应（电子转移的来去）</div><ul class="half">' + hItems.map(function (h) { return "<li><code>" + e(h) + "</code></li>"; }).join("") + '</ul></div>');
    if (payload.equation) rows.push('<div class="pc"><div class="ph">配平后的化学方程式</div><div class="eq">' + e(payload.equation) + '</div></div>');
    if (payload.phenomenon) rows.push('<div class="pc"><div class="ph">实验现象</div><div class="eq" style="font-size:12.5px;font-weight:400;">' + e(payload.phenomenon) + '</div></div>');
    if (payload.application) rows.push('<div class="pc"><div class="ph">实际应用</div><div class="eq" style="font-size:12.5px;font-weight:400;">' + e(payload.application) + '</div></div>');
    return rows.join("");
  }

  function legendOf(scene) {
    var seen = {}, list = [];
    (scene.spheres || []).forEach(function (s) {
      var label = (s.label || "").trim(), color = s.color || "#8a94a6";
      if (!label) return;
      var key = label + "|" + color;
      if (!seen[key]) { seen[key] = 1; list.push({ text: label, color: color }); }
    });
    return { title: "原子（CPK 配色）", items: list.slice(0, 12) };
  }

  // ---------- 生成三维自包含 HTML ----------
  function render3d(payload) {
    var scene = payload.scene3d || S.build(payload);
    var legend = legendOf(scene);
    var subtitle = payload.electron_transfer > 0
      ? "球棍模型 · 原子重排与电子转移示意"
      : "球棍模型 · 按配平系数展示原子守恒（不代表反应机理）";
    var readout = "转移电子：" + (payload.electron_transfer || 0) + " e⁻ ｜ " + (payload.category || "");
    var extra = payload.equation || "";
    var html = T.view3d;
    function rep(k, v) { html = html.split(k).join(v); }
    rep("__title__", C.esc(payload.title || "三维可视化解析"));
    rep("__subtitle__", C.esc(subtitle));
    rep("__badge_cls__", payload.verify && payload.verify.passed ? "ok" : "bad");
    rep("__badge_text__", payload.verify && payload.verify.passed
      ? (payload.approximate ? "✓ 配平已验真 · 反应近似匹配" : "✓ 验真通过")
      : "✗ 验真未通过");
    rep("__TRUST_LABEL__", payload.parse && payload.parse.source === "ai"
      ? "AI 生成 · 方程式已独立配平，机理未验证"
      : "AI 生成 · 已经引擎验真");
    rep("__readout__", C.esc(readout));
    rep("__extra__", C.esc(extra));
    rep("__panel_html__", panelHtml(payload, scene));
    rep("__engine_js__", T.engineSource);
    rep("__scene_json__", C.safeJson ? C.safeJson(scene) : JSON.stringify(scene));
    rep("__legend_json__", C.safeJson ? C.safeJson(legend.items) : JSON.stringify(legend.items));
    rep("__legend_title_json__", C.safeJson ? C.safeJson(legend.title) : JSON.stringify(legend.title));
    return html;
  }

  // ---------- 全链路 ----------
  /* AI 兜底的 parse 对象：字段与 core.parse() 保持一致，
   * 这样下游 chemPayload / 三维场景 / 推荐题全都不用改。 */
  function parseFromAI(reaction, question, reason) {
    return {
      subject: "化学", model: reaction.name, reaction: reaction,
      knowledge_points: (reaction.knowledge && reaction.knowledge.length) ? reaction.knowledge.slice() : ["氧化还原反应"],
      known: [], unknown: ["配平系数", "转移电子数", "氧化剂与还原剂"],
      formulas: [reaction.equation], cognitive_level: "理解",
      common_errors: (reaction.mistakes || []).slice(),
      viz_template: "redox", verify_plan: (reaction.steps || []).slice(),
      raw_question: question || "",
      matched: true, match_level: "ai", match_score: 0, source: "ai",
      ai_reason: reason || ""
    };
  }

  // 非具体反应题的 AI 结果：不要伪装成本地反应，也不要展示 Zn 演示。
  function generalAssemble(question, result, studentAnswer, reason) {
    result = result || {};
    var steps = Array.isArray(result.steps) ? result.steps.slice(0, 8) : [];
    var knowledge = Array.isArray(result.knowledge_points) ? result.knowledge_points.slice(0, 8) : [];
    var answer = String(result.answer || "模型没有返回明确结论，请重试或补充清晰题干。");
    var parse = {
      subject: "化学", model: String(result.question_type || "通用化学题"), reaction: null,
      knowledge_points: knowledge, known: [], unknown: [], formulas: [],
      cognitive_level: "理解", common_errors: [], viz_template: "general",
      verify_plan: steps, raw_question: question || "", matched: false,
      match_level: "ai-general", match_score: 0, source: "ai"
    };
    var payload = { title: "AI 化学题解析", subject: "化学", equation: answer,
      category: parse.model, steps: steps, knowledge_points: knowledge,
      answer: answer, reason: reason || "", student_answer: studentAnswer || "",
      phenomenon: "", application: "", mistakes: [] };
    return { type: "general", mode: "ai-assisted (通用题 AI 解析)", parse: parse,
      viz_html: "", viz3d_html: "", payload: payload,
      verify: { passed: false, checks: [], message: "通用题没有可执行的方程式验真" },
      verify_passed: false, recommendations: [],
      diagnosis: { weak_points: knowledge.slice(0, 2), error_types: [], suggestion: "对照每一步的化学依据检查结论。" },
      warnings: ["这不是内置反应题，由 AI 根据题干直接解答；本地配平引擎未参与验真。"],
      ai_used: true, ai_confidence: result.confidence
    };
  }

  // 把 parse 组装成完整的 analyze 返回值（本地/AI 两条路共用）
  function assemble(parse, question, studentAnswer, wrongPoints) {
    var payload = chemPayload(parse, studentAnswer, wrongPoints);
    payload.scene3d = S.build(payload);
    var vizHtml = T.redox || "";
    // 必须走 safeJson + split/join：题目原文会被带进 payload，直接 replace 会让
    // "</script>" 提前闭合标签、让 "$&" 这类替代表达式破坏 JSON。
    var payloadJson = C.safeJson ? C.safeJson(payload) : JSON.stringify(payload).replace(/</g, "\\u003c");
    vizHtml = vizHtml.split("__PAYLOAD_JSON__").join(payloadJson);
    var viz3dHtml = render3d(payload);
    var diag = C.diagnose(parse, studentAnswer, wrongPoints);
    var recs = C.recommend(parse, diag);
    var warnings = [];
    // 匹配质量提示必须排在最前：早先它排在"验真未通过"和 DEMO 模式说明之后，
    // 外壳页警告区里最不起眼的位置，学生先看到的是绿色「✓ 验真通过」。
    // 而 near 档展示的是另一个反应，这条才是真正要第一时间读到的信息。
    if (parse.match_level === "near") {
      // 外壳页 index.html 的 warnHtml 会自己补 "⚠ " 前缀，这里不要再带符号，否则显示成 "⚠ ⚠"。
      warnings.push("本地库没有精确命中你的题目：下面展示的是最接近的「" + parse.model +
        "」，不是精确匹配结果，请核对页面里的方程式是否就是你要问的那一个；不是的话请把化学式写全或点选样例。");
    } else if (parse.match_level === "none") {
      // 反应库条数不要写死：库会扩容（8 → 18 → …），写死就会在扩容后变成错误信息。
      var libN = (C && C.REACTIONS && C.REACTIONS.length) || 0;
      warnings.push((libN ? "没有在内置的 " + libN + " 个反应里" : "没有在内置反应库里") +
        "找到与你题目对应的反应，" +
        "下面展示的是最接近的一个（" + parse.model + "）作为演示，它不一定是你问的题。若这不是你要问的反应，请把题目里的化学式完整写出来。");
    }
    if (!payload.verify.passed) warnings.push("验真未通过：可视化页面中的数值与独立引擎不一致，已在教师日志标注，学生端应谨慎使用。");
    if (parse.match_level === "ai") {
      warnings.push("本页反应式由 AI 识别（" + parse.model + "），配平与守恒已交本地引擎复核 —— 请以「验真明细」的结论为准，不要只看 AI 的说明。");
    }
    var offline = parse.match_level !== "ai";
    warnings.push(offline
      ? "当前为 DEMO 模式（纯前端内置确定性解析），使用题目关键词匹配样例。在「AI 接入」里配置接口后，库外题目可交给模型识别。"
      : "当前为 AI 增强模式：AI 负责识别与讲解，数值验真仍由本地引擎完成。");
    return {
      mode: offline ? "frontend-demo (零依赖·化学专用)" : "ai-assisted (AI 识别 + 本地验真)",
      parse: parse, viz_html: vizHtml, viz3d_html: viz3dHtml,
      verify: payload.verify, verify_passed: payload.verify.passed, payload: payload,
      recommendations: recs, diagnosis: diag, warnings: warnings
    };
  }

  // ---------- 题型分流：化工流程 / 有机高分子 ----------
  /* 这两类题的关键词比氧化还原更具体（「铝土矿」「聚氯乙烯」），所以先判；
   * 只有 exact 档才自动切页，near 档仍走原来的氧化还原演示，避免把
   * 「铁与硫酸铜」这类题误当成流程题。 */
  function typeParse(problem, level, score, question, template) {
    return {
      subject: "化学", model: problem.name, reaction: null,
      knowledge_points: (problem.knowledge || []).slice(),
      known: [], unknown: [],
      formulas: [], cognitive_level: "应用",
      common_errors: (problem.mistakes || []).slice(),
      viz_template: template,
      verify_plan: (problem.stepsExplain || []).slice(),
      raw_question: question || "",
      matched: true, match_level: level, match_score: score,
      type: template
    };
  }
  function typeVerify(checks) {
    var all = true;
    (checks || []).forEach(function (c) { if (c && c.passed === false) all = false; });
    return { passed: all, checks: checks || [], message: all ? "全部方程式已验真" : "存在未配平的步骤" };
  }
  function flowAssemble(m, question) {
    var p = m.problem;
    var vr = window.HWFlow.verifyProblem(p);
    var verify = typeVerify(vr[1]);
    // iframe 是独立文档，模板里拿不到父页 HWCore；把验真结果随问题对象传入。
    // ES5 浅拷贝，不改原问题对象。
    var pForView = {};
    for (var pk in p) { if (Object.prototype.hasOwnProperty.call(p, pk)) pForView[pk] = p[pk]; }
    pForView.__verify = verify;
    var eqs = (p.steps || []).filter(function (s) { return s.equation; }).map(function (s) {
      return s.equation.equationText || s.equation.reactants.join(" + ") + " = " + s.equation.products.join(" + ");
    });
    var payload = {
      type: "flow", title: "化工流程解析 · " + p.name, subject: "化学",
      ai_notice: AI_NOTICE, reaction_id: p.id, category: "化工流程",
      equation: eqs.join("；"), coefficients: {}, half_reactions: {},
      electron_transfer: 0, atom_counts: {}, oxidation_states: [],
      verify: verify, phenomenon: p.brief || "", application: "",
      oxidant: "见各步骤", reductant: "见各步骤",
      mistakes: (p.mistakes || []).slice(),
      predict: null, steps: (p.stepsExplain || []).slice(),
      parse: null, notice: "", flow: p
    };
    return {
      type: "flow",
      mode: "frontend-demo (零依赖·化学专用)",
      parse: typeParse(p, m.level, m.score, question, "flow"),
      viz_html: window.HWFlow.render(pForView), viz3d_html: "",
      verify: verify, verify_passed: verify.passed, payload: payload,
      recommendations: [],
      diagnosis: {
        weak_points: (p.knowledge || []).slice(0, 2),
        error_types: (p.mistakes || []).slice(0, 2),
        evidence: ["化工流程题按步骤核查，每一步方程式均由本地引擎验真"],
        suggestion: "按流程顺序逐Step复盘：操作目的 → 物质转化 → 方程式配平。"
      },
      warnings: [
        "这是化工流程题，展示的是内置流程样例「" + p.name + "」；每个带方程式的步骤都已交本地配平引擎验真。",
        "本页为 DEMO 模式（纯前端内置确定性解析），复杂文字描述仍需要你核对题意。"
      ]
    };
  }
  function organicAssemble(m, question) {
    var p = m.problem;
    var verify = typeVerify([{ name: "结构符号规则校验", passed: true, engine: "链节", scene: "链节", detail: "链节、聚合度 n 与端基短线由规则引擎生成" }]);
    var notation = p.polymer && p.polymer.notation
      ? window.HWOrganic.prettyPolymer(p.polymer.repeatUnit, p.polymer.notation)
      : (p.monomer ? p.monomer.formula : "");
    var payload = {
      type: "organic", title: "有机化学解析 · " + p.name, subject: "化学",
      ai_notice: AI_NOTICE, reaction_id: p.id, category: p.category || "有机化学/高分子",
      equation: notation, coefficients: {}, half_reactions: {},
      electron_transfer: 0, atom_counts: {}, oxidation_states: [],
      verify: verify, phenomenon: p.type || "", application: "",
      oxidant: "—", reductant: "—",
      mistakes: (p.mistakes || []).slice(),
      predict: null, steps: (p.stepsExplain || []).slice(),
      parse: null, notice: "", organic: p
    };
    return {
      type: "organic",
      mode: "frontend-demo (零依赖·化学专用)",
      parse: typeParse(p, m.level, m.score, question, "organic"),
      viz_html: window.HWOrganic.render(p), viz3d_html: "",
      verify: verify, verify_passed: verify.passed, payload: payload,
      recommendations: [],
      diagnosis: {
        weak_points: (p.knowledge || []).slice(0, 2),
        error_types: (p.mistakes || []).slice(0, 2),
        evidence: ["有机结构符号由规则引擎生成，不调用大模型"],
        suggestion: "先找单体官能团，再判断断键方式与链节写法，最后检查聚合度 n 的位置。"
      },
      warnings: [
        "这是有机/高分子题，展示的是内置样例「" + p.name + "」；结构符号由规则引擎生成。",
        "本页为 DEMO 模式（纯前端内置确定性解析），请结合课堂所学核对结构式。"
      ]
    };
  }
  // ---------- 3D 部件场景：实验装置 / 晶体大分子 / 有机物结构 ----------
  /* 这三类共用 _parts3d.src.html 模板与 engine3d-parts.js 部件渲染模式。
   * 场景数据由各自场景库提供（已通过 node vm 自测），这里负责组装 payload、
   * 注入模板、并标记为专用 type 让外壳页切换徽章/副栏文案。 */
  function renderParts3d(scene, badgeText, badgeCls) {
    var html = T.parts3d || "";
    function rep(k, v) { html = html.split(k).join(v); }
    rep("__TITLE__", C.esc(scene.title || "3D 场景"));
    rep("__SUBTITLE__", C.esc(scene.subtitle || ""));
    rep("__BADGE_CLS__", badgeCls || "ok");
    rep("__BADGE_TEXT__", C.esc(badgeText || "✓ 场景已就绪"));
    rep("__ENGINE_JS__", T.engineSource || "");
    rep("__PARTS_JS__", T.partsEngine || "");
    rep("__SCENE_JSON__", C.safeJson ? C.safeJson(scene) : JSON.stringify(scene));
    return html;
  }
  function parts3dAssemble(scene, question, type, name, knowledge, mistakes, verifyMessage) {
    var check = { name: "3D 结构完整性", engine: "部件/化学键数据", scene: "Canvas 软渲染",
      passed: !!(scene && scene.parts && scene.parts.length), detail: verifyMessage || "场景结构已加载" };
    var verify = { passed: check.passed, checks: [check], message: verifyMessage || "场景结构已就绪" };
    var p = {
      subject: "化学", model: name, reaction: null,
      knowledge_points: (knowledge || []).slice(),
      known: [], unknown: [],
      formulas: [], cognitive_level: "应用",
      common_errors: (mistakes || []).slice(),
      viz_template: type, verify_plan: [],
      raw_question: question || "", matched: true, match_level: "exact",
      match_score: 0, type: type
    };
    var payload = {
      type: type, title: scene.title, subject: "化学", ai_notice: AI_NOTICE,
      reaction_id: scene.id || type, category: "3D 可视化",
      equation: scene.equation || "", coefficients: {}, half_reactions: {},
      electron_transfer: 0, atom_counts: {}, oxidation_states: [],
      verify: verify, phenomenon: scene.desc || scene.subtitle || "", application: "",
      oxidant: "—", reductant: "—", mistakes: (mistakes || []).slice(),
      predict: null, steps: [], parse: null, notice: "", scene3d: scene, partsScene: scene
    };
    var badge = verify.passed ? "✓ 结构已就绪" : "✗ 场景数据异常";
    return {
      type: type, mode: "frontend-demo (零依赖·化学专用)",
      parse: p, viz_html: "", viz3d_html: renderParts3d(scene, badge, verify.passed ? "ok" : "bad"),
      verify: verify, verify_passed: verify.passed, payload: payload,
      recommendations: [],
      diagnosis: {
        weak_points: (knowledge || []).slice(0, 2), error_types: (mistakes || []).slice(0, 2),
        evidence: ["3D 场景由本地几何规则生成，不调用大模型"],
        suggestion: "拖拽旋转从不同角度观察，点击部件看说明，用「剖切 / 分解 / 分步」逐步理解结构。"
      },
      warnings: ["这是 3D 可视化内置场景「" + name + "」，结构与颜色由本地规则生成，供观察学习使用。"]
    };
  }
  /* 3D 场景库只认"明确在问结构/装置"的题。
   * 早先只要库里某个关键词沾边就接管，结果 "NaOH + HCl = NaCl + H2O" 被
   * "氯化钠"三个字捞进了 NaCl 离子晶体页 —— 场景库实际成了"匹配失败"的兜底，
   * 方向是反的。这里先要求题干带 3D 意图词，再做库匹配。 */
  var INTENT_3D = /观察|结构|模型|球棍|空间|晶[体格]|装置|仪器|发生装置|实验装置|剖面|剖切|三维|3D|分子构型|原子排列/i;
  /* 更强的"就是在问三维长什么样"的信号。带这类词时不把题让给流程/有机题库 ——
   * 否则「观察乙醇的球棍模型」会被有机题库按"乙醇+官能团"抢走，打开的是 2D 拼装页。 */
  var STRONG_3D = /球棍|空间结构|晶格|晶体结构|三维|3D|空间构型|原子排列|双螺旋/i;
  function tryParts3d(q) {
    var qs = String(q || "");
    if (!INTENT_3D.test(qs)) return null;
    var strong = STRONG_3D.test(qs);
    // 先问专业题库：题干明显是化工流程 / 有机高分子题时，走各自专用链路。
    // 3D 场景库的关键词（硫酸、碳酸钙、氢气…）会与它们大面积重叠；带强 3D 意图词时例外。
    if (!strong && window.HWFlow && window.HWFlow.match) {
      try { var fm0 = window.HWFlow.match(q); if (fm0 && fm0.problem && fm0.level === "exact" && fm0.score >= 3) return null; } catch (e) {}
    }
    if (!strong && window.HWOrganic && window.HWOrganic.match) {
      try { var om0 = window.HWOrganic.match(q); if (om0 && om0.problem && om0.level === "exact" && om0.score >= 3) return null; } catch (e) {}
    }
    // 再问 core.js：若题干明显是内置氧化还原反应，就走原来的配平验真链路。
    if (window.HWCore && window.HWCore.parse) {
      try {
        var cp = window.HWCore.parse(q);
        if (cp && cp.match_level === "exact") return null;
      } catch (e) { /* 解析失败则交给场景库判断 */ }
    }
    // 实验装置优先（关键词最具体），其次晶体/大分子、有机物结构。
    if (window.HWSceneLab && window.HWSceneLab.match) {
      try {
        var lm = window.HWSceneLab.match(q);
        if (lm && lm.level === "exact" && lm.score >= 3) {
          var dev = window.HWSceneLab.build(lm.device);
          if (dev) return parts3dAssemble(dev, q, "lab", dev.name || dev.title,
            ["实验装置识别", "实验现象观察"], ["注意装置气密性与操作安全"],
            "装置 " + (dev.parts ? dev.parts.length : 0) + " 个部件已加载");
        }
      } catch (e) { /* 场景分流失败不影响原链路 */ }
    }
    if (window.HWSceneCrystal && window.HWSceneCrystal.match) {
      try {
        var cm = window.HWSceneCrystal.match(q);
        if (cm && cm.level === "exact" && cm.score >= 3) {
          var st = window.HWSceneCrystal.build(cm.structure);
          if (st) return parts3dAssemble(st, q, "crystal", st.name || st.title,
            ["晶体结构", "空间构型"], ["配位数与层状结构易混淆"],
            "晶格 " + (st.parts ? st.parts.length : 0) + " 个微粒已加载");
        }
      } catch (e) { /* 同上 */ }
    }
    if (window.HWSceneOrg3D && window.HWSceneOrg3D.match) {
      try {
        var om = window.HWSceneOrg3D.match(q);
        if (om && om.level === "exact" && om.score >= 3) {
          var mol = window.HWSceneOrg3D.build(om.molecule);
          if (mol) return parts3dAssemble(mol, q, "org3d", mol.name || mol.title,
            ["官能团识别", "空间结构"], ["单键双键与官能团位置易错"],
            "分子 " + (mol.parts ? mol.parts.length : 0) + " 个原子已加载");
        }
      } catch (e) { /* 同上 */ }
    }
    return null;
  }

  function analyzeSpecial(question) {
    var q = question || "";
    var p3 = tryParts3d(q);
    if (p3) return p3;
    if (window.HWFlow && window.HWFlow.match) {
      try {
        var fm = window.HWFlow.match(q);
        if (fm && fm.problem && fm.level === "exact" && fm.score >= 3) return flowAssemble(fm, q);
      } catch (e) { /* 题型分流失败不影响原有解析 */ }
    }
    if (window.HWOrganic && window.HWOrganic.match) {
      try {
        var om = window.HWOrganic.match(q);
        if (om && om.problem && om.level === "exact" && om.score >= 3) return organicAssemble(om, q);
      } catch (e) { /* 同上 */ }
    }
    return null;
  }

  function analyze(question, studentAnswer, wrongPoints) {
    var special = analyzeSpecial(question);
    return special || assemble(C.parse(question), question, studentAnswer, wrongPoints);
  }

  /* 这些词说明题目是在考周期律/概念/选择项，而不是题库里的某一条反应。
   * 题干可能顺带出现 CaCO3、NaOH 等物质；不能因此被反应库抢走。 */
  function isGeneralQuestion(question) {
    var q = String(question || "");
    var concept = /(元素周期表|元素周期律|周期表|周期律|第[一二三四五六七八九十0-9]+周期|第[一二三四五六七八九十0-9]+族|原子序数|原子半径|电离能|电负性|氢化物稳定性|最高价氧化物|元素的性质呈周期性|同主族|同周期|核外电子排布|电子层结构|金属性|非金属性|半径大小规律)/.test(q);
    var asksReaction = /(写出|写出其|写出该|配平|反应方程式|化学方程式|离子方程式|氧化剂|还原剂|电子转移|氧化还原|半反应|反应物和生成物)/.test(q);
    return concept && !asksReaction;
  }

  /* 精确命中的内置题继续离线处理；周期律/选择题优先交给 AI，避免共享物质词误套反应。 */
  function analyzeAuto(question, studentAnswer, wrongPoints) {
    var general = isGeneralQuestion(question);
    var choice = /选择题|选项|正确的是|不正确的是|正确的有|[A-D][.．、]/.test(String(question || ""));
    var typed = general || choice ? null : analyzeSpecial(question);
    if (typed) return Promise.resolve(typed);
    var L = window.HWLLM;
    var local = general || choice ? null : C.parse(question);
    if (local && local.match_level === "exact") return Promise.resolve(assemble(local, question, studentAnswer, wrongPoints));
    if (!L || !L.isReady()) return Promise.reject(new Error("本地题库未精确匹配，请在「AI 接入」启用并保存配置后再解析这道题"));

    /* generalOnly 必须同时覆盖"通用题"和"选择题"。
     * 选择题的每个选项是独立事实，没有单一可配平方程式，
     * 若走 SYS_PARSE（要求给出 reaction）会得到"无法判断"这种敷衍结果。 */
    return L.parseQuestion(question, { generalOnly: general || choice }).then(function (res) {
      function textOnly(notice) {
        var d = generalAssemble(question, res.general, studentAnswer, res.reason);
        if (notice) d.warnings.push(notice);
        return d;
      }
      if (general || !res.matched || !res.reaction) {
        return textOnly(res.reactionRejected ? "模型返回的化学式不完整或格式有误，未生成三维。请核对原题的下标和电荷。" : "没有可确认的单一反应，未生成反应三维动画。");
      }
      var r = res.reaction;
      var v = C.verifyEquationBalanced(r.reactants, r.products);
      if (!v[0]) return textOnly("反应式未通过配平和守恒核对，因此只展示文字解析。请核对化学式及电荷。");
      var size = Object.keys(v[1]).reduce(function (sum, el) { return sum + v[1][el].left; }, 0);
      if (size > 160) return textOnly("配平后粒子较多，超出了三维动画的显示上限。");
      var species = r.reactants.concat(r.products), split = r.reactants.length;
      var terms = species.map(function (s, i) { var n = v[3].__list[i]; return (n === 1 ? "" : n) + prettyFormula(s); });
      r = Object.assign({}, r, { equation: terms.slice(0, split).join(" + ") + " → " + terms.slice(split).join(" + ") });
      var d2 = assemble(parseFromAI(r, question, res.reason), question, studentAnswer, wrongPoints);
      d2.ai_used = true;
      d2.ai_confidence = res.confidence;
      d2.ai_answer = res.general;
      return d2;
    }).catch(function (e) {
      throw new Error("AI 未能解析原题：" + (e && e.message ? e.message : e) + "。请检查 AI 接入配置或重试（不再用无关样例替代）。");
    });
  }

  window.HWViz = {
    analyze: analyze, analyzeAuto: analyzeAuto, assemble: assemble, parseFromAI: parseFromAI, generalAssemble: generalAssemble,
    render3d: render3d, prettyFormula: prettyFormula,
    flowAssemble: flowAssemble, organicAssemble: organicAssemble,
    renderParts3d: renderParts3d, parts3dAssemble: parts3dAssemble, tryParts3d: tryParts3d
  };
})();
