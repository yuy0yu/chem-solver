/* core.js —— 理化题目可视化智能体·化学专用核心逻辑（零依赖、可离线）
 * 模块：化学式解析(支持括号) / 分数零空间配平 / 氧化还原验真 / 反应库 / 学情诊断 / 四维推题
 */
(function () {
  "use strict";

  // ---------------- 通用工具 ----------------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  /* 安全地把对象序列化进 <script>/srcdoc：
   *  1) 转义 < > & U+2028 U+2029 —— 否则题目里一个 </script> 就能提前闭合标签，
   *     后面的 JSON 会被当成正文脚本，二维页直接白屏（实测可复现）。
   *  2) 返回的是纯 ASCII，注入时一律用 split/join，绝不能用 String.replace 传字符串 ——
   *     replace 的替换串里 $& / $' / $` / $$ 有特殊含义，题目里出现 $& 会把 payload 换坏。 */
  function safeJson(v) {
    var s;
    try { s = JSON.stringify(v == null ? null : v); } catch (e) { return "null"; }
    if (typeof s !== "string") return "null";
    return s.replace(/[<>&]/g, function (c) {
      return c === "<" ? "\\u003c" : (c === ">" ? "\\u003e" : "\\u0026");
    }).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }
  function num(v, d) { v = parseFloat(v); return isFinite(v) ? v : d; }
  function round(v, n) { var p = Math.pow(10, n == null ? 4 : n); return Math.round(v * p) / p; }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }
  function lcm(a, b) { return Math.abs(a * b) / gcd(a, b); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ---------------- 精确有理数 ----------------
  function F(n, d) {
    if (d === undefined) d = 1;
    if (d === 0) return [0, 1];
    if (d < 0) { n = -n; d = -d; }
    var g = gcd(n, d) || 1;
    return [n / g, d / g];
  }
  function Fadd(a, b) { return F(a[0] * b[1] + b[0] * a[1], a[1] * b[1]); }
  function Fsub(a, b) { return F(a[0] * b[1] - b[0] * a[1], a[1] * b[1]); }
  function Fmul(a, b) { return F(a[0] * b[0], a[1] * b[1]); }
  function Fdiv(a, b) { return F(a[0] * b[1], a[1] * b[0]); }
  function Fzero(a) { return a[0] === 0; }
  function Fint(n) { return [n, 1]; }
  function rref(mat) {
    var m = mat.length, n = m ? mat[0].length : 0;
    var a = mat.map(function (row) { return row.slice(); }), pivots = [], r = 0;
    for (var c = 0; c < n && r < m; c++) {
      var p = r;
      while (p < m && Fzero(a[p][c])) p++;
      if (p === m) continue;
      var tmp = a[r]; a[r] = a[p]; a[p] = tmp;
      var pv = a[r][c];
      for (var k = 0; k < n; k++) a[r][k] = Fdiv(a[r][k], pv);
      for (var i = 0; i < m; i++) {
        if (i === r) continue;
        var f = a[i][c]; if (Fzero(f)) continue;
        for (var j = 0; j < n; j++) a[i][j] = Fsub(a[i][j], Fmul(f, a[r][j]));
      }
      pivots.push(c); r++;
    }
    return { mat: a, pivots: pivots };
  }
  function nullspace(A) {
    if (!A.length) return [];
    var rr = rref(A), mat = rr.mat, pivots = rr.pivots;
    var n = mat[0].length, free = [];
    for (var c = 0; c < n; c++) if (pivots.indexOf(c) < 0) free.push(c);
    return free.map(function (fc) {
      var vec = []; for (var i = 0; i < n; i++) vec.push(Fint(0));
      vec[fc] = Fint(1);
      pivots.forEach(function (pc, ri) { vec[pc] = F(-mat[ri][fc][0], mat[ri][fc][1]); });
      return vec;
    });
  }

  // ---------------- 化学式解析（支持括号，如 Cu(NO3)2） ----------------
  function chargeFromToken(tok) {
    tok = (tok || "").trim();
    var m = /^(\d*)([+-])$/.exec(tok);
    if (!m) return 0;
    var v = m[1] ? parseInt(m[1], 10) : 1;
    return m[2] === "+" ? v : -v;
  }
  function splitFormulaCharge(term) {
    var s = (term || "").trim();
    if (s.indexOf("^") >= 0) {
      var p = s.split("^");
      return [p.slice(0, -1).join("^").trim(), chargeFromToken(p[p.length - 1])];
    }
    var m = /(\d*)([+-])$/.exec(s);
    if (!m) return [s, 0];
    var digits = m[1], sgn = m[2] === "+" ? 1 : -1, digitStart = m.index;
    if (digits.length >= 2) return [s.slice(0, digitStart) + digits.slice(0, -1), sgn * parseInt(digits[digits.length - 1], 10)];
    if (digits.length === 1) {
      var body = s.slice(0, digitStart);
      return (body.match(/[A-Z]/g) || []).length > 1
        ? [s.slice(0, digitStart + 1), sgn]   // MnO4-：4 是下标
        : [body, sgn * parseInt(digits, 10)]; // Fe3+：3 是电荷
    }
    return [s.slice(0, digitStart), sgn];
  }
  /* 单段化学式（不含结晶水点号）的递归下降解析：元素、数字、括号组。
   * 返回 {元素: 原子数}。
   *
   * 三条早先静默出错的路径，现在一律抛错，交给上层转成"无法解析"的校验项：
   *   1) 多余的 ")"：旧代码 `stack.pop()` 后取 `stack[stack.length-1]` 是 undefined，
   *      再写 `top[k]` 直接抛 TypeError，整条 analyze 链路塌掉（H2O) 就能触发）。
   *   2) 未闭合的 "("：旧代码把残留在栈里的子对象直接丢弃，Ca(OH 静默变成 {Ca:1}，
   *      于是 Ca(OH + HCl 这类笔误被当成"配平通过"。
   *   3) 非法字符：旧代码 `else i++` 静默跳过，CuSO4·5H2O 里的 · 和 5 被吃掉，
   *      算出 {Cu:1,S:1,O:5,H:2}（正确是 O9H10），最坏情况给出化学上错误的假阳性。
   *      点号已在 parseFormula 入口按结晶水拆开，这里剩下的任何非字母数字括号都是笔误。 */
  function parseFormulaSegment(body) {
    var stack = [{}], i = 0, n = body.length;
    function top() { return stack[stack.length - 1]; }
    function readNum() {
      var st = i;
      while (i < n && body[i] >= "0" && body[i] <= "9") i++;
      return i > st ? parseInt(body.slice(st, i), 10) : 1;
    }
    while (i < n) {
      var c = body[i];
      if (c === "(" || c === "[") { stack.push({}); i++; }
      else if (c === ")" || c === "]") {
        i++;
        if (stack.length < 2) throw new Error("化学式括号不匹配：" + body);
        var mult = readNum(), sub = stack.pop(), t = top();
        Object.keys(sub).forEach(function (k) { t[k] = (t[k] || 0) + sub[k] * mult; });
      } else if (c >= "A" && c <= "Z") {
        var el = c; i++;
        if (i < n && body[i] >= "a" && body[i] <= "z") { el += body[i]; i++; }
        var cnt = readNum(), tt = top();
        tt[el] = (tt[el] || 0) + cnt;
      } else if (c === "·" || c === "•" || c === "*" || c === ".") {
        // 到这一步说明点号已被 parseFormula 外层处理过，属于不该出现的位置
        throw new Error("化学式中出现无法理解的点号：" + body);
      } else {
        throw new Error("化学式含非法字符「" + c + "」：" + body);
      }
    }
    if (stack.length !== 1) throw new Error("化学式括号未闭合：" + body);
    return stack[0];
  }
  // 支持结晶水（CuSO4·5H2O）：按点号拆段，各段独立解析后求和
  function parseFormula(formula) {
    var body = splitFormulaCharge(formula)[0];
    if (!body) throw new Error("空化学式");
    var parts = body.split(/[·•*]/), total = {};
    parts.forEach(function (raw) {
      var seg = raw.trim().replace(/^(\d+)/, ""); // 段首系数（5H2O 的 5）
      var mult = raw.trim().match(/^(\d+)/);
      var k = mult ? parseInt(mult[1], 10) : 1;
      if (!seg) return;
      var cnt = parseFormulaSegment(seg);
      Object.keys(cnt).forEach(function (el) { total[el] = (total[el] || 0) + cnt[el] * k; });
    });
    if (!Object.keys(total).length) throw new Error("化学式里没有任何元素：" + formula);
    return total;
  }
  function parseCharge(term) { return splitFormulaCharge(term)[1]; }
  // 解析失败时返回 null（而不是抛错），让 verify 能把"无法解析"当成一条失败的校验项
  function speciesCounts(term) {
    var s = (term || "").trim(), m = /^(\d*)([\s\S]*)$/.exec(s);
    var body = m[2].trim(), c = m[1] ? parseInt(m[1], 10) : 1, out = {};
    try {
      var cnt = parseFormula(body);
      Object.keys(cnt).forEach(function (k) { out[k] = cnt[k] * c; });
      return [body, out];
    } catch (e) {
      return [body, null, e.message];
    }
  }

  // ---------------- 配平 + 验真 ----------------
  /* 返回 [balanced, atomCounts, checks, speciesCoeff]
   *
   * 两个早先的坑：
   *   1) speciesCounts 解析失败返回的 counts 是 null，旧代码直接 Object.keys(null) 抛错；
   *      现在先把所有物种解析一遍，任何一个失败就整体判 false 并给出"无法解析"校验项。
   *   2) speciesCoeff 以物种名为 key、用 indexOf(s) 判断左右 —— 同一物种在方程式两边
   *      同时出现时（如自身歧化的写法）会互相覆盖、且 indexOf 拿到的是第一次出现的位置，
   *      左右归属会错。现在改成按下标记录。 */
  function verifyEquationBalanced(reactants, products) {
    var species = reactants.concat(products), nR = reactants.length;
    var parsed = species.map(function (s) { return speciesCounts(s); });
    var bad = [];
    parsed.forEach(function (p, i) {
      if (!p[1]) bad.push({ name: "化学式解析", engine: "-", scene: "-", passed: false,
                            detail: "「" + species[i] + "」无法解析：" + (p[2] || "格式不合法") });
    });
    if (bad.length) return [false, {}, bad, {}];

    var elements = [];
    parsed.forEach(function (p) {
      Object.keys(p[1]).forEach(function (el) { if (elements.indexOf(el) < 0) elements.push(el); });
    });
    var mat = elements.map(function (el) {
      return parsed.map(function (p, i) {
        return Fint(i < nR ? (p[1][el] || 0) : -(p[1][el] || 0));
      });
    });
    var chargeRow = species.map(function (s, i) {
      var q = parseCharge(s);
      return Fint(i < nR ? q : -q);
    });
    if (chargeRow.some(function (v) { return v[0] !== 0; })) mat.push(chargeRow);

    var ns = nullspace(mat), coeffs, balanced;
    if (ns.length === 1) {
      var l = 1;
      ns[0].forEach(function (f) { l = lcm(l, f[1]); });
      coeffs = ns[0].map(function (f) { return Math.round(f[0] * (l / f[1])); });
      var g = 0; coeffs.forEach(function (c) { g = gcd(g, c); });
      coeffs = coeffs.map(function (c) { return g ? c / g : c; });
      balanced = coeffs.every(function (c) { return c > 0; }) || coeffs.every(function (c) { return c < 0; });
      coeffs = coeffs.map(function (c) { return Math.abs(c); });
    } else { coeffs = species.map(function () { return 1; }); balanced = false; }

    var left = {}, right = {}, checks = [], atomCounts = {};
    parsed.forEach(function (p, idx) {
      var target = idx < nR ? left : right;
      Object.keys(p[1]).forEach(function (el) { target[el] = (target[el] || 0) + p[1][el] * coeffs[idx]; });
    });
    var els = {};
    Object.keys(left).concat(Object.keys(right)).forEach(function (e) { els[e] = 1; });
    Object.keys(els).forEach(function (el) {
      var lv = left[el] || 0, rv = right[el] || 0;
      atomCounts[el] = { left: lv, right: rv };
      checks.push({ name: el + " 原子守恒", left: lv, right: rv, engine: lv, scene: rv, passed: lv === rv, detail: "" });
      if (lv !== rv) balanced = false;
    });
    // 按下标存系数，配合下面 verifyRedox 按下标取，杜绝同名物种互相覆盖
    var speciesCoeff = {};
    species.forEach(function (s, i) { speciesCoeff[s] = coeffs[i]; });
    speciesCoeff.__list = coeffs.slice();
    return [!!(balanced && checks.length), atomCounts, checks, speciesCoeff];
  }
  function verifyRedox(reactants, products, oxidationStates, declaredElectrons) {
    var vr = verifyEquationBalanced(reactants, products);
    var balanced = vr[0], checks = vr[2].slice(), speciesCoeff = vr[3];
    oxidationStates = oxidationStates || [];
    var elementAtoms = {};
    reactants.forEach(function (s) {
      var cnt = speciesCounts(s)[1];
      if (!cnt) return; // 解析失败已在 checks 里报过
      var c = speciesCoeff[s] || 1;
      Object.keys(cnt).forEach(function (el) { elementAtoms[el] = (elementAtoms[el] || 0) + cnt[el] * c; });
    });
    var rise = 0, fall = 0, missingAtoms = [];
    oxidationStates.forEach(function (st) {
      var delta = Math.abs((parseInt(st.after, 10) || 0) - (parseInt(st.before, 10) || 0));
      // atoms 缺失时不再拿"反应物侧该元素总原子数"顶替 —— 那是另一回事：
      // 比如 N 在 Cu(NO3)2 里既有变价的也有不变价的，用总数会把电子数算大 4 倍。
      // 现在要求显式给出 atoms；缺了就记一条失败项，让人去补数据而不是猜。
      if (st.atoms == null) { missingAtoms.push(st.element); return; }
      var electrons = delta * (parseInt(st.atoms, 10) || 0);
      if (st.changed === "升高") rise += electrons;
      else if (st.changed === "降低") fall += electrons;
    });
    if (missingAtoms.length) {
      checks.push({
        name: "电子转移数（缺 atoms）", engine: "-", scene: declaredElectrons != null ? declaredElectrons : "-",
        passed: false,
        detail: "变价元素 " + missingAtoms.join("、") + " 没有声明参与变价的原子个数（atoms），无法核算电子转移；请在反应库补上 atoms 字段。"
      });
    }
    var electronOk = true, hasElectronCheck = false;
    if (rise || fall) {
      hasElectronCheck = true;
      electronOk = rise === fall;
      if (declaredElectrons != null) electronOk = electronOk && declaredElectrons === rise;
      checks.push({
        name: "电子转移守恒（失电子=得电子）",
        engine: rise, scene: declaredElectrons != null ? declaredElectrons : fall,
        passed: electronOk,
        detail: "按化学计量：升价失电子 " + rise + "，降价得电子 " + fall
              + (declaredElectrons != null ? "，页面声明 " + declaredElectrons : "")
      });
    } else if (!oxidationStates.length) {
      // 旧代码这里 electronOk 初始 true 且这个分支不存在，等于"没给氧化态就免检"，
      // NaOH+HCl 这种被声明成 3e⁻ 的反应也能绿勾通过。现在没数据 = 不许声明电子。
      hasElectronCheck = true;
      electronOk = (declaredElectrons == null || declaredElectrons === 0);
      checks.push({
        name: "电子转移（未提供氧化态）", engine: 0, scene: declaredElectrons != null ? declaredElectrons : 0,
        passed: electronOk,
        detail: electronOk
          ? "未声明氧化态，按非氧化还原处理，未声明电子转移。"
          : "未声明任何氧化态，却声明了 " + declaredElectrons + " 个电子转移，自相矛盾。"
      });
    }
    var passed = balanced && electronOk && checks.every(function (c) { return c.passed; });
    return { passed: passed, checks: checks, message: passed ? "验真通过：配平/原子守恒/电子转移一致" : "验真未通过：配平或守恒关系不成立" };
  }

  // ---------------- 化学反应库 ----------------
  // 每个反应：关键词、方程式、化合价、半反应、电子数、实验现象、实际应用、氧化剂/还原剂、易错点、分步讲解
  var REACTIONS = [
    {
      id: "zn_h", name: "锌与酸置换氢气", category: "置换反应 · 氧化还原",
      keywords: ["Zn", "锌", "稀硫酸", "H+", "H2", "置换"],
      reactants: ["Zn", "H+"], products: ["Zn2+", "H2"],
      equation: "Zn + 2H⁺ → Zn²⁺ + H₂↑",
      oxidationStates: [{ element: "Zn", before: 0, after: 2, changed: "升高", atoms: 1 }, { element: "H", before: 1, after: 0, changed: "降低", atoms: 2 }],
      half: { oxidation: "Zn − 2e⁻ → Zn²⁺（氧化，失电子）", reduction: "2H⁺ + 2e⁻ → H₂（还原，得电子）" },
      electrons: 2, oxidant: "H⁺（酸中的氢离子）", reductant: "Zn（锌）",
      phenomenon: "锌粒表面产生大量无色气泡，锌逐渐溶解；点燃气体有轻微爆鸣声（氢气）。",
      application: "实验室制取氢气；锌锰干电池负极反应；金属活动性顺序的验证。",
      mistakes: ["把离子电荷 2+ 当作原子个数", "电子转移数漏乘化学计量：2 个 H 各得 1e⁻，共 2e⁻", "氧化剂/还原剂判断颠倒"],
      knowledge: ["氧化还原反应", "金属活动性", "离子方程式", "化合价"],
      predict: { question: "该反应中，Zn 作氧化剂还是还原剂？", options: ["A. 氧化剂", "B. 还原剂", "C. 既是氧化剂又是还原剂", "D. 都不是"], answer: "B", explain: "Zn 由 0 升到 +2，失电子被氧化，是还原剂；H⁺ 得电子被还原，是氧化剂。" },
      steps: ["标化合价：Zn 0→+2（升 2），H +1→0（降 1）。", "电子守恒：1×2(Zn)=2×1(H)=2 个电子，故 Zn 系数 1、H⁺ 系数 2。", "写离子方程式：Zn + 2H⁺ → Zn²⁺ + H₂↑。", "验真：校验配平、原子守恒、电荷守恒与电子转移。"]
    },
    {
      id: "mno4_fe", name: "高锰酸根氧化亚铁离子", category: "滴定反应 · 氧化还原",
      keywords: ["MnO4", "高锰酸", "MnO₄", "Fe2", "Fe²", "高锰酸钾", "滴定"],
      reactants: ["MnO4-", "Fe2+", "H+"], products: ["Mn2+", "Fe3+", "H2O"],
      equation: "MnO₄⁻ + 5Fe²⁺ + 8H⁺ → Mn²⁺ + 5Fe³⁺ + 4H₂O",
      oxidationStates: [{ element: "Mn", before: 7, after: 2, changed: "降低", atoms: 1 }, { element: "Fe", before: 2, after: 3, changed: "升高", atoms: 5 }],
      half: { oxidation: "Fe²⁺ − e⁻ → Fe³⁺（氧化，失电子）", reduction: "MnO₄⁻ + 8H⁺ + 5e⁻ → Mn²⁺ + 4H₂O（还原，得电子）" },
      electrons: 5, oxidant: "MnO₄⁻（高锰酸根）", reductant: "Fe²⁺（亚铁离子）",
      phenomenon: "紫红色的高锰酸钾溶液滴入浅绿色亚铁盐溶液后褪色，终点时呈稳定浅粉红色。",
      application: "高锰酸钾滴定法测定铁含量；水质检测中被还原性物质消耗量（COD）测定。",
      mistakes: ["MnO₄⁻ 中 4 是下标、电荷是 −1，混淆后配平全错", "电子数漏乘系数：5 个 Fe 各失 1e⁻，共 5e⁻", "酸性介质忘记补 H⁺ 和 H₂O"],
      knowledge: ["氧化还原滴定", "化合价升降", "半反应配平", "电子转移守恒"],
      predict: { question: "该反应中，MnO₄⁻ 作氧化剂还是还原剂？", options: ["A. 氧化剂", "B. 还原剂", "C. 既是氧化剂又是还原剂", "D. 都不是"], answer: "A", explain: "Mn 由 +7 降到 +2，得电子被还原，故 MnO₄⁻ 是氧化剂；Fe²⁺ 失电子被氧化，是还原剂。" },
      steps: ["标化合价：Mn +7→+2（降 5），Fe +2→+3（升 1）。", "电子守恒：5×1(Fe)=1×5(Mn)=5 个电子，故 Fe 系数 5、Mn 系数 1。", "配电荷与原子：酸性介质补 H⁺ 和 H₂O，得 MnO₄⁻+5Fe²⁺+8H⁺→Mn²⁺+5Fe³⁺+4H₂O。", "验真：校验配平、原子守恒、电荷守恒与电子转移。"]
    },
    {
      id: "fe_cu", name: "铁置换铜离子", category: "置换反应 · 氧化还原",
      keywords: ["Fe", "铁", "Cu", "铜", "置换", "硫酸铜"],
      reactants: ["Fe", "Cu2+"], products: ["Fe2+", "Cu"],
      equation: "Fe + Cu²⁺ → Fe²⁺ + Cu",
      oxidationStates: [{ element: "Fe", before: 0, after: 2, changed: "升高", atoms: 1 }, { element: "Cu", before: 2, after: 0, changed: "降低", atoms: 1 }],
      half: { oxidation: "Fe − 2e⁻ → Fe²⁺（氧化，失电子）", reduction: "Cu²⁺ + 2e⁻ → Cu（还原，得电子）" },
      electrons: 2, oxidant: "Cu²⁺（铜离子）", reductant: "Fe（铁）",
      phenomenon: "铁钉表面析出红色固体铜，蓝色硫酸铜溶液逐渐变浅（生成浅绿色 Fe²⁺）。",
      application: "湿法炼铜；金属活动性顺序验证；原电池原理（铁铜电池）。",
      mistakes: ["认为铁置换生成 Fe³⁺（实际生成 Fe²⁺）", "电子转移数未与系数对应", "把溶液蓝色变浅误认为 Cu²⁺ 消失"],
      knowledge: ["金属活动性", "氧化还原反应", "离子方程式", "原电池"],
      predict: { question: "该反应中，Fe 作氧化剂还是还原剂？", options: ["A. 氧化剂", "B. 还原剂", "C. 既是氧化剂又是还原剂", "D. 都不是"], answer: "B", explain: "Fe 失电子变成 Fe²⁺，被氧化，是还原剂；Cu²⁺ 得电子被还原，是氧化剂。" },
      steps: ["标化合价：Fe 0→+2（升 2），Cu +2→0（降 2）。", "电子守恒：1×2=1×2，系数均为 1。", "写离子方程式：Fe + Cu²⁺ → Fe²⁺ + Cu。", "验真：原子守恒、电荷守恒（两侧均 +2）、电子转移一致。"]
    },
    {
      id: "cr2o7_fe", name: "重铬酸钾氧化亚铁离子", category: "滴定反应 · 氧化还原",
      keywords: ["Cr2O7", "重铬酸", "Cr₂O₇", "Fe2", "亚铁"],
      reactants: ["Cr2O7^2-", "Fe2+", "H+"], products: ["Cr3+", "Fe3+", "H2O"],
      equation: "Cr₂O₇²⁻ + 6Fe²⁺ + 14H⁺ → 2Cr³⁺ + 6Fe³⁺ + 7H₂O",
      oxidationStates: [{ element: "Cr", before: 6, after: 3, changed: "降低", atoms: 2 }, { element: "Fe", before: 2, after: 3, changed: "升高", atoms: 6 }],
      half: { oxidation: "Fe²⁺ − e⁻ → Fe³⁺（氧化，失电子）", reduction: "Cr₂O₇²⁻ + 14H⁺ + 6e⁻ → 2Cr³⁺ + 7H₂O（还原，得电子）" },
      electrons: 6, oxidant: "Cr₂O₇²⁻（重铬酸根）", reductant: "Fe²⁺（亚铁离子）",
      phenomenon: "橙红色的重铬酸根溶液被还原为绿色的 Cr³⁺，指示剂二苯胺磺酸钠终点显紫色。",
      application: "重铬酸钾滴定法测铁；土壤有机质测定；酒驾检测（呼气中乙醇被重铬酸根氧化）。",
      mistakes: ["Cr 有 2 个原子，降价电子要乘 2：2×3=6", "H⁺ 系数 14 配平易错", "把 Cr₂O₇²⁻ 的电荷当作 −7"],
      knowledge: ["氧化还原滴定", "多原子价态变化", "半反应配平", "电子转移守恒"],
      predict: { question: "1 mol Cr₂O₇²⁻ 完全反应转移多少电子？", options: ["A. 3 mol", "B. 6 mol", "C. 7 mol", "D. 14 mol"], answer: "B", explain: "每个 Cr 由 +6 降到 +3 得 3e⁻，一个 Cr₂O₇²⁻ 含 2 个 Cr，共得 6e⁻。" },
      steps: ["标化合价：Cr +6→+3（每个降 3，2 个共降 6），Fe +2→+3（升 1）。", "电子守恒：6×1(Fe)=1×6(Cr₂O₇²⁻)，故 Fe²⁺ 系数 6。", "配电荷与原子：酸性介质补 14H⁺ 和 7H₂O。", "验真：原子、电荷、电子转移三重守恒。"]
    },
    {
      id: "cl2_disprop", name: "氯气在碱液中歧化", category: "歧化反应 · 氧化还原",
      keywords: ["Cl2", "氯气", "Cl₂", "OH-", "氢氧化钠", "歧化"],
      reactants: ["Cl2", "OH-"], products: ["Cl-", "ClO-", "H2O"],
      equation: "Cl₂ + 2OH⁻ → Cl⁻ + ClO⁻ + H₂O",
      oxidationStates: [{ element: "Cl", before: 0, after: -1, changed: "降低", atoms: 1 }, { element: "Cl", before: 0, after: 1, changed: "升高", atoms: 1 }],
      half: { oxidation: "Cl₂ + 2OH⁻ − 2e⁻ → 2ClO⁻ + H₂O（部分 Cl 升价）", reduction: "Cl₂ + 2e⁻ → 2Cl⁻（部分 Cl 降价）" },
      electrons: 1, oxidant: "Cl₂（部分氯原子）", reductant: "Cl₂（部分氯原子）",
      phenomenon: "黄绿色氯气通入无色氢氧化钠溶液后颜色褪去，生成次氯酸盐（漂白液有效成分）。",
      application: "实验室尾气吸收；工业制取漂白液（84 消毒液原理）。",
      mistakes: ["歧化反应中同一物质既是氧化剂又是还原剂", "ClO⁻ 中 Cl 为 +1 价，不是 −1", "忽略 Cl₂ 双原子分子，系数算成一半"],
      knowledge: ["歧化反应", "化合价", "离子方程式", "氯气性质"],
      predict: { question: "该反应中 Cl₂ 的作用是？", options: ["A. 只作氧化剂", "B. 只作还原剂", "C. 既作氧化剂又作还原剂", "D. 都不作"], answer: "C", explain: "Cl 由 0 分别变为 −1（得电子）和 +1（失电子），同一物质中同一元素既被氧化又被还原，是歧化反应。" },
      steps: ["标化合价：Cl₂ 中 Cl 为 0；产物 Cl⁻ 为 −1、ClO⁻ 中 Cl 为 +1。", "歧化分析：1 个 Cl 得 1e⁻、1 个 Cl 失 1e⁻，电子守恒。", "配平离子方程式：Cl₂ + 2OH⁻ → Cl⁻ + ClO⁻ + H₂O。", "验真：原子守恒、电荷守恒（两侧均 −2）、电子转移一致。"]
    },
    {
      id: "cu_hno3", name: "铜与浓硝酸反应", category: "氧化还原 · 酸的通性例外",
      keywords: ["Cu", "铜", "HNO3", "硝酸", "NO2", "浓硝酸"],
      reactants: ["Cu", "HNO3"], products: ["Cu(NO3)2", "NO2", "H2O"],
      equation: "Cu + 4HNO₃(浓) → Cu(NO₃)₂ + 2NO₂↑ + 2H₂O",
      oxidationStates: [{ element: "Cu", before: 0, after: 2, changed: "升高", atoms: 1 }, { element: "N", before: 5, after: 4, changed: "降低", atoms: 2 }],
      half: { oxidation: "Cu − 2e⁻ → Cu²⁺（氧化，失电子）", reduction: "2NO₃⁻ + 4H⁺ + 2e⁻ → 2NO₂ + 2H₂O（还原，得电子）" },
      electrons: 2, oxidant: "HNO₃ 中的 N(+5)", reductant: "Cu（铜）",
      phenomenon: "铜片逐渐溶解，产生红棕色刺激性气体 NO₂，溶液变为蓝色（Cu²⁺）。",
      application: "硝酸的强氧化性演示；氮氧化物尾气处理；金属蚀刻工艺。",
      mistakes: ["认为金属与酸一定放出 H₂（硝酸是氧化性酸，不放 H₂）", "Cu(NO₃)₂ 中有 2 个 NO₃⁻，配平时的括号要展开", "NO₂ 中 N 是 +4 价，不是 +5"],
      knowledge: ["硝酸的强氧化性", "氧化还原反应", "化合价", "配平（含括号化学式）"],
      predict: { question: "铜与浓硝酸反应放出的气体是？", options: ["A. H₂", "B. NO", "C. NO₂", "D. O₂"], answer: "C", explain: "浓硝酸是强氧化性酸，还原产物为红棕色的 NO₂（N 由 +5 降到 +4），不放出氢气。" },
      steps: ["标化合价：Cu 0→+2（升 2），N +5→+4（降 1）。", "电子守恒：1×2(Cu)=2×1(N)，故 NO₂ 系数 2。", "配电荷与原子：展开 Cu(NO₃)₂ 括号，补 HNO₃ 系数 4、H₂O 系数 2。", "验真：Cu/N/H/O 原子守恒、电子转移一致。"]
    },
    {
      id: "h2o2_decomp", name: "过氧化氢分解", category: "分解反应 · 歧化",
      keywords: ["H2O2", "双氧水", "过氧化氢", "H₂O₂", "分解"],
      reactants: ["H2O2"], products: ["H2O", "O2"],
      equation: "2H₂O₂ → 2H₂O + O₂↑",
      oxidationStates: [{ element: "O", before: -1, after: -2, changed: "降低", atoms: 2 }, { element: "O", before: -1, after: 0, changed: "升高", atoms: 2 }],
      half: { oxidation: "H₂O₂ − 2e⁻ → O₂ + 2H⁺（部分 O 升价）", reduction: "H₂O₂ + 2H⁺ + 2e⁻ → 2H₂O（部分 O 降价）" },
      electrons: 2, oxidant: "H₂O₂（部分氧原子）", reductant: "H₂O₂（部分氧原子）",
      phenomenon: "无色双氧水中加入 MnO₂ 后迅速产生大量气泡（氧气），带火星木条复燃。",
      application: "实验室制取氧气；伤口消毒（分解放氧）；漂白与环保处理。",
      mistakes: ["H₂O₂ 中 O 是 −1 价（过氧键），不是 −2", "分解反应中 H₂O₂ 既是氧化剂又是还原剂", "配平时漏写系数 2"],
      knowledge: ["过氧化物", "歧化反应", "催化剂", "分解反应"],
      predict: { question: "H₂O₂ 中氧元素的化合价是？", options: ["A. −2", "B. −1", "C. 0", "D. +1"], answer: "B", explain: "H 为 +1，设 O 为 x，则 2(+1)+2x=0，x=−1。过氧化物中氧为 −1 价，介于 0 与 −2 之间，故可歧化。" },
      steps: ["标化合价：H₂O₂ 中 O 为 −1；H₂O 中 O 为 −2、O₂ 中 O 为 0。", "歧化分析：2 个 O 中，1 个降 1、1 个升 1，电子守恒。", "配平：2H₂O₂ → 2H₂O + O₂↑。", "验真：H/O 原子守恒、电子转移一致。"]
    },
    {
      id: "caco3_hcl", name: "碳酸钙与盐酸反应", category: "复分解反应 · 非氧化还原",
      keywords: ["CaCO3", "碳酸钙", "大理石", "石灰石", "HCl", "盐酸", "CO2"],
      reactants: ["CaCO3", "HCl"], products: ["CaCl2", "H2O", "CO2"],
      equation: "CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑",
      oxidationStates: [],
      half: { oxidation: "无化合价变化（非氧化还原反应）", reduction: "—" },
      electrons: 0, oxidant: "无（非氧化还原反应）", reductant: "无（非氧化还原反应）",
      phenomenon: "大理石表面产生大量气泡，固体逐渐溶解，生成的气体使澄清石灰水变浑浊。",
      application: "实验室制取二氧化碳；建筑石材酸蚀；补钙剂与胃酸反应原理。",
      mistakes: ["误认为有化合价变化（此反应各元素价态不变）", "CaCO₃ 写成离子形式（难溶物不拆）", "忘记给 HCl 配系数 2"],
      knowledge: ["复分解反应", "离子方程式", "非氧化还原反应", "气体制备"],
      predict: { question: "该反应属于哪类反应？", options: ["A. 氧化还原反应", "B. 复分解反应", "C. 化合反应", "D. 分解反应"], answer: "B", explain: "各元素化合价均未改变，本质是 CaCO₃ 与 HCl 交换成分生成 CaCl₂ 和 H₂CO₃（分解为 H₂O 和 CO₂），属于复分解反应。" },
      steps: ["检查化合价：Ca +2、C +4、O −2、H +1、Cl −1，反应前后均不变。", "判断类型：非氧化还原反应，按复分解规律配平。", "写方程式：CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑。", "验真：原子守恒即可（无电子转移）。"]
    },
    {
      id: "mno4_oxalate", name: "酸性高锰酸钾氧化草酸", category: "滴定反应 · 氧化还原",
      keywords: ["草酸", "H₂C₂O₄", "高锰酸钾", "MnO4", "草酸根"],
      reactants: ["MnO4-", "H2C2O4", "H+"], products: ["Mn2+", "CO2", "H2O"],
      equation: "2MnO₄⁻ + 5H₂C₂O₄ + 6H⁺ → 2Mn²⁺ + 10CO₂↑ + 8H₂O",
      oxidationStates: [{ element: "Mn", before: 7, after: 2, changed: "降低", atoms: 2 }, { element: "C", before: 3, after: 4, changed: "升高", atoms: 10 }],
      half: { oxidation: "H₂C₂O₄ − 2e⁻ → 2CO₂ + 2H⁺（氧化，失电子）", reduction: "MnO₄⁻ + 8H⁺ + 5e⁻ → Mn²⁺ + 4H₂O（还原，得电子）" },
      electrons: 10, oxidant: "MnO₄⁻（高锰酸根）", reductant: "H₂C₂O₄（草酸）",
      phenomenon: "紫红色的高锰酸钾溶液滴入无色草酸溶液后红色迅速褪去，同时有无色气体（CO₂）放出；反应放热使溶液温度升高，褪色先慢后快（生成的 Mn²⁺ 有自催化作用）。",
      application: "高锰酸钾滴定法标定草酸（草酸是常用基准物质）；测定果蔬与废水中草酸等还原性物质的含量。",
      mistakes: ["草酸中 C 为 +3 却按 +2 计算，导致电子数出错", "电子数漏乘系数：5 个 H₂C₂O₄ 各失 2e⁻，共 10e⁻", "酸性介质漏配 6H⁺ 与 8H₂O，H、O 不守恒", "把 MnO₄⁻ 的电荷写成 −7（应为 −1）"],
      knowledge: ["氧化还原滴定", "化合价升降", "半反应配平", "电子转移守恒", "基准物质"],
      predict: { question: "1 mol MnO₄⁻ 完全被还原为 Mn²⁺，转移的电子数是多少？", options: ["A. 2 mol", "B. 5 mol", "C. 7 mol", "D. 10 mol"], answer: "B", explain: "Mn 由 +7 降到 +2，每个 Mn 得 5e⁻，故 1 mol MnO₄⁻ 得 5 mol 电子；5 mol 草酸共失 10 mol 电子，正好对应 2 mol MnO₄⁻。" },
      steps: ["标化合价：MnO₄⁻ 中 Mn 为 +7（O 为 −2），H₂C₂O₄ 中 C 为 +3（由 H +1、O −2 反推）。", "算升降：Mn +7→+2 降 5；C +3→+4 升 1，每个草酸含 2 个 C，共升 2。", "电子守恒：2×5 = 5×2 = 10e⁻，故 MnO₄⁻ 系数 2、H₂C₂O₄ 系数 5。", "配原子与电荷：生成 10CO₂，酸性介质补 6H⁺，H、O 差额由 8H₂O 补齐（左右电荷均 +4）。", "验真：Mn/C/H/O 原子守恒、电荷守恒与电子转移一致。"]
    },
    {
      id: "cr2o7_oxalate", name: "酸性重铬酸钾氧化草酸", category: "滴定反应 · 氧化还原",
      keywords: ["草酸", "Cr2O7", "重铬酸", "H2C2O4", "Cr₂O₇²⁻"],
      reactants: ["Cr2O7^2-", "H2C2O4", "H+"], products: ["Cr3+", "CO2", "H2O"],
      equation: "Cr₂O₇²⁻ + 3H₂C₂O₄ + 8H⁺ → 2Cr³⁺ + 6CO₂↑ + 7H₂O",
      oxidationStates: [{ element: "Cr", before: 6, after: 3, changed: "降低", atoms: 2 }, { element: "C", before: 3, after: 4, changed: "升高", atoms: 6 }],
      half: { oxidation: "H₂C₂O₄ − 2e⁻ → 2CO₂ + 2H⁺（氧化，失电子）", reduction: "Cr₂O₇²⁻ + 14H⁺ + 6e⁻ → 2Cr³⁺ + 7H₂O（还原，得电子）" },
      electrons: 6, oxidant: "Cr₂O₇²⁻（重铬酸根）", reductant: "H₂C₂O₄（草酸）",
      phenomenon: "橙红色的重铬酸钾溶液与草酸混合后颜色逐渐变为绿色（Cr³⁺），并有无色气体（CO₂）逸出；常温下反应较慢，加热或加入少量 Mn²⁺ 后明显加快。",
      application: "重铬酸钾滴定法测铁（用草酸或草酸钠作基准物质标定）；土壤有机质与废水 COD 的氧化处理；皮革鞣制。",
      mistakes: ["Cr₂O₇²⁻ 含 2 个 Cr，降价电子漏乘 2（应为 2×3=6）", "把 Cr₂O₇²⁻ 的电荷写成 −7 而不是 −2", "酸性条件下漏配 8H⁺，H、O 不守恒", "还原产物误写成 Cr²⁺（应为 Cr³⁺）"],
      knowledge: ["氧化还原滴定", "多原子价态变化", "半反应配平", "基准物质", "电子转移守恒"],
      predict: { question: "该反应中的氧化剂是？", options: ["A. H₂C₂O₄", "B. Cr₂O₇²⁻", "C. Cr³⁺", "D. H⁺"], answer: "B", explain: "Cr 由 +6 降到 +3，得电子被还原，故 Cr₂O₇²⁻ 是氧化剂；草酸中 C 由 +3 升到 +4 失电子，是还原剂；H⁺ 只参与配平，化合价未变。" },
      steps: ["标化合价：Cr₂O₇²⁻ 中 Cr 为 +6，草酸中 C 为 +3。", "算升降：2 个 Cr 共降 6；每个草酸含 2 个 C，共升 2。", "电子守恒：1×6 = 3×2 = 6e⁻，故 Cr₂O₇²⁻ 系数 1、H₂C₂O₄ 系数 3。", "配原子与电荷：生成 6CO₂，酸性介质补 8H⁺，H、O 差额由 7H₂O 补齐（左右电荷均 +6）。", "验真：Cr/C/H/O 原子守恒、电荷守恒与电子转移一致。"]
    },
    {
      id: "cl2_ki", name: "氯气置换碘化钾中的碘", category: "置换反应 · 氧化还原",
      keywords: ["I₂", "氯气", "碘化钾", "KI", "氯水"],
      reactants: ["Cl2", "KI"], products: ["KCl", "I2"],
      equation: "Cl₂ + 2KI → 2KCl + I₂",
      oxidationStates: [{ element: "Cl", before: 0, after: -1, changed: "降低", atoms: 2 }, { element: "I", before: -1, after: 0, changed: "升高", atoms: 2 }],
      half: { oxidation: "2I⁻ − 2e⁻ → I₂（氧化，失电子）", reduction: "Cl₂ + 2e⁻ → 2Cl⁻（还原，得电子）" },
      electrons: 2, oxidant: "Cl₂（氯气）", reductant: "KI 中的 I⁻（碘离子）",
      phenomenon: "无色的碘化钾溶液通入黄绿色氯气后变成棕黄色（析出的 I₂ 溶于水），继续通入则颜色加深；滴加淀粉溶液立即变深蓝色，用四氯化碳萃取后有机层呈紫红色。",
      application: "从海带、卤水中提取碘；用湿淀粉碘化钾试纸检验氯气；验证卤素单质的活动性顺序 Cl₂ > Br₂ > I₂。",
      mistakes: ["误以为 KI 中碘为 +1 价（K 为 +1，I 为 −1）", "系数写错：应为 2KI → I₂，不能把 KI 系数写成 1", "认为 Cl₂ 是还原剂（Cl₂ 得电子，是氧化剂）", "忽略 Cl₂ 是双原子分子，把转移电子数算成 1"],
      knowledge: ["卤素单质活动性", "置换反应", "化合价", "电子转移守恒"],
      predict: { question: "该反应中的还原剂是？", options: ["A. Cl₂", "B. KI 中的 I⁻", "C. KCl", "D. K⁺"], answer: "B", explain: "I⁻ 由 −1 升到 0，失电子被氧化，是还原剂；Cl₂ 中 Cl 由 0 降到 −1，得电子被还原，是氧化剂。" },
      steps: ["标化合价：Cl₂ 中 Cl 为 0；KI 中 K 为 +1、I 为 −1。", "算升降：每个 Cl 降 1（1 个 Cl₂ 共降 2），每个 I 升 1。", "电子守恒：1 个 Cl₂ 得 2e⁻，需 2 个 I⁻ 各失 1e⁻，故 KI 系数为 2。", "写方程式：Cl₂ + 2KI → 2KCl + I₂，离子方程式为 Cl₂ + 2I⁻ → 2Cl⁻ + I₂。", "验真：K/Cl/I 原子守恒、电荷守恒（左右均 0）与电子转移一致。"]
    },
    {
      id: "fe_cl2", name: "铁在氯气中燃烧", category: "化合反应 · 氧化还原",
      keywords: ["铁", "氯气", "Fe", "Cl2", "FeCl₃"],
      reactants: ["Fe", "Cl2"], products: ["FeCl3"],
      equation: "2Fe + 3Cl₂ → 2FeCl₃（点燃）",
      oxidationStates: [{ element: "Fe", before: 0, after: 3, changed: "升高", atoms: 2 }, { element: "Cl", before: 0, after: -1, changed: "降低", atoms: 6 }],
      half: { oxidation: "Fe − 3e⁻ → Fe³⁺（氧化，失电子）", reduction: "Cl₂ + 2e⁻ → 2Cl⁻（还原，得电子）" },
      electrons: 6, oxidant: "Cl₂（氯气）", reductant: "Fe（铁）",
      phenomenon: "红热的铁丝在黄绿色氯气中剧烈燃烧，集气瓶内充满棕黄色的烟（FeCl₃ 固体小颗粒），瓶壁附着棕黄色固体；加水溶解后得到黄色溶液。",
      application: "工业制备 FeCl₃（净水剂、印刷电路板蚀刻剂）；氯气化学性质的演示实验；说明氯气的氧化性强于盐酸。",
      mistakes: ["认为铁与氯气反应生成 FeCl₂（氯气氧化性强，产物是 FeCl₃）", "把棕黄色的烟说成雾（固体小颗粒才叫烟）", "电子数漏乘系数：2 个 Fe 共失 6e⁻，3 个 Cl₂ 共得 6e⁻", "与铁和盐酸的反应混淆（盐酸只能把铁氧化到 +2）"],
      knowledge: ["氯气的强氧化性", "铁的多价态", "化合反应", "电子转移守恒"],
      predict: { question: "铁在氯气中燃烧，产物中铁元素的化合价是？", options: ["A. 0", "B. +2", "C. +3", "D. +2 与 +3 各占一半"], answer: "C", explain: "氯气是强氧化剂，能直接把铁氧化到最高价 +3 生成 FeCl₃；只有与盐酸这类弱氧化剂反应才生成 FeCl₂。" },
      steps: ["标化合价：Fe 为 0，Cl₂ 中 Cl 为 0。", "定产物：Cl₂ 氧化性强，把 Fe 氧化到 +3 价，产物为 FeCl₃。", "算电子：2 个 Fe 共失 6e⁻，3 个 Cl₂ 共得 6e⁻，故 Fe 与 Cl₂ 的系数比为 2:3。", "写方程式：2Fe + 3Cl₂ → 2FeCl₃（点燃）。", "验真：Fe/Cl 原子守恒、电子转移一致。"]
    },
    {
      id: "na_h2o", name: "钠与水反应", category: "置换反应 · 氧化还原",
      keywords: ["钠", "NaOH", "钠与水", "钠和水", "Na"],
      reactants: ["Na", "H2O"], products: ["NaOH", "H2"],
      equation: "2Na + 2H₂O → 2NaOH + H₂↑",
      oxidationStates: [{ element: "Na", before: 0, after: 1, changed: "升高", atoms: 2 }, { element: "H", before: 1, after: 0, changed: "降低", atoms: 2 }],
      half: { oxidation: "Na − e⁻ → Na⁺（氧化，失电子）", reduction: "2H₂O + 2e⁻ → H₂↑ + 2OH⁻（还原，得电子）" },
      electrons: 2, oxidant: "H₂O 中的 H（+1）", reductant: "Na（钠）",
      phenomenon: "钠浮在水面上（密度比水小），熔成光亮小球（反应放热且钠的熔点低），在水面四处游动并发出嘶嘶声，滴入酚酞后溶液变红；收集到的气体点燃时产生淡蓝色火焰。",
      application: "钠必须隔绝水和空气保存；钠灯用于道路照明；有机合成中的强还原剂；'浮、熔、游、响、红'是经典演示实验。",
      mistakes: ["认为钠与水反应放出 O₂（实际放出的是 H₂）", "分不清氧化剂：氧化剂是 H₂O 中的 H，Na 反而是还原剂", "忽略生成的 NaOH 使溶液显碱性、酚酞变红", "只写 Na + H₂O → NaOH + H₂，忘记配系数 2"],
      knowledge: ["金属活动性", "置换反应", "化合价", "碱的性质", "实验现象观察"],
      predict: { question: "钠与水反应中，氧化剂是？", options: ["A. Na", "B. H₂O", "C. NaOH", "D. H₂"], answer: "B", explain: "水中的 H 由 +1 降到 0，得电子被还原，故 H₂O 是氧化剂；Na 由 0 升到 +1 失电子被氧化，是还原剂。氧元素始终为 −2，没有变价。" },
      steps: ["标化合价：Na 0→+1；水中 H 为 +1，生成的 H₂ 中为 0；O 始终为 −2 不变。", "算电子：每个 Na 失 1e⁻，2 个 Na 共失 2e⁻；2 个 H 各得 1e⁻，共得 2e⁻。", "配平：2Na + 2H₂O → 2NaOH + H₂↑。", "解释现象：放热使钠熔成小球，密度小故浮于水面，生成 H₂ 故四处游动并发出响声，生成 NaOH 使酚酞变红。", "验真：Na/H/O 原子守恒、电子转移一致。"]
    },
    {
      id: "thermite", name: "铝热反应", category: "置换反应 · 氧化还原",
      keywords: ["铝热", "Al", "铝", "高温", "氧化铁"],
      reactants: ["Al", "Fe2O3"], products: ["Al2O3", "Fe"],
      equation: "2Al + Fe₂O₃ → 2Fe + Al₂O₃（高温）",
      oxidationStates: [{ element: "Al", before: 0, after: 3, changed: "升高", atoms: 2 }, { element: "Fe", before: 3, after: 0, changed: "降低", atoms: 2 }],
      half: { oxidation: "2Al − 6e⁻ → 2Al³⁺（氧化，失电子）", reduction: "Fe₂O₃ + 6e⁻ → 2Fe + 3O²⁻（还原，得电子）" },
      electrons: 6, oxidant: "Fe₂O₃（氧化铁）", reductant: "Al（铝）",
      phenomenon: "用镁条引燃后混合物剧烈反应，发出耀眼白光并放出大量热；纸漏斗下部落下红热的熔融铁珠，冷却后为银白色铁块，同时生成白色固体 Al₂O₃。",
      application: "野外焊接钢轨与电缆接头（铝热焊接）；铝热法冶炼 Cr、Mn、V 等难熔金属；军事上用于燃烧弹。",
      mistakes: ["认为 Fe₂O₃ 中 Fe 是 +2 价（应为 +3）", "把氧化剂判成 Al（Al 失电子，是还原剂）", "电子数算错：2 个 Al 共失 6e⁻，对应 2 个 Fe 各得 3e⁻", "写成 Al + Fe₂O₃ → Al₂O₃ + Fe 却不配平"],
      knowledge: ["铝热反应", "金属冶炼", "化合价", "电子转移守恒", "放热反应"],
      predict: { question: "铝热反应中的还原剂是？", options: ["A. Fe₂O₃", "B. Al", "C. Al₂O₃", "D. Fe"], answer: "B", explain: "Al 由 0 升到 +3，失电子被氧化，是还原剂；Fe₂O₃ 中 Fe 由 +3 降到 0，得电子被还原，是氧化剂。" },
      steps: ["标化合价：Al 为 0；Fe₂O₃ 中 Fe 为 +3、O 为 −2。", "算升降：每个 Al 升 3，每个 Fe 降 3，升降幅度相等。", "电子守恒：2×3(Al) = 2×3(Fe) = 6e⁻，故 Al 与 Fe 的系数都是 2。", "配原子：3 个 O 全部进入 Al₂O₃，得 2Al + Fe₂O₃ → 2Fe + Al₂O₃。", "验真：Al/Fe/O 原子守恒、电子转移一致。"]
    },
    {
      id: "h2s_so2", name: "硫化氢与二氧化硫归中", category: "归中反应 · 氧化还原",
      keywords: ["H₂S", "硫化氢", "二氧化硫", "氢硫酸", "归中"],
      reactants: ["H2S", "SO2"], products: ["S", "H2O"],
      equation: "2H₂S + SO₂ → 3S↓ + 2H₂O",
      oxidationStates: [{ element: "S", before: -2, after: 0, changed: "升高", atoms: 2 }, { element: "S", before: 4, after: 0, changed: "降低", atoms: 1 }],
      half: { oxidation: "H₂S − 2e⁻ → S↓ + 2H⁺（氧化，失电子）", reduction: "SO₂ + 4H⁺ + 4e⁻ → S↓ + 2H₂O（还原，得电子）" },
      electrons: 4, oxidant: "SO₂（二氧化硫）", reductant: "H₂S（硫化氢）",
      phenomenon: "两种无色气体混合后瓶内迅速出现淡黄色浑浊与黄色固体粉末（单质硫），瓶壁上凝结水珠，气体体积明显减小、瓶内压强下降。",
      application: "含 H₂S 与 SO₂ 的工业尾气协同治理，把两种污染物转化为可回收的单质硫；克劳斯法回收硫的化学基础；解释火山口附近硫的沉积。",
      mistakes: ["把归中反应误判为歧化反应（两种不同价态的 S 都变为 0，向中间靠拢）", "电子数算错：2 个 H₂S 共失 4e⁻，SO₂ 中 1 个 S 得 4e⁻，比例必须是 2:1", "把 S 的系数写成 2（应为 3：2 个来自 H₂S、1 个来自 SO₂）", "误认为产物是 SO₃ 或 H₂SO₄（该反应只能归中到单质硫）"],
      knowledge: ["归中反应", "硫的价态", "化合价升降", "电子转移守恒", "尾气处理"],
      predict: { question: "该反应中 SO₂ 的作用是？", options: ["A. 只作氧化剂", "B. 只作还原剂", "C. 既作氧化剂又作还原剂", "D. 作催化剂"], answer: "A", explain: "SO₂ 中 S 由 +4 降到 0，得电子被还原，只作氧化剂；H₂S 中 S 由 −2 升到 0，只作还原剂。两者价态都变成 0，属于归中反应。" },
      steps: ["标化合价：H₂S 中 S 为 −2，SO₂ 中 S 为 +4，产物单质 S 为 0。", "算升降：S 由 −2 升到 0 升高 2，由 +4 降到 0 降低 4。", "电子守恒：升降之比为 2:4 = 1:2，故 2 个 H₂S 配 1 个 SO₂。", "配原子：3 个 S 生成 3S↓，2 个 O 结合 4 个 H 生成 2H₂O。", "验真：S/H/O 原子守恒、电子转移一致（失 4e⁻ 与得 4e⁻ 相等）。"]
    },
    {
      id: "no2_h2o", name: "二氧化氮与水反应", category: "歧化反应 · 氧化还原",
      keywords: ["NO₂", "二氧化氮", "硝酸", "歧化"],
      reactants: ["NO2", "H2O"], products: ["HNO3", "NO"],
      equation: "3NO₂ + H₂O → 2HNO₃ + NO",
      oxidationStates: [{ element: "N", before: 4, after: 5, changed: "升高", atoms: 2 }, { element: "N", before: 4, after: 2, changed: "降低", atoms: 1 }],
      half: { oxidation: "NO₂ + H₂O − e⁻ → NO₃⁻ + 2H⁺（部分 N 升价）", reduction: "NO₂ + 2H⁺ + 2e⁻ → NO + H₂O（部分 N 降价）" },
      electrons: 2, oxidant: "NO₂（部分氮原子）", reductant: "NO₂（部分氮原子）",
      phenomenon: "红棕色的 NO₂ 气体通入水中后颜色变浅、体积明显减小，最后剩余无色气体（NO）；所得溶液使紫色石蕊变红，投入铜片后又有红棕色气体产生。",
      application: "工业制硝酸时吸收塔中的反应（NO 循环氧化后再吸收）；硝酸尾气处理；氮氧化物参与酸雨形成的转化过程。",
      mistakes: ["只写生成 HNO₃，忽略同时生成的 NO（N 由 +4 分别升到 +5、降到 +2）", "把 NO₂ 中 N 的化合价写成 +5", "方程式不配平（正确系数依次为 3、1、2、1）", "把该反应误判为归中反应（同一价态向两侧变化，属于歧化）"],
      knowledge: ["歧化反应", "氮的价态", "硝酸的工业制法", "电子转移守恒"],
      predict: { question: "该反应中 NO₂ 的作用是？", options: ["A. 只作氧化剂", "B. 只作还原剂", "C. 既作氧化剂又作还原剂", "D. 只作催化剂"], answer: "C", explain: "3 个 NO₂ 中有 2 个 N 由 +4 升到 +5（失电子），1 个 N 由 +4 降到 +2（得电子），同一物质中同种元素既被氧化又被还原，属于歧化反应。" },
      steps: ["标化合价：NO₂ 中 N 为 +4；HNO₃ 中 N 为 +5，NO 中 N 为 +2。", "歧化分析：一部分 N 由 +4 升到 +5（失 1e⁻），另一部分由 +4 降到 +2（得 2e⁻）。", "电子守恒：需要 2 个 N 各升 1e⁻ 才能与 1 个 N 得 2e⁻ 抵消，故 3 个 NO₂ 中 2 个变 HNO₃、1 个变 NO。", "配原子：2HNO₃ 需要 2 个 H 和 1 个额外的 O，由 1 个 H₂O 提供，得 3NO₂ + H₂O → 2HNO₃ + NO。", "验真：N/O/H 原子守恒、电子转移一致（失 2e⁻ = 得 2e⁻）。"]
    },
    {
      id: "na2o2_h2o", name: "过氧化钠与水反应", category: "歧化反应 · 氧化还原",
      keywords: ["Na₂O₂", "过氧化钠", "过氧化钠与水", "H2O", "歧化"],
      reactants: ["Na2O2", "H2O"], products: ["NaOH", "O2"],
      equation: "2Na₂O₂ + 2H₂O → 4NaOH + O₂↑",
      oxidationStates: [{ element: "O", before: -1, after: -2, changed: "降低", atoms: 2 }, { element: "O", before: -1, after: 0, changed: "升高", atoms: 2 }],
      half: { oxidation: "Na₂O₂ − 2e⁻ → O₂↑ + 2Na⁺（部分 O 由 −1 升到 0）", reduction: "Na₂O₂ + 2H₂O + 2e⁻ → 2NaOH + 2OH⁻（部分 O 由 −1 降到 −2）" },
      electrons: 2, oxidant: "Na₂O₂（部分氧原子）", reductant: "Na₂O₂（部分氧原子）",
      phenomenon: "淡黄色过氧化钠粉末加入水中立即剧烈反应并放出大量热（试管外壁发烫），产生大量无色气泡（O₂ 可使带火星木条复燃）；所得无色溶液能使酚酞变红，随后又因强氧化性而褪色。",
      application: "呼吸面具与潜水艇中的供氧剂（同时吸收人呼出的 CO₂ 和 H₂O 并放出 O₂）；织物与纸浆的漂白剂；实验室少量制氧。",
      mistakes: ["把 Na₂O₂ 中 O 当作 −2 价（过氧根中 O 为 −1）", "认为放出的 O₂ 由 Na₂O₂ 和 H₂O 共同提供（O₂ 全部来自 Na₂O₂ 的过氧根）", "忘记这是歧化反应：Na₂O₂ 既是氧化剂又是还原剂", "配平时漏系数：应为 2Na₂O₂ + 2H₂O → 4NaOH + O₂↑"],
      knowledge: ["过氧化物", "歧化反应", "化合价", "电子转移守恒", "供氧剂原理"],
      predict: { question: "该反应中 Na₂O₂ 的作用是？", options: ["A. 只作氧化剂", "B. 只作还原剂", "C. 既作氧化剂又作还原剂", "D. 只作催化剂"], answer: "C", explain: "Na₂O₂ 中 O 为 −1，一部分 O 降到 −2（得电子）、一部分 O 升到 0（失电子），且失电子数等于得电子数，故 Na₂O₂ 既作氧化剂又作还原剂。" },
      steps: ["标化合价：Na₂O₂ 中 Na 为 +1、O 为 −1；产物 NaOH 中 O 为 −2，O₂ 中 O 为 0。", "歧化分析：每个 Na₂O₂ 的 2 个过氧 O 中，1 个降到 −2 得 1e⁻，1 个升到 0 失 1e⁻。", "配电子：升、降各 1e⁻，说明 2 个 Na₂O₂ 刚好放出 1 个 O₂，共转移 2e⁻。", "配原子：2Na₂O₂ + 2H₂O → 4NaOH + O₂↑。", "验真：Na/O/H 原子守恒、电子转移一致。"]
    },
    {
      id: "mno4_so3", name: "酸性高锰酸钾氧化亚硫酸钠", category: "滴定反应 · 氧化还原",
      keywords: ["SO₃²⁻", "亚硫酸根", "亚硫酸钠", "MnO4", "高锰酸"],
      reactants: ["MnO4-", "SO3^2-", "H+"], products: ["Mn2+", "SO4^2-", "H2O"],
      equation: "2MnO₄⁻ + 5SO₃²⁻ + 6H⁺ → 2Mn²⁺ + 5SO₄²⁻ + 3H₂O",
      oxidationStates: [{ element: "Mn", before: 7, after: 2, changed: "降低", atoms: 2 }, { element: "S", before: 4, after: 6, changed: "升高", atoms: 5 }],
      half: { oxidation: "SO₃²⁻ + H₂O − 2e⁻ → SO₄²⁻ + 2H⁺（氧化，失电子）", reduction: "MnO₄⁻ + 8H⁺ + 5e⁻ → Mn²⁺ + 4H₂O（还原，得电子）" },
      electrons: 10, oxidant: "MnO₄⁻（高锰酸根）", reductant: "SO₃²⁻（亚硫酸根）",
      phenomenon: "紫红色高锰酸钾溶液滴入无色的亚硫酸钠溶液后红色立即褪去；亚硫酸根耗尽后，再滴入的半滴高锰酸钾使溶液呈稳定的浅粉红色，即为滴定终点。",
      application: "高锰酸钾滴定法测定食品中二氧化硫与亚硫酸盐的残留量；水质中还原性硫化合物的测定；工业废气、废水中 SO₂ 的氧化去除。",
      mistakes: ["把 SO₃²⁻ 中 S 当成 +6（亚硫酸根为 +4，硫酸根才是 +6）", "电子数漏乘：5 个 SO₃²⁻ 各失 2e⁻ 共 10e⁻，故 MnO₄⁻ 系数为 2", "酸性介质漏补 6H⁺，O 原子由 3H₂O 补齐", "把 SO₃²⁻ 的电荷写成 −1（应为 −2），导致电荷不守恒"],
      knowledge: ["氧化还原滴定", "硫的价态", "半反应配平", "电子转移守恒", "滴定终点判断"],
      predict: { question: "1 mol SO₃²⁻ 完全被氧化为 SO₄²⁻ 时转移的电子数是多少？", options: ["A. 1 mol", "B. 2 mol", "C. 4 mol", "D. 6 mol"], answer: "B", explain: "S 由 +4 升到 +6，每个 S 失 2e⁻，故 1 mol SO₃²⁻ 失 2 mol 电子；5 mol SO₃²⁻ 共失 10 mol 电子，正好对应 2 mol MnO₄⁻。" },
      steps: ["标化合价：MnO₄⁻ 中 Mn 为 +7，SO₃²⁻ 中 S 为 +4。", "算升降：Mn +7→+2 降 5，S +4→+6 升 2。", "电子守恒：取 5 与 2 的最小公倍数 10，故 MnO₄⁻ 系数 2、SO₃²⁻ 系数 5。", "配电荷与原子：两侧电荷均为 −6，酸性介质补 6H⁺，O 的差额由 3H₂O 补齐。", "验真：Mn/S/O/H 原子守恒、电荷守恒与电子转移一致。"]
    }
  ];

  // 按关键词匹配反应（长度加权 + 首个特征词双倍权重，避免 H+/H2 这类通用词误命中）
  // 返回值带上分数：早先只返回反应对象，外部再自己猜"匹配上了没有"，
  // 导致 "今天天气怎么样" 这种完全无关的输入也静默拿到一整页 Zn+H⁺ 解析，
  // 学生看不出这是示例而不是他的题。
  /* ---------------- 反应匹配 ----------------
   *
   * 这段代码修的是两个实测问题（auditcore / audit2d 各报了一个）：
   *
   * ① 误认：「NaOH + HCl 中和」「BaCl₂+Na₂SO₄」都被展示成某个内置氧化还原
   *    反应的完整解析，还挂着绿色验真徽章。原因是打分只看绝对命中分，
   *    而 H+ / OH- / Fe / Cu 这类词几乎每道题都有，命中一个就够分。
   *
   * ② 反过来又全崩：把阈值一收紧，连 18 个内置反应的样例都判成 none。
   *    根因有两层 —— 样例题干来自 r.equation，用的是 Unicode 上下标
   *    （Zn²⁺、H₂），而 keywords 里全是 ASCII（Fe2、H2），**根本匹配不上**；
   *    而 cover/dominance 都是相对量，题干越短、关键词表越长，分母越大，
   *    结构性偏低，调阈值治不了。
   *
   * 所以这里改成：
   *   a. normText()  把 Unicode 上/下标、全角正负号统一成 ASCII，题干与关键词
   *      两边都过一遍，②的第一层根因消失；
   *   b. 每个关键词按"稀有度"加权 —— 关键词在多少个反应里出现过（df）。
   *      df=1 的「稀硫酸」「铝热」几乎是唯一指纹，权重最高；
   *      df≥5 的「盐酸」「H+」到处都是，权重压到最低，命中也不足以定档；
   *   c. 判档同时看"绝对证据分"和"该反应被描述的比例(cover)"，
   *      两者都要够，才算 exact。只命中一个通用词永远不会 exact。
   *
   * 阈值是用 18 个反应 × 真实题干 + 12 条易混/无关题实测标定的，
   * 标定脚本见测试目录 verify-match.js。 */
  var SUBD = { "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4",
               "\u2085": "5", "\u2086": "6", "\u2087": "7", "\u2088": "8", "\u2089": "9" };
  var SUPD = { "\u2070": "0", "\u00b9": "1", "\u00b2": "2", "\u00b3": "3", "\u2074": "4",
               "\u2075": "5", "\u2076": "6", "\u2077": "7", "\u2078": "8", "\u2079": "9",
               "\u207a": "+", "\u207b": "-" };
  function normText(s) {
    s = String(s == null ? "" : s);
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (SUBD[c] != null) { out += SUBD[c]; continue; }
      if (SUPD[c] != null) { out += SUPD[c]; continue; }
      if (c === "\uff0b") { out += "+"; continue; }   // 全角＋
      if (c === "\uff0d" || c === "\u2212" || c === "\u2013") { out += "-"; continue; } // － − –
      if (c === "\uff08") { out += "("; continue; }
      if (c === "\uff09") { out += ")"; continue; }
      if (/\s/.test(c)) continue;
      out += c;
    }
    return out;
  }
  /* 反应"签名"：真正能唯一指认一个反应的化学物质 / 名称。
   *
   * 为什么不用关键词表本身来判档？
   * 因为 keywords 里混着 H+、H2、Fe、Cu、Na 这类词 —— 它们在题目里到处都是，
   * 单靠"命中数量"判断，")NaOH+HCl 中和"会因为 NaOH、H+、H2 同时命中
   * 而被判成 Zn 或钠与水的反应。签名表是人工挑的**必要条件**：
   * 只收录这道题真正"在说这个反应"时才会出现的物质/术语。
   *
   * 短 ASCII 符号（Zn / Fe / Cu / Na / H2）用词边界匹配，
   * 避免 NaCl 里的 Na、H2O 里的 H2 被误命中。 */
  /* 每项 = [词, 权重]。权重 3 = 唯一指纹，2 = 强特征，1 = 弱提示。
   * 刻意不把 H+、H2O、H2、NO2、硝酸、NaOH 这类共享物质放进来：
   * 它们是「NaOH+HCl 中和」误判成 Zn 反应的罪魁祸首。 */
  var SIGNATURES = {
    zn_h: [["Zn",3], ["锌",3], ["稀硫酸",3], ["置换",1]],
    /* 高锰酸钾 / MnO4 是 mno4_fe、mno4_oxalate、mno4_so3 三个反应共享的试剂，
     * 不能当任何一方的强签名（否则"高锰酸钾+草酸"会被判成铁的反应）。
     * mno4_fe 靠"滴定/亚铁/硫酸亚铁"这类独有词识别。 */
    mno4_fe: [["MnO4",1], ["MnO₄",1], ["高锰酸根",2], ["滴定",3], ["Fe2",2], ["Fe²",2], ["亚铁",2], ["硫酸亚铁",3]],
    /* 只有"硫酸铜"没有"铁"时不能算这道置换反应：硫酸铜 + 氢氧化钠 是沉淀反应。 */
    /* Cu²⁺ 在 normText 之后是 "Cu2"，"Cu" 会被词边界挡掉，必须显式收入。 */
    fe_cu: [["Fe",2], ["铁",2], ["Cu2",2], ["Cu²",2], ["Cu",1], ["铜",1], ["硫酸铜",3], ["置换",2]],
    cr2o7_fe: [["Cr2O7",3], ["Cr₂O₇",3], ["重铬酸",3], ["重铬酸钾",3], ["Fe2",2], ["Fe²",2], ["亚铁",2]],
    /* "氢氧化钠" 不能给 3：它和氯气无关的题（CO₂+NaOH、CuSO₄+NaOH）都会命中，
     * 单独一个 3 分词就够 exact，于是被误判成氯气歧化。降到 1，只作为弱提示。 */
    cl2_disprop: [["Cl2",2], ["Cl₂",2], ["氯气",2], ["OH-",2], ["OH⁻",2], ["氢氧化钠",1], ["漂白液",3]],
    /* "铜"/"Cu" 单独出现多半是在说硫酸铜、铜片外观等，不能当强签名（降到 1）。 */
    /* Cu(NO₃)₂ 是铜与硝酸反应的专属产物，单独给 3；
     * 不给的话它和 3NO₂+H₂O 的 "NO₂" 打平（7 vs 6），会被压到 near。 */
    cu_hno3: [["Cu",1], ["铜",1], ["HNO3",3], ["HNO₃",3], ["浓硝酸",3], ["红棕色",3], ["稀硝酸",3], ["Cu(NO3",3], ["Cu(NO₃",3]],
    h2o2_decomp: [["H2O2",3], ["H₂O₂",3], ["双氧水",3], ["过氧化氢",3], ["分解",1]],
    caco3_hcl: [["CaCO3",3], ["CaCO₃",3], ["碳酸钙",3], ["大理石",3], ["石灰石",3]],
    mno4_oxalate: [["草酸",3], ["H2C2O4",3], ["H₂C₂O₄",3], ["草酸根",3], ["MnO4",1], ["高锰酸钾",1]],
    cr2o7_oxalate: [["草酸",3], ["Cr2O7",3], ["Cr₂O₇",3], ["重铬酸",3], ["重铬酸钾",3], ["H2C2O4",3], ["K2Cr2O7",3]],
    cl2_ki: [["碘化钾",3], ["KI",3], ["I2",2], ["I₂",2], ["氯水",2]],
    fe_cl2: [["Cl2",2], ["Cl₂",2], ["氯气",2], ["FeCl3",3], ["FeCl₃",3], ["棕黄色烟",3], ["铁",2], ["Fe",1]],
    /* "Na" 单独出现（2Na + 2H₂O）就足以指认钠与水：NaCl/NaOH 里的 Na 被词边界挡住，
     * 所以这里给 3 分，纯方程式题干也能判 exact。 */
    na_h2o: [["Na",3], ["小块钠",3], ["钠与水",3], ["钠和水",3], ["浮熔游响红",3], ["金属钠",3]],
    thermite: [["铝热",3], ["Al",2], ["Fe2O3",3], ["Fe₂O₃",3], ["氧化铁",3]],
    h2s_so2: [["H2S",3], ["H₂S",3], ["硫化氢",3], ["SO2",2], ["二氧化硫",2], ["氢硫酸",3], ["归中",2]],
    no2_h2o: [["NO2",3], ["NO₂",3], ["二氧化氮",3], ["硝酸",1]],
    na2o2_h2o: [["Na2O2",3], ["Na₂O₂",3], ["过氧化钠",3], ["供氧",3]],
    /* SO₃²⁻ 在 normText 之后是 "SO32-"，"SO3" 会因子下标数字被判成词内出现而漏命中，
     * 所以补上带下标数字的写法，保证"MnO₄⁻ + SO₃²⁻"这类纯方程式题干也能命中 2 个签名。 */
    mno4_so3: [["亚硫酸",3], ["亚硫酸根",3], ["亚硫酸钠",3], ["SO3",2], ["SO₃",2], ["SO32",2], ["SO₃²",2], ["MnO4",2]]
  };
  /* 必要条件：这些反应光靠"共享试剂词"就会被别处的题命中，必须真的出现了它的特征物
   * 才算数。例如 mno4_fe 的 "Fe²⁺" 在 Fe + Cu²⁺ 里也出现，不设必要条件就会把
   * 「Fe + Cu²⁺ → Fe²⁺ + Cu」判成高锰酸钾滴定亚铁（实测确实发生了）。
   * 表中的每一组是"或"关系：命中任意一个即满足。 */
  var REQUIRE = {
    mno4_fe: ["MnO4", "MnO₄", "高锰酸根", "高锰酸钾", "高锰酸"],
    cu_hno3: ["Cu", "铜"],
    fe_cu: ["Fe", "铁", "置换"],
    cl2_disprop: ["Cl2", "Cl₂", "氯气", "漂白液"],
    /* 铁在氯气中燃烧必须有氯气语境。否则「FeCl₃ 溶液 + 过量铁粉」这种题
     * 会因为 FeCl₃(3) + 铁(2) = 8 分被盖上绿勾，页面展示成 Fe 与 Cl₂ 燃烧，
     * 而它真正的考点是 Fe³⁺ + Fe → Fe²⁺，AI 也永远轮不到（实测复现）。 */
    fe_cl2: ["Cl2", "Cl₂", "氯气", "棕黄色烟"]
  };

  /* 负向语境：题干里出现这些词，说明问的是"这个物质的别的性质"，
   * 而不是这道反应本身（"简述金属钠的保存方法"→钠与水、"二氧化碳与氢氧化钠"→氯气歧化）。
   * 每命中一个扣 2 分，把这类题从 exact 压到 near，让学生在页面上看到橙色警示条。 */
  var NEGATIVES = {
    zn_h: ["制备氢气", "电解", "电池", "镀锌"],
    na_h2o: ["保存", "制取", "电解", "焰色", "冶炼", "工业", "俗称"],
    cl2_disprop: ["石灰水", "石灰乳", "实验室制取", "制取氯气", "漂白粉"],
    cu_hno3: ["稀硝酸", "稀硫酸"],
    fe_cu: ["生锈", "冶炼", "腐蚀", "电解"],
    caco3_hcl: ["高温分解", "煅烧"],
    h2o2_decomp: ["保存", "漂白", "消毒"],
    mno4_so3: ["制取", "保存"],
    na2o2_h2o: ["漂白", "保存", "呼吸面具"],
    no2_h2o: ["制取", "尾气"]
  };

  /* 词边界：ASCII 短符号必须与前后字母/数字隔开。
   * "Na" 在 "NaOH"/"NaCl" 里不算命中，"H2" 在 "H2O" 里不算命中。 */
  function hasToken(q, token) {
    var t = normText(token);
    if (!t) return false;
    var i = q.indexOf(t);
    if (i < 0) return false;
    if (!/^[A-Za-z0-9+\-]+$/.test(t) || t.length > 3) return true; // 中文/长词直接命中
    var after = q.charAt(i + t.length), before = q.charAt(i - 1);
    // 前面数字是化学计量数（"2Na"），允许；但后面数字属于化学式（"Na2SO4" 的 Na 不算）。
    if (/[A-Za-z0-9]/.test(after) || /[A-Za-z]/.test(before)) return false;
    return true;
  }
  function signatureHits(question, r) {
    var q = normText(question), list = SIGNATURES[r.id] || [];
    var n = 0, hits = [];
    // 必要条件不满足 → 这个反应根本没被"提到"，直接记 0 分，避免共享试剂词乱认亲。
    var req = REQUIRE[r.id];
    if (req) {
      var ok = false;
      for (var ri = 0; ri < req.length; ri++) { if (hasToken(q, req[ri])) { ok = true; break; } }
      if (!ok) return { n: 0, hits: [] };
    }
    list.forEach(function (entry) {
      var token = entry, w = 1;
      if (Array.isArray(entry)) { token = entry[0]; w = entry[1]; }
      if (hasToken(q, token)) { n += w; hits.push(token); }
    });
    // 题干里明确写了"稀/浓"限定时，"盐酸"是酸环境而非反应主体，不能算证据。
    if (/稀盐酸|稀硫酸|浓盐酸|浓硝酸/.test(q) &&
        (r.id === "caco3_hcl" || r.id === "zn_h" || r.id === "cu_hno3")) n = Math.max(0, n - 2);
    // 负向语境：问的是这个物质的其它性质时不当作"这道反应"的证据。
    var negs = NEGATIVES[r.id] || [];
    for (var k = 0; k < negs.length; k++) {
      if (q.indexOf(negs[k]) >= 0) { n -= 2; hits = hits.slice(); hits.push("⁻" + negs[k]); }
    }
    return { n: Math.round(n * 10) / 10, hits: hits };
  }
  /* 关键词弱分：只用来在多个候选之间排序，不用来定档。
   * 定档完全看签名命中数 —— 这样"命中一个 H+ 就通过"的路彻底堵死。 */
  function weakScore(question, r) {
    var q = normText(question), score = 0;
    (r.keywords || []).forEach(function (k) {
      var kw = normText(k);
      if (kw && q.indexOf(kw) >= 0) score += Math.min(kw.length, 6);
    });
    return score;
  }
  function matchReactionScored(question) {
    var rows = REACTIONS.map(function (r) {
      var sig = signatureHits(question, r);
      return { r: r, sig: sig.n, sigHits: sig.hits, weak: weakScore(question, r) };
    });
    rows.sort(function (a, b) { return (b.sig - a.sig) || (b.weak - a.weak); });
    var best = rows[0] || null;
    return {
      reaction: best && best.sig ? best.r : null,
      score: best ? best.sig : 0,
      cover: best && best.weak ? best.sig / (best.sig + best.weak) : 0,
      dominance: best ? best.sig : 0,
      strong: best ? best.sig : 0,
      runnerUp: rows[1] ? rows[1].sig : 0,
      hits: best ? best.sig : 0,
      hitList: best ? best.sigHits : []
    };
  }
  function matchReaction(question) {
    var ms = matchReactionScored(question);
    return ms.reaction || REACTIONS[0];
  }
  /* 分档（按 44 条样例 + 20 条无关题回归标定）：
   *   exact —— 签名分 ≥3 且与次名拉开 1.5 倍；或 ≥2 分且次名为 0（无任何竞争者）。
   *            早先是 "≥2 且拉开 1.2 倍"，一个 3 分共享词（氢氧化钠/铜）就能定格，
   *            "二氧化碳与氢氧化钠""硫酸铜溶液与氢氧化钠" 因此被盖上绿勾（实测复现）。
   *   near  —— 有签名但不够 → 页面上会出橙色"近似匹配，请核对方程式"提示条。
   *   none  —— 其余。宁可说"没匹配上"，也不给错反应盖绿勾。 */
  function matchLevel(ms) {
    if (!ms.reaction) return "none";
    var s = ms.score, ru = ms.runnerUp;
    // 与次名明显拉开：5 分以上，且是对手的 1.5 倍
    if (s >= 5 && s >= ru * 1.5) return "exact";
    // 次名为 0（没有任何竞争反应）时，3 分也够 —— 但 1~2 分不够：
    // "实验室制取氯气""工业上如何冶炼铁" 这种单体名词题就是这么被误盖绿勾的。
    if (s >= 3 && ru === 0) return "exact";
    if (s >= 1 || ms.cover >= 0.3) return "near";
    return "none";
  }
  function parse(question) {
    var ms = matchReactionScored(question), level = matchLevel(ms);
    // none 档不再兜底成"某个反应"：那会让"今天天气怎么样"拿到一整页 Zn 的解析。
    var r = ms.reaction || REACTIONS[0];
    return {
      subject: "化学", model: level === "none" ? "（未匹配到内置反应）" : r.name, reaction: r,
      knowledge_points: level === "none" ? [] : r.knowledge.slice(),
      known: [], unknown: ["配平系数", "转移电子数", "氧化剂与还原剂"],
      formulas: level === "none" ? [] : [r.equation], cognitive_level: "理解",
      common_errors: level === "none" ? [] : r.mistakes.slice(),
      viz_template: "redox", verify_plan: level === "none" ? [] : r.steps.slice(),
      raw_question: question || "",
      matched: level !== "none",
      match_level: level,
      match_score: ms.score,
      match_cover: ms.cover,
      match_dominance: ms.dominance,
      match_runner: ms.runnerUp,
      match_hits: ms.hitList || []
    };
  }

  // ---------------- 学情诊断 ----------------
  function diagnose(p, studentAnswer, wrongPoints) {
    wrongPoints = wrongPoints || [];
    var weak = wrongPoints.length ? wrongPoints.slice() : (p.knowledge_points.length ? [p.knowledge_points[0]] : ["基本概念"]);
    var errorTypes = [];
    p.common_errors.forEach(function (e) { if (wrongPoints.length && wrongPoints.some(function (w) { return e.indexOf(w) >= 0; })) errorTypes.push(e); });
    if (!errorTypes.length) errorTypes = p.common_errors.slice(0, 2);
    return {
      weak_points: weak, error_types: errorTypes,
      evidence: studentAnswer ? ["学生作答：" + studentAnswer] : ["未提供学生作答，按题目易错点诊断"],
      suggestion: "建议围绕【" + weak[0] + "】安排一组分层参考题，先补缺再变式巩固。"
    };
  }

  // ---------------- 四维推题（结合反应知识点） ----------------
  var GENERIC_BY_REACTION = {
    zn_h: [
      ["变式题", "换金属重做", "中等", 5, "某实验小组用相同浓度的盐酸（0.50 mol·L⁻¹）分别与锌粒、镁条反应，观察到镁条表面产生气泡明显更剧烈。请写出镁与盐酸反应的离子方程式，并计算每消耗 1 mol Mg 时转移的电子数。", "换金属检验你是否掌握'金属失电子数=化合价升高×系数'的方法。",
        "Mg + 2H⁺ → Mg²⁺ + H₂↑；每反应 1 mol Mg 转移 2 mol 电子。", "Mg 从 0 价升到 +2 价；2 个 H⁺ 各接受 1 个电子生成 H₂。"],
      ["递进题", "定量计算", "较难", 8, "实验室用 6.5 g 锌粒与足量稀硫酸反应制取氢气（杂质不与酸反应，此处按纯锌计算）。求标准状况下最多可收集到氢气的体积（Zn=65）。", "从定性配平推进到定量计算，进入最近发展区。",
        "2.24 L（按标准状况气体摩尔体积 22.4 L/mol 计算）。", "Zn 与 H₂ 的物质的量之比为 1∶1；6.5 ÷ 65 = 0.10 mol，V = 0.10 × 22.4 L。"],
      ["补缺题", "标化合价", "基础", 4, "某同学在整理锌与稀盐酸反应的知识卡片，需要标出反应式中各微粒里元素的化合价。请标出 Zn、H⁺、Zn²⁺、H₂ 中各元素的化合价，并指出哪些元素化合价升高、哪些降低。", "化合价是氧化还原的入口，先补这个前置技能。",
        "Zn 中 Zn 为 0，H⁺ 中 H 为 +1，Zn²⁺ 中 Zn 为 +2，H₂ 中 H 为 0；锌升价，氢降价。", "单质中元素的化合价为 0；单原子离子的化合价等于它所带的电荷数。"],
      ["对照题", "氧化剂判断", "中等", 5, "课堂讨论时，小明说：'在氧化还原反应中，失去电子的物质就是氧化剂。'请判断这一说法是否正确，并各举一个具体反应作为依据。", "通过例子辨析氧化剂与还原剂的定义。",
        "错误。失去电子的物质是还原剂。例如 Zn + 2H⁺ → Zn²⁺ + H₂↑ 中，Zn 失电子，是还原剂。", "还原剂自身被氧化；氧化剂接受电子，自身被还原。"]
    ],
    mno4_fe: [
      ["变式题", "换还原剂", "中等", 6, "实验室用酸性 KMnO₄ 溶液检验草酸（H₂C₂O₄）的存在，反应中碳元素最终全部转化为 CO₂。请写出该反应的净离子方程式并配平，并计算每消耗 2 mol MnO₄⁻ 时转移的电子数。", "换还原剂检验半反应配平方法是否真正掌握。",
        "2MnO₄⁻ + 5H₂C₂O₄ + 6H⁺ → 2Mn²⁺ + 10CO₂↑ + 8H₂O；转移 10 mol 电子。", "每个 Mn 从 +7 降至 +2，得 5 个电子；每个草酸分子中的 2 个碳各从 +3 升至 +4，共失 2 个电子。"],
      ["递进题", "滴定计算", "较难", 9, "取某含 Fe²⁺ 的废液 20.0 mL，用硫酸酸化后，以 0.020 mol/L KMnO₄ 标准溶液滴定至终点，消耗 KMnO₄ 溶液 15.0 mL。设废液中其他成分不与 KMnO₄ 反应，求该废液中 Fe²⁺ 的物质的量浓度。", "结合配平系数做滴定定量，进入最近发展区。",
        "0.075 mol/L。", "酸性条件下，MnO₄⁻ 与 Fe²⁺ 按 1∶5 反应，c(Fe²⁺) = 5 × 0.020 × 0.0150 ÷ 0.0200 mol/L。"],
      ["补缺题", "半反应配平", "基础", 5, "用半反应法配平酸性 KMnO₄ 与 Fe²⁺ 的反应时，第一步要写出 MnO₄⁻ 的还原半反应。请配平酸性条件下 MnO₄⁻ → Mn²⁺ 的半反应，并说明所加 H⁺ 与 e⁻ 的数量是如何由守恒关系确定的。", "半反应是复杂氧化还原配平的基石。",
        "MnO₄⁻ + 8H⁺ + 5e⁻ → Mn²⁺ + 4H₂O；左右净电荷均为 +2。", "右侧补 4H₂O 平衡氧，左侧补 8H⁺ 平衡氢，再在左侧补 5e⁻，使净电荷为 −1 + 8 − 5 = +2。"],
      ["对照题", "氧化剂判断", "中等", 5, "已知酸性条件下 KMnO₄ 能把 Fe²⁺ 氧化为 Fe³⁺，自身被还原为 Mn²⁺，而 Fe³⁺ 不能把 Mn²⁺ 氧化。请比较 MnO₄⁻ 与 Fe³⁺ 的氧化性强弱，并说明判断依据。", "利用反应方向比较氧化剂与还原产物的相对强弱。",
        "在该反应条件下，MnO₄⁻ 的氧化性强于 Fe³⁺。", "MnO₄⁻ 能把 Fe²⁺ 氧化为 Fe³⁺，自身还原为 Mn²⁺；按自发反应方向，氧化剂比生成的氧化产物氧化性强。"]
    ],
    fe_cu: [
      ["变式题", "换金属组合", "中等", 5, "某同学把铁片浸入 CuSO₄ 溶液，看到铁片表面析出红色物质、蓝色变浅；改用锌片做同一实验时反应明显更快。请写出锌与 CuSO₄ 溶液反应的化学方程式，并说明能否只凭金属活动性顺序判断锌、铁置换速率的快慢。", "换金属检验金属活动性顺序的应用。",
        "Zn + CuSO₄ → ZnSO₄ + Cu；不能仅凭金属活动性顺序判断实际置换速率。", "锌和铁都排在铜前，都能置换 Cu²⁺；速率还受浓度、温度、表面积和金属表面状态等影响。"],
      ["递进题", "原电池", "较难", 8, "某小组要用 Fe、Cu 两种电极和 FeSO₄、CuSO₄ 两种溶液组装一个原电池，使电流表指针明显偏转。请说明电极与溶液的对应放置方式，写出正、负极反应式，并指出外电路中电子的流动方向。", "从置换反应推进到原电池，进入最近发展区。",
        "负极（铁）：Fe → Fe²⁺ + 2e⁻；正极（铜）：Cu²⁺ + 2e⁻ → Cu；电子在外电路中从铁电极流向铜电极。", "可将铁电极浸入 FeSO₄ 溶液、铜电极浸入 CuSO₄ 溶液，以盐桥连通两侧、导线连接电极；分开半电池可避免 Cu²⁺ 直接在铁表面还原。"],
      ["补缺题", "金属活动性", "基础", 4, "某实验台上有 Fe、Cu、Zn、Ag 四种金属片和一瓶稀盐酸。请按金属活动性由强到弱排列这四种金属，并判断其中哪些能与稀盐酸反应放出氢气。", "金属活动性是置换反应的前置知识。",
        "Zn > Fe > Cu > Ag；Zn 和 Fe 能置换稀盐酸中的氢。", "Zn、Fe 在活动性顺序中位于 H 之前，Cu、Ag 位于 H 之后。"],
      ["对照题", "产物价态", "中等", 5, "把铁钉浸入 CuSO₄ 溶液，铁钉表面析出红色物质、溶液蓝色变浅。有同学写出产物为 Fe³⁺。请判断该产物是否正确，并用电子得失说明理由。", "Fe²⁺/Fe³⁺ 混淆是高频错误。",
        "错误。通常的置换反应生成 Fe²⁺：Fe + Cu²⁺ → Fe²⁺ + Cu。", "铁作还原剂，失去 2 个电子；Cu²⁺ 得到 2 个电子生成铜单质。"]
    ],
    cr2o7_fe: [
      ["变式题", "换还原剂", "中等", 6, "交警使用的酒精检测仪中装有酸性 K₂Cr₂O₇ 溶液，遇到乙醇蒸气时由橙色变为绿色。若乙醇被氧化为乙酸，请写出该反应的离子方程式并配平。", "换有机物还原剂检验多原子价态变化处理。",
        "2Cr₂O₇²⁻ + 3CH₃CH₂OH + 16H⁺ → 4Cr³⁺ + 3CH₃COOH + 11H₂O。", "每个乙醇分子被氧化为乙酸时失 4 个电子；每个重铬酸根得 6 个电子，配平时两者分别乘 3 和 2。"],
      ["递进题", "酒驾检测计算", "较难", 8, "某酒精检测实验中，酸性 K₂Cr₂O₇ 溶液中共有 0.10 mol Cr₂O₇²⁻ 参与反应，乙醇只被氧化为乙酸。求最多可被氧化的乙醇的物质的量。", "结合配平系数做定量，进入最近发展区。",
        "0.15 mol。", "0.1 mol Cr₂O₇²⁻ 共接受 0.6 mol 电子；每氧化 1 mol 乙醇至乙酸放出 4 mol 电子，所以 n = 0.6 ÷ 4 mol。"],
      ["补缺题", "多原子价态", "基础", 5, "用重铬酸钾法测定铁含量时，要先明确 Cr₂O₇²⁻ 中铬的价态与得电子数。请计算 Cr₂O₇²⁻ 中 Cr 的化合价，并说明 1 mol Cr₂O₇²⁻ 完全被还原为 Cr³⁺ 时共得到多少摩尔电子。", "多原子价态变化是重铬酸根配平的关键前置。",
        "Cr 为 +6 价；1 mol Cr₂O₇²⁻ 完全还原为 Cr³⁺ 时得到 6 mol 电子。", "设 Cr 的化合价为 x，则 2x + 7 × (−2) = −2；每个 Cr 从 +6 降到 +3，两个 Cr 共得 6 个电子。"],
      ["对照题", "电子数判断", "中等", 5, "小组汇报时说：'Cr 的化合价从 +6 降到 +3，所以 1 mol Cr₂O₇²⁻ 参与反应就转移 3 mol 电子。'请判断这一说法是否正确，并算出正确值。", "核对电子转移总数的计算。",
        "错误；转移 6 mol 电子。", "1 mol Cr₂O₇²⁻ 含 2 mol Cr，每 mol Cr 得到 3 mol 电子。"]
    ],
    cl2_disprop: [
      ["变式题", "换碱液", "中等", 5, "工业上用氯气与热的浓 NaOH 溶液反应制取 NaClO₃，同时生成 NaCl 和 H₂O。请写出该反应的化学方程式，并分析氯元素在该反应中如何发生歧化。", "换条件检验歧化反应的配平迁移。",
        "3Cl₂ + 6NaOH → 5NaCl + NaClO₃ + 3H₂O（热、浓碱）；Cl 从 0 价分别降至 −1 价和升至 +5 价。", "1 个 Cl 升至 +5 价失 5 个电子，另 5 个 Cl 各得 1 个电子，所以两种产物 NaCl 与 NaClO₃ 的系数比为 5∶1。"],
      ["递进题", "氯气与水", "较难", 7, "新制氯水呈浅黄绿色，能使湿润的有色布条褪色，久置后颜色变浅、漂白能力下降。请写出氯气与水反应的化学方程式，并解释该反应为何是可逆反应、以及起漂白作用的成分是什么。", "从碱液歧化推进到水歧化，进入最近发展区。",
        "Cl₂ + H₂O ⇌ HCl + HClO；氯水中该反应建立平衡。HClO 有氧化性，能破坏某些有色物质的发色结构。", "反应在生成 HCl 和 HClO 的同时也可逆向进行；增加 H⁺ 和 Cl⁻ 会促进逆反应，生成 Cl₂。"],
      ["补缺题", "标氯价态", "基础", 4, "氯气通入冷的稀 NaOH 溶液可制得漂白液。请标出 Cl₂、Cl⁻、ClO⁻ 中氯元素的化合价，并指出该反应中氯元素化合价的升降情况。", "氯元素多价态是歧化反应的前置知识。",
        "Cl₂ 中 Cl 为 0 价，Cl⁻ 中 Cl 为 −1 价，ClO⁻ 中 Cl 为 +1 价；形成 Cl⁻ 时降价，形成 ClO⁻ 时升价。", "ClO⁻ 中 O 为 −2 价，化合价之和为 −1。"],
      ["对照题", "歧化与归中", "中等", 5, "在学习氯及其化合物时，老师提到'歧化反应'与'归中反应'是两种方向相反的反应。请说明两者的区别，并各举一个有具体方程式的例子。", "歧化/归中混淆是高频错误。",
        "歧化：同一初始价态分别升高和降低，例如 Cl₂ + 2OH⁻ → Cl⁻ + ClO⁻ + H₂O（冷、稀碱）。归中：同一元素的高、低价态分别降、升到中间价态，例如 2H₂S + SO₂ → 3S↓ + 2H₂O。", "前一反应中 Cl 从 0 分向 −1 和 +1；后一反应中 S 从 −2 和 +4 汇到 0。"]
    ],
    cu_hno3: [
      ["变式题", "稀硝酸", "中等", 6, "把铜片分别放入浓硝酸和稀硝酸中，前者产生红棕色气体，后者产生的气体在管口变为红棕色。请写出铜与稀硝酸反应的化学方程式并配平，并说明浓、稀硝酸与铜反应时还原产物不同的原因。", "换浓度检验硝酸还原产物规律。",
        "3Cu + 8HNO₃（稀）→ 3Cu(NO₃)₂ + 2NO↑ + 4H₂O；浓硝酸与铜反应主要生成 NO₂，稀硝酸主要生成 NO。", "两者都生成硝酸铜和水；NO 中 N 为 +2 价，NO₂ 中 N 为 +4 价。"],
      ["递进题", "混合气体计算", "较难", 9, "将 0.30 mol 铜完全溶于一定量硝酸，只得到 NO₂ 与 NO 两种含氮气体，二者共 0.40 mol（忽略气体后续转化）。请分别求 NO₂ 与 NO 的物质的量。", "多产物氧化还原计算进入最近发展区。",
        "NO₂ 为 0.30 mol，NO 为 0.10 mol。", "设 n(NO₂)=x、n(NO)=y，气体总量给出 x+y=0.40；铜变为 Cu²⁺ 共失 0.60 mol 电子，生成每 mol NO₂、NO 分别得 1、3 mol 电子，故 x+3y=0.60。"],
      ["补缺题", "括号展开", "基础", 4, "某同学在配平铜与稀硝酸的反应式时，先要数清 Cu(NO₃)₂ 中各元素的原子个数。请回答：Cu(NO₃)₂ 的一个化学式单位中含有多少个 Cu、N、O 原子？", "含括号化学式的原子计数是配平前置技能。",
        "每个化学式单位中：Cu 1 个，N 2 个，O 6 个。", "括号外的下标 2 乘括号内每种原子的个数，不乘括号外的 Cu。"],
      ["对照题", "氧化性酸", "中等", 5, "有同学总结规律：'金属与酸反应一定生成氢气。'请判断这一说法是否正确，并用一个具体的反应方程式说明理由。", "通过反例区分金属与不同酸反应的产物。",
        "错误。例如铜与浓硝酸反应生成 NO₂，而不是 H₂：Cu + 4HNO₃ → Cu(NO₃)₂ + 2NO₂↑ + 2H₂O。", "酸性硝酸溶液中，硝酸根是接受铜所失电子的主要物种。"]
    ],
    h2o2_decomp: [
      ["变式题", "换催化剂", "中等", 5, "某小组要比较 MnO₂ 与 FeCl₃ 对 H₂O₂ 分解的催化效果：取若干支试管，分别加入同浓度、同体积的 H₂O₂ 溶液。请说明实验还需控制哪些条件、用哪个指标比较催化效果，并指出催化剂在其中的作用。", "换催化剂检验对反应条件的理解。",
        "保持 H₂O₂ 浓度和体积、温度、pH 等条件一致，约定两种催化剂的用量基准；比较初始 O₂ 生成速率（也可设无催化剂空白）。催化剂可加快反应，不改变等量 H₂O₂ 完全分解的 O₂ 理论产量。", "可记录起初相同时间内释放的 O₂ 体积；注明 MnO₂ 粒度及 FeCl₃ 溶液的浓度、体积。缺少实验条件和数据时不能断定谁更快。"],
      ["递进题", "定量测氧", "较难", 8, "实验室用过氧化氢溶液制取氧气：取 34 g H₂O₂，在 MnO₂ 催化下完全分解。求标准状况下可收集到氧气的体积。", "从定性配平推进到定量计算。",
        "11.2 L。", "2H₂O₂ → 2H₂O + O₂↑；34 g H₂O₂ 为 1 mol，生成 0.50 mol O₂，按 22.4 L/mol 得 11.2 L。"],
      ["补缺题", "过氧价态", "基础", 4, "过氧化氢与水的组成元素相同，但性质差别很大。请计算 H₂O₂ 中氧元素的化合价，并与 H₂O 中氧的化合价比较，说明差异的来源。", "比较两种含氧化合物是理解歧化的前置。",
        "H₂O₂ 中 O 为 −1 价；H₂O 中 O 为 −2 价。", "H 均为 +1 价，每个中性分子化合价之和为 0；H₂O₂ 中有 2 个等价 O，H₂O 中只有 1 个 O。"],
      ["对照题", "歧化判断", "中等", 5, "向 H₂O₂ 溶液中加入 MnO₂ 后迅速放出氧气。有同学认为该反应中 H₂O₂ 只作氧化剂。请判断这一说法是否正确，并分析氧元素价态的变化。", "用氧元素的价态变化判断氧化剂和还原剂。",
        "错误；H₂O₂ 既是氧化剂又是还原剂。", "H₂O₂ 中 O 为 −1 价，生成 H₂O 时降至 −2（被还原、作氧化剂），生成 O₂ 时升至 0（被氧化、作还原剂）。"]
    ],
    caco3_hcl: [
      ["变式题", "换碳酸盐", "中等", 5, "实验室有两瓶失去标签的白色固体，分别是 Na₂CO₃ 和 CaCO₃。向两者中分别加入足量稀盐酸，都产生能使澄清石灰水变浑浊的气体。请写出 Na₂CO₃ 与足量盐酸反应的化学方程式，并说明两者对应的离子方程式写法为何不同。", "换反应物检验复分解规律迁移。",
        "Na₂CO₃ + 2HCl → 2NaCl + H₂O + CO₂↑。Na₂CO₃ 和 CaCO₃ 遇足量盐酸都放出 CO₂，分别生成 NaCl 和 CaCl₂。", "水溶液中的 Na₂CO₃ 在净离子方程式中写作 CO₃²⁻（Na⁺ 为旁观离子）；CaCO₃ 难溶，要写化学式，生成的 Ca²⁺ 留在离子方程式中。"],
      ["递进题", "石灰水检验", "较难", 7, "向澄清石灰水中持续通入 CO₂：先出现白色浑浊，继续通入后浑浊又逐渐消失。请写出前一步反应的化学方程式，并解释继续通入 CO₂ 后沉淀溶解的原因。", "串联两个反应，进入最近发展区。",
        "CO₂ + Ca(OH)₂ → CaCO₃↓ + H₂O；CO₂ 过量时，CaCO₃ + CO₂ + H₂O → Ca(HCO₃)₂（水溶液），沉淀逐渐溶解。", "第一次浑浊来自难溶的 CaCO₃；继续通入 CO₂，钙转为可溶的 Ca²⁺，碳酸根相应转化为 HCO₃⁻。"],
      ["补缺题", "离子拆分", "基础", 4, "写 CaCO₃ 与盐酸反应的离子方程式时，需要先判断哪些物质要拆成离子。请判断 CaCO₃、HCl、CaCl₂ 在离子方程式中是否拆分，并分别说明理由。", "按溶解性和电离情况判断化学式能否拆分。",
        "CaCO₃ 不拆；盐酸中的 HCl 拆为 H⁺、Cl⁻；水溶液中的 CaCl₂ 拆为 Ca²⁺、2Cl⁻。", "CaCO₃ 是难溶固体，HCl 和 CaCl₂ 在水溶液中是强电解质；消去旁观 Cl⁻ 后得 CaCO₃ + 2H⁺ → Ca²⁺ + CO₂↑ + H₂O。"],
      ["对照题", "反应类型", "中等", 5, "实验室常用 CaCO₃ 与稀盐酸反应制取 CO₂。请判断该反应是否属于氧化还原反应，并逐一说明各元素化合价在反应前后的变化。", "氧化还原与非氧化还原的辨别是高频考点。",
        "不是氧化还原反应，反应前后所有元素的化合价均不变。", "碳从 CaCO₃ 进入 CO₂，保持 +4 价；Ca 为 +2，H 为 +1，O 为 −2，Cl 为 −1，均保持原价态。"]
    ],
    mno4_oxalate: [
      ["变式题", "换还原剂", "中等", 6, "用酸性 KMnO₄ 溶液滴定 Na₂SO₃ 溶液时，紫红色逐渐褪去。请写出该反应的净离子方程式并配平，标明被氧化、被还原的微粒。", "换还原剂检验你能否独立判定 S 的价态变化与电子数，而不只会套草酸。",
        "2MnO₄⁻ + 5SO₃²⁻ + 6H⁺ → 2Mn²⁺ + 5SO₄²⁻ + 3H₂O。", "每个 Mn 从 +7 降至 +2 得 5 个电子；每个 S 从 +4 升至 +6 失 2 个电子，按 2∶5 配平。"],
      ["递进题", "滴定计算", "较难", 9, "取 25.00 mL 草酸溶液，用硫酸酸化后以 0.020 mol/L KMnO₄ 标准溶液滴定，达终点时消耗 KMnO₄ 溶液 20.00 mL。求该草酸溶液的物质的量浓度。", "从配平系数推进到滴定定量，进入最近发展区。",
        "0.040 mol/L。", "MnO₄⁻ 与 H₂C₂O₄ 的计量比是 2∶5，c(H₂C₂O₄) = (5/2) × 0.020 × 0.02000 ÷ 0.02500 mol/L。"],
      ["补缺题", "草酸价态", "基础", 4, "草酸（H₂C₂O₄）是二元弱酸，常被用作还原剂。请标出其中 H、C、O 三种元素的化合价，并写出求算碳元素化合价的方程。", "草酸中 C 的价态是算转移电子数的前置技能。",
        "H 为 +1 价，C 为 +3 价，O 为 −2 价。", "两个碳在草酸中等价。设 C 的化合价为 x，按中性分子化合价总和为 0，得 2 × (+1) + 2x + 4 × (−2) = 0。"],
      ["对照题", "自催化辨析", "中等", 5, "酸性 KMnO₄ 与草酸反应时，起初褪色很慢，随后明显加快。有同学认为这只是反应放热使温度升高所致。请判断这一解释是否完整，并说明理由。", "区分反应加快的不同因素。",
        "错误；反应生成的 Mn²⁺ 能催化反应，自催化也会使反应加快。", "反应起始时 Mn²⁺ 少，随反应进行逐渐积累；可在相同温度下比较起初加与不加少量 Mn²⁺ 时的反应快慢。"]
    ],
    cr2o7_oxalate: [
      ["变式题", "换还原剂", "中等", 6, "用酸性 K₂Cr₂O₇ 溶液氧化 Na₂SO₃ 溶液时，橙色逐渐变为绿色。请写出该反应的净离子方程式并配平。", "换还原剂检验你是否处理好了 Cr₂O₇²⁻ 中两个 Cr 的电子数。",
        "Cr₂O₇²⁻ + 3SO₃²⁻ + 8H⁺ → 2Cr³⁺ + 3SO₄²⁻ + 4H₂O。", "一个 Cr₂O₇²⁻ 含两个从 +6 降到 +3 的 Cr，共得 6 个电子；三个 SO₃²⁻ 中的 S 各失 2 个电子。"],
      ["递进题", "滴定计算", "较难", 9, "取 20.00 mL 草酸溶液，在酸性条件下用 0.0500 mol/L K₂Cr₂O₇ 溶液滴定，恰好消耗 12.00 mL。设 Cr₂O₇²⁻ 只被还原为 Cr³⁺、草酸只被氧化为 CO₂。求该草酸溶液的物质的量浓度。", "结合反应的配平比例做定量，进入最近发展区。",
        "0.0900 mol/L。", "Cr₂O₇²⁻ 每 mol 得 6 mol 电子，草酸每 mol 失 2 mol 电子，计量比为 1∶3；c(草酸) = 3 × 0.0500 × 0.01200 ÷ 0.02000 mol/L。"],
      ["补缺题", "Cr 价态与电子数", "基础", 5, "重铬酸钾在酸性条件下是强氧化剂。请计算 Cr₂O₇²⁻ 中铬元素的化合价，并说明 1 mol Cr₂O₇²⁻ 全部被还原为 Cr³⁺ 时共得到多少摩尔电子。", "多原子价态漏乘是重铬酸根配平的最常见错误来源。",
        "Cr 为 +6 价；1 mol Cr₂O₇²⁻ 得 6 mol 电子。", "2x + 7 × (−2) = −2，所以 x = +6。每个 Cr 得 3 个电子，两个 Cr 共得 6 个电子。"],
      ["对照题", "产物价态", "中等", 5, "酸性 K₂Cr₂O₇ 与草酸反应时，溶液由橙色变为绿色。有同学据此认为还原产物是 Cr²⁺。请判断这一说法是否正确，并解释溶液颜色变化的原因。", "还原产物价态与颜色变化直接对应，是实验题考点。",
        "错误；产物是 Cr³⁺。橙色的 Cr₂O₇²⁻ 被消耗，反应溶液因 Cr(III) 物种而呈绿色。", "这里绿色对应具体反应介质中的 Cr(III) 物种；Cr(III) 溶液的颜色还可受配位环境影响。"]
    ],
    cl2_ki: [
      ["变式题", "换卤化物", "中等", 5, "某同学向 KBr 溶液中通入少量氯气，溶液由无色变为橙黄色。请写出该反应的化学方程式，并说明在可比条件下 Br⁻ 与 I⁻ 哪一个更容易被氯气氧化（不比较反应速率）。", "换卤素检验卤素单质活动性顺序的应用。",
        "Cl₂ + 2KBr → 2KCl + Br₂；在可比条件下 I⁻ 比 Br⁻ 更容易被氧化。", "卤素单质的氧化性 Cl₂ > Br₂ > I₂；相应卤离子的还原性 I⁻ > Br⁻ > Cl⁻。"],
      ["递进题", "定量计算", "较难", 7, "将 16.6 g KI 溶于水后通入足量氯气，KI 被完全氧化为 I₂（忽略后续反应）。求生成碘单质的质量（K=39, I=127）。", "从配平推进到定量计算，进入最近发展区。",
        "12.7 g。", "Cl₂ + 2KI → 2KCl + I₂；16.6 g KI 是 0.100 mol，生成 0.0500 mol I₂，质量为 0.0500 × 254 g。"],
      ["补缺题", "价态识别", "基础", 4, "向淀粉碘化钾试纸上滴一滴氯水，试纸先变蓝。请标出 Cl₂、KI、KCl、I₂ 中氯与碘的化合价，并指出该反应中两种元素化合价的升降。", "单质价态为 0 是氧化还原入门的第一课。",
        "Cl₂ 中 Cl 为 0，KI 中 I 为 −1，KCl 中 Cl 为 −1，I₂ 中 I 为 0；Cl 降价，I 升价。", "钾在 KI、KCl 中均为 +1 价；单质的化合价为 0。"],
      ["对照题", "氧化性强弱", "中等", 5, "已知氯气能把碘离子氧化为碘单质。有同学据此推断：'碘单质也能把氯离子氧化成氯气。'请判断这一推断是否正确，并说明依据。", "辨析卤素单质置换反应的方向。",
        "错误；通常条件下 Cl₂ 能把 I⁻ 氧化为 I₂，反向不自发。", "Cl₂ 的氧化性比 I₂ 强，I⁻ 的还原性比 Cl⁻ 强。"]
    ],
    fe_cl2: [
      ["变式题", "换氧化剂", "中等", 5, "铁丝在氯气中燃烧生成棕黄色的烟；把铁粉与硫粉混合共热，则生成黑色固体。请写出铁与硫共热的化学方程式，并比较两种产物中铁元素的化合价。", "比较同一种还原剂与不同氧化剂反应时的产物。",
        "Fe + S → FeS（加热）；FeS 中 Fe 为 +2 价，Fe 在氯气中燃烧生成的 FeCl₃ 中 Fe 为 +3 价。", "在这两个反应条件下，硫使 Fe 被氧化至 +2 价，氯气则使 Fe 被氧化至 +3 价。"],
      ["递进题", "定量与产率", "较难", 8, "将 11.2 g 铁粉在足量氯气中充分燃烧，铁完全转化为 FeCl₃。求生成 FeCl₃ 的质量（Fe=56，Cl=35.5）。", "从配平推进到定量计算，进入最近发展区。",
        "32.5 g（理论质量）。", "2Fe + 3Cl₂ → 2FeCl₃；11.2 g Fe 为 0.200 mol，生成 0.200 mol FeCl₃，质量为 0.200 × 162.5 g。"],
      ["补缺题", "电子转移总数", "基础", 4, "在反应 2Fe + 3Cl₂ → 2FeCl₃ 中，铁与氯气都完全转化为产物。请指出按该最简整数系数反应时转移电子的总数，并说明得、失电子数为什么不能相加。", "电子数=升降幅度×参与变价的原子个数，是本题的核心前置。",
        "按微粒计转移 6 个电子；按物质的量计，2 mol Fe 反应转移 6 mol 电子。", "2 个 Fe 各失 3 个电子；3 个 Cl₂ 共含 6 个 Cl，每个 Cl 得 1 个电子。得、失是同一批电子，不相加。"],
      ["对照题", "现象描述", "中等", 5, "课本描述铁丝在氯气中燃烧的现象时写道'产生棕黄色的烟'。有同学抄成了'棕黄色的雾'。请判断这两种表述哪一种正确，并说明烟与雾的区别。", "准确区分实验现象中的烟和雾。",
        "错误；应描述为产生棕色（棕黄色）的烟，而不是雾。", "烟是悬浮的固体小颗粒，这里主要是 FeCl₃；雾则由小液滴组成。"]
    ],
    na_h2o: [
      ["变式题", "换碱金属", "中等", 5, "把一小块钠投入水中，钠浮在水面并熔成小球；改投入相同大小的钾，反应更剧烈甚至伴有轻微爆鸣。请写出钾与水反应的化学方程式，并解释两者剧烈程度不同的原因。", "换金属检验金属活动性规律能否迁移到碱金属一族。",
        "2K + 2H₂O → 2KOH + H₂↑。相同条件下，钾与水的反应通常比钠更剧烈。", "钾比钠更活泼，更易失去最外层电子；两种反应都生成碱和氢气。"],
      ["递进题", "定量计算", "较难", 8, "将 4.6 g 金属钠投入 95.4 g 水中，钠完全反应（忽略水分蒸发与液体飞溅）。求标准状况下放出 H₂ 的体积，以及所得溶液中 NaOH 的质量分数（Na=23）。", "从定性现象推进到含溶液质量分数的定量计算，进入最近发展区。",
        "H₂ 的体积为 2.24 L；NaOH 的质量分数约为 8.02%。", "0.20 mol Na 生成 0.10 mol H₂（0.20 g）和 0.20 mol NaOH（8.0 g）。H₂ 逸出后溶液为 99.8 g，故质量分数为 8.0 ÷ 99.8 × 100%。"],
      ["补缺题", "现象与原理", "基础", 4, "向盛有滴加酚酞的水的烧杯中投入一小块钠，观察到'浮、熔、游、响、红'五种现象。请分别解释每种现象产生的原因。", "现象解释是实验探究题的入口，也是学生最容易只背不理解的环节。",
        "浮：钠的密度小于水；熔：反应放热、钠的熔点较低，熔成小球；游：不均匀逸出的氢气推动钠球移动；响：反应迅速放出氢气，产生嘶嘶声；红：生成 NaOH，使酚酞显红色。", "反应 2Na + 2H₂O → 2NaOH + H₂↑ 同时解释了产气和生成碱。"],
      ["对照题", "氧化剂归属", "中等", 5, "钠与水反应时，钠熔成小球四处游动，溶液使酚酞变红。有同学认为该反应中钠作氧化剂。请判断这一说法是否正确，并用化合价变化说明理由。", "辨析金属与水反应时的氧化剂和还原剂。",
        "错误；钠是还原剂，水是氧化剂。", "Na 从 0 价升至 +1 价而失电子；水中一部分 H 从 +1 价降至 0 价形成 H₂。"]
    ],
    thermite: [
      ["变式题", "换金属氧化物", "中等", 6, "工业上可用铝热反应冶炼某些高熔点金属。若以 MnO₂ 代替 Fe₂O₃ 与铝粉共热，产物为 Mn 和 Al₂O₃。请写出该反应的化学方程式并配平。", "换氧化物检验铝热反应的配平方法。",
        "4Al + 3MnO₂ → 2Al₂O₃ + 3Mn（高温）。", "Al 由 0 升到 +3，Mn 由 +4 降到 0；4 个 Al 失去的 12 个电子等于 3 个 Mn 得到的电子。"],
      ["递进题", "定量计算", "较难", 8, "8.0 g Fe₂O₃ 与足量铝粉完全反应，理论上可得到多少克铁（Fe=56, O=16）？", "从配平推进到定量计算，进入最近发展区。",
        "5.6 g。", "Fe₂O₃ + 2Al → Al₂O₃ + 2Fe；8.0 g Fe₂O₃ 为 0.050 mol，理论生成 0.10 mol Fe，即 5.6 g。"],
      ["补缺题", "价态与电子", "基础", 4, "铝热反应常用于野外焊接钢轨。请标出 Fe₂O₃、Al₂O₃ 中各元素的化合价，并说明反应中铝与铁各自的电子得失情况及被氧化、被还原的物质。", "标出化合价是判断电子转移的前置。",
        "Fe₂O₃ 中 Fe 为 +3、O 为 −2；Al₂O₃ 中 Al 为 +3、O 为 −2。每个 Al 失 3 个电子，每个 Fe 得 3 个电子。", "Al 单质被氧化进入 Al₂O₃，Fe₂O₃ 中的 Fe 被还原成 Fe 单质；氧一直为 −2 价。"],
      ["对照题", "原理辨析", "中等", 5, "铝热反应可用来焊接钢轨。有同学认为，这仅仅是因为铝的还原性比铁强。请判断这一说法是否完整，并结合反应特点说明理由。", "把现象与原理建立因果联系，避免死记用途。",
        "不完整。铝的还原性较强，使它能从氧化铁中还原出铁；能焊接受益于反应强烈放热并生成熔融铁，填入钢轨接缝后凝固。", "还原性差异解释反应方向，生成高温熔融金属才是焊接应用的直接原因。"]
    ],
    h2s_so2: [
      ["变式题", "配比判断", "中等", 6, "同温同压下，把 H₂S 与 SO₂ 按 1∶1 的体积比充入密闭容器中充分反应。请判断两者能否恰好完全反应；若不能，说明哪种气体有剩余，并写出反应的化学方程式。", "用配平方程式判断反应物的用量与过量情况。",
        "不能；H₂S 为限量反应物，SO₂ 过量。", "2H₂S + SO₂ → 3S↓ + 2H₂O；同温同压下气体体积比等于物质的量之比，完全消耗两者需 2∶1，投入 1∶1 会剩下一半 SO₂。"],
      ["递进题", "气体定量", "较难", 8, "标准状况下 4.48 L H₂S 通入足量 SO₂ 中充分反应，硫元素全部转化为单质硫。求析出硫的质量（S=32）。", "从配平推进到气体摩尔体积的定量计算，进入最近发展区。",
        "9.60 g。", "4.48 ÷ 22.4 = 0.200 mol H₂S；由 2H₂S + SO₂ → 3S↓ + 2H₂O 得 n(S) = 0.300 mol，m = 0.300 × 32 g。"],
      ["补缺题", "硫的价态链", "基础", 4, "整理硫及其化合物的价态—物质对应关系是学习硫元素性质的基本功。请写出硫元素的常见价态（−2、0、+4、+6），并为每种价态各举一种代表物质。", "价态链是判断归中/歧化的基础工具。",
        "−2：H₂S；0：硫单质 S；+4：SO₂；+6：H₂SO₄。", "这些化合物中 H 通常为 +1，O 为 −2；单质中元素的化合价为 0。"],
      ["对照题", "归中与歧化", "中等", 5, "H₂S 与 SO₂ 混合后析出淡黄色固体。有同学认为该反应中 SO₂ 既是氧化剂又是还原剂。请判断这一说法是否正确，并说明理由。", "区分同一元素在不同反应物中的价态变化。",
        "错误；SO₂ 是氧化剂，H₂S 是还原剂，这是一种归中反应。", "SO₂ 中 S 从 +4 降至 0，只得电子；H₂S 中 S 从 −2 升至 0，只失电子。"]
    ],
    no2_h2o: [
      ["变式题", "换吸收液", "中等", 6, "工业上用 NaOH 溶液吸收尾气中的 NO₂（同时生成 NaNO₂ 和 NaNO₃）。请写出该反应的化学方程式，并分析氮元素在该反应中的价态变化。", "换吸收液检验歧化反应在工业尾气处理中的迁移。",
        "2NO₂ + 2NaOH → NaNO₂ + NaNO₃ + H₂O；NO₂ 中 N 的 +4 价分别降至 +3、升至 +5。", "亚硝酸钠中的 N 得 1 个电子，硝酸钠中的 N 失 1 个电子；两者等物质的量生成。"],
      ["递进题", "气体体积计算", "较难", 9, "在无氧条件下把 0.300 mol NO₂ 与足量水充分反应（忽略 NO₂ 的二聚和 NO 在水中的溶解）。求生成 NO 在标准状况下的体积，以及生成 HNO₃ 的物质的量。", "结合配平方程式进行气体体积定量。",
        "NO 的标准状况体积为 2.24 L；生成 0.200 mol HNO₃。", "3NO₂ + H₂O → 2HNO₃ + NO↑；0.300 mol NO₂ 生成 0.100 mol NO 和 0.200 mol HNO₃，NO 的体积为 0.100 × 22.4 L。"],
      ["补缺题", "氮的价态", "基础", 4, "工业尾气中的 NO₂ 可用水或碱液吸收。请标出 NO₂、HNO₃、NO 中氮元素的化合价，并指出 NO₂ 与水反应时氮元素化合价哪些升高、哪些降低。", "辨认价态变化是分析该反应的第一步。",
        "N 在 NO₂ 中为 +4，在 HNO₃ 中为 +5，在 NO 中为 +2；生成 HNO₃ 时 N 升价，生成 NO 时 N 降价。", "设 N 的化合价为 x，按 H 为 +1、O 为 −2 和分子中化合价代数和为 0 求解。"],
      ["对照题", "氧化剂判断", "中等", 5, "把盛满 NO₂ 的试管倒扣在水中，水面上升且气体变为无色。有同学认为该反应中 NO₂ 只作氧化剂。请判断这一说法是否正确，并分析氮元素价态的变化。", "根据价态变化判断同一物质的两种角色。",
        "错误；NO₂ 既作氧化剂，又作还原剂，是歧化反应。", "生成 NO 的那部分 NO₂ 被还原，是氧化剂；生成 HNO₃ 的那部分 NO₂ 被氧化，是还原剂。"]
    ],
    na2o2_h2o: [
      ["变式题", "换反应物", "中等", 6, "潜水艇和呼吸面具中用 Na₂O₂ 作供氧剂，它与人呼出的 CO₂ 反应生成 O₂。请写出该反应的化学方程式，并说明它为什么能持续供氧。", "换反应物并联结真实用途，检验对过氧根性质的整体把握。",
        "2Na₂O₂ + 2CO₂ → 2Na₂CO₃ + O₂↑。Na₂O₂ 能消耗 CO₂，同时释放 O₂，可以补充氧气。", "方程式表明每反应 2 mol Na₂O₂，可释放 1 mol O₂。"],
      ["递进题", "定量与增重", "较难", 9, "7.8 g Na₂O₂ 与足量水完全反应，求标准状况下 O₂ 的体积；若 O₂ 全部逸出且无其他质量损失，求所得溶液比原有水增重多少（Na=23, O=16）。", "从配平推进到定量与质量差分析，进入最近发展区。",
        "O₂ 体积为 1.12 L，溶液比原有水增重 6.2 g。", "2Na₂O₂ + 2H₂O → 4NaOH + O₂↑；7.8 g Na₂O₂ 为 0.10 mol，生成 0.050 mol O₂（1.6 g）。因此溶液质量增加 7.8 − 1.6 = 6.2 g。"],
      ["补缺题", "过氧根价态", "基础", 4, "Na₂O₂ 与 Na₂O 都由钠和氧组成，但前者能与水反应放出氧气。请计算 Na₂O₂ 中氧元素的化合价，与 Na₂O 中氧的化合价比较，并说明'过氧根'的含义。", "比较过氧化物和普通氧化物的价态归属。",
        "Na₂O₂ 中 O 为 −1 价，Na₂O 中 O 为 −2 价；过氧根 O₂²⁻ 含一个 O—O 单键，总电荷是 −2。", "两种物质的 Na 都为 +1 价。在 Na₂O₂ 中 −2 由两个等价的 O 分担；Na₂O 中则由一个 O 承担。"],
      ["对照题", "漂白原理", "中等", 5, "向滴有酚酞的水中加入少量 Na₂O₂，溶液先变红、随后红色褪去（不考虑酚酞在极强碱中自身的褪色）。有同学认为褪色是因为溶液呈碱性。请判断这一解释是否正确，并说明真正使红色褪去的原因（不考虑酚酞在极强碱中自身的褪色）。", "区分指示剂显色与氧化漂白。",
        "错误；通常的碱性条件使酚酞显红色，而后续褪色可由过氧化物的氧化性引起。", "Na₂O₂ 与水反应生成 NaOH，使溶液先变红；在题设条件下，过氧化物氧化了指示剂的发色结构，导致褪色。"]
    ],
    mno4_so3: [
      ["变式题", "换还原剂", "中等", 6, "向酸性 KMnO₄ 溶液中加入 KI 溶液，紫红色褪去并有 I₂ 生成（忽略 I₂ 与 I⁻ 的缔合）。请写出该反应的净离子方程式并配平。", "换还原剂检验你能否沿用'升降配平—电子守恒'的通用方法。",
        "2MnO₄⁻ + 10I⁻ + 16H⁺ → 2Mn²⁺ + 5I₂ + 8H₂O。", "每个 Mn 得 5 个电子，每个 I⁻ 失 1 个电子，10 个 I⁻ 对应 2 个 MnO₄⁻；按酸性半反应配平 H 和 O。"],
      ["递进题", "滴定计算", "较难", 9, "取 20.00 mL Na₂SO₃ 溶液，用硫酸酸化后用 0.0100 mol/L KMnO₄ 溶液滴定，恰好消耗 16.00 mL。忽略 SO₂ 逸出与空气氧化，求该 Na₂SO₃ 溶液的物质的量浓度。", "结合配平比例做滴定定量，进入最近发展区。",
        "0.0200 mol/L。", "MnO₄⁻ 与 SO₃²⁻ 按 2∶5 反应。n(Na₂SO₃) = (5/2) × 0.0100 × 0.01600 = 0.000400 mol，再除以 0.02000 L。"],
      ["补缺题", "硫的价态", "基础", 4, "在酸性 KMnO₄ 滴定 Na₂SO₃ 的反应中，SO₃²⁻ 最终全部转化为 SO₄²⁻。请比较两种离子中硫元素的化合价，并说明每个 SO₃²⁻ 被氧化时失去几个电子。", "用硫的价态变化判断电子转移数。",
        "SO₃²⁻ 中 S 为 +4 价，SO₄²⁻ 中 S 为 +6 价；每个 SO₃²⁻ 转化时失去 2 个电子。", "两种离子中 O 均为 −2，离子电荷均为 −2；由此求得 S 的化合价升高 2。"],
      ["对照题", "终点判断", "中等", 5, "用酸性 KMnO₄ 标准溶液滴定还原性物质时，终点判断依靠高锰酸钾自身的颜色。请判断'滴入最后半滴 KMnO₄ 后，摇匀的溶液呈浅粉红色且半分钟内不褪去，即为滴定终点'这一表述是否正确，并说明为什么这里不需要另加指示剂。", "理解高锰酸钾自身作指示剂时的终点现象。",
        "正确（适用于样液颜色不干扰观察的情形）。", "被滴定物质已近于完全反应后，极少量过量的 MnO₄⁻ 不再被立即消耗，使溶液保持浅粉红色；浅粉红维持约 30 s 是该法的操作终点。"]
    ]
  };
  // Stable IDs use the reaction ID and question kind, independent of list order or wording.
  var PRACTICE_SUFFIXES = { "变式题": "variant", "递进题": "progression", "补缺题": "remedial", "对照题": "contrast" };
  var PRACTICE_BY_ID = Object.create(null);
  REACTIONS.forEach(function (reaction) {
    (GENERIC_BY_REACTION[reaction.id] || []).forEach(function (t) {
      var id = "local-" + reaction.id + "-" + PRACTICE_SUFFIXES[t[0]];
      PRACTICE_BY_ID[id] = {
        id: id, kind: t[0], title: t[1], question: t[4], difficulty: t[2], time_minutes: t[3],
        knowledge_points: (reaction.knowledge || []).slice(), why: t[5], answer: t[6], explanation: t[7], source: "题库"
      };
    });
  });
  function getPracticeQuestion(id) {
    if (typeof id !== "string" || !PRACTICE_BY_ID[id]) return null;
    return clone(PRACTICE_BY_ID[id]);
  }
  function recommend(p, diag) {
    if (!p || !p.reaction || !p.reaction.id) return [];
    var r = p.reaction, tpls = GENERIC_BY_REACTION[r.id], weak = (diag && diag.weak_points) || [];
    if (!Array.isArray(tpls)) return [];
    // tpls 本身已经是设计好的递进顺序，不需要再排。
    return tpls.map(function (t) {
      var item = getPracticeQuestion("local-" + r.id + "-" + PRACTICE_SUFFIXES[t[0]]);
      item.knowledge_points = (r.knowledge || []).slice();
      if (weak.length && (item.kind === "补缺题" || item.kind === "对照题")) {
        item.why = "你在【" + weak[0] + "】上暴露了薄弱点。" + item.why;
      }
      return item;
    });
  }

  window.HWCore = {
    esc: esc, safeJson: safeJson, num: num, round: round, gcd: gcd, lcm: lcm, clone: clone,
    parseFormula: parseFormula, parseCharge: parseCharge, speciesCounts: speciesCounts,
    verifyEquationBalanced: verifyEquationBalanced, verifyRedox: verifyRedox,
    parse: parse, matchReaction: matchReaction, REACTIONS: REACTIONS,
    diagnose: diagnose, recommend: recommend, getPracticeQuestion: getPracticeQuestion
  };
})();
