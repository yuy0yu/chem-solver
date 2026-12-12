/* scene3d.js —— 化学三维场景构建器（化学专用版 · 拆解再组合动画）
 * 把验真后的 payload 转成 Canvas 3D 场景：
 *   - 按配平系数展开分子，反应物原子与生成物原子按元素一一配对（原子守恒）
 *   - 动画数据 scene.animation 描述「拆解 → 飞散 → 重排 → 组合」全过程
 *     原子全程不透明，仅位置移动；化学键用几何收缩/伸长表现断裂与形成。
 */
(function () {
  "use strict";
  var FOCAL = 560, PITCH = -0.42, FILL_X = 0.88, FILL_Y = 0.80;
  var BASE_YAW = -0.35, SWING = 0.35, YAW_SAMPLES = 36;

  // 低饱和中性色：不同元素靠明度与轻微冷暖/色相差区分，保持克制不跳色
  var CPK = {
    H: "#e4e7e5", C: "#3a403e", N: "#6b7c86", O: "#9c8a86", F: "#9aa89b", Cl: "#8a9c90",
    Mn: "#8d8291", Fe: "#a08d7e", Zn: "#868e8b", S: "#b0a58c", P: "#9a8d82", Na: "#94909e",
    Cu: "#9d8672", Mg: "#8b9b8f", Cr: "#a39880", Ca: "#b0b4b1"
  };
  var ATOM_R = { H: 0.32, C: 0.52, N: 0.52, O: 0.50, F: 0.46, Cl: 0.58, Mn: 0.70, Fe: 0.68, Zn: 0.70, S: 0.62, P: 0.62, Na: 0.66, Cu: 0.66, Mg: 0.66, Cr: 0.70, Ca: 0.72 };
  // 可视半径区间。旧值 0.38/0.56 让球直径只有画布宽的 2%~3%（实测球仅 8~14 CSS px），
  // 球棍模型退化成"细棍 + 小点"。这里放大到 0.55/0.78。
  // 上限受分子内最近原子间距约束（见 belowRadiusNote），Cr₂O₇ 的 Cr–Cr 1.8、
  // MnO₄⁻ 的 Mn–O 1.63 均满足 2·r_max = 1.56 < 间距，不会连成一坨。
  var R_MIN = 0.55, R_MAX = 0.78;
  var R_LO = Math.min.apply(null, Object.keys(ATOM_R).map(function (k) { return ATOM_R[k]; }));
  var R_HI = Math.max.apply(null, Object.keys(ATOM_R).map(function (k) { return ATOM_R[k]; }));

  function element(spec) { var m = /^([A-Z][a-z]?)/.exec(String(spec).replace(/₀/g, "0")); return m ? m[1] : String(spec).slice(0, 1); }
  function color(spec) { return CPK[element(spec)] || "#8d9290"; }
  function vizRadius(el) {
    var r = ATOM_R[el] || 0.55;
    if (R_HI <= R_LO) return 0.46;
    return R_MIN + ((r - R_LO) / (R_HI - R_LO)) * (R_MAX - R_MIN);
  }
  function radius(spec) { return vizRadius(element(spec)); }
  function clean(spec) {
    var s = String(spec), map = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "⁺": "+", "⁻": "-" };
    s = s.replace(/[₀₁₂₃₄₅₆₇₈₉⁺⁻]/g, function (c) { return map[c] || c; }).trim();
    s = s.replace(/^\d+/, "");
    if (s.indexOf("^") >= 0) return s.split("^").slice(0, -1).join("^");
    var m = /(\d*)([+-])$/.exec(s);
    if (!m) return s;
    var digits = m[1], digitStart = m.index;
    if (digits.length >= 2) return s.slice(0, digitStart) + digits.slice(0, -1);
    if (digits.length === 1) {
      var body = s.slice(0, digitStart);
      return (body.match(/[A-Z]/g) || []).length > 1 ? s : body;
    }
    return s.slice(0, digitStart);
  }
  function atoms(spec) {
    var counts = window.HWCore.parseFormula(spec), out = [];
    Object.keys(counts).forEach(function (el) {
      for (var i = 0; i < counts[el]; i++) out.push(el);
    });
    return out;
  }

  // 常见分子的三维几何（球棍）；陌生分子用球面均匀分布近似
  var GEOM = {
    H2: [["H", -0.37, 0, 0], ["H", 0.37, 0, 0]],
    O2: [["O", -0.605, 0, 0], ["O", 0.605, 0, 0]],
    N2: [["N", -0.55, 0, 0], ["N", 0.55, 0, 0]],
    H2O: [["O", 0, 0, 0], ["H", -0.766, 0.580, 0], ["H", 0.766, 0.580, 0]],
    CO2: [["C", 0, 0, 0], ["O", -1.16, 0, 0], ["O", 1.16, 0, 0]],
    NO2: [["N", 0, 0, 0], ["O", -1.0, 0.75, 0], ["O", 1.0, 0.75, 0]],
    MnO4: [["Mn", 0, 0, 0]].concat([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(function (v) {
      return ["O", 1.63 * v[0] / 1.732, 1.63 * v[1] / 1.732, 1.63 * v[2] / 1.732];
    })),
    Cr2O7: [["Cr", -0.9, 0, 0], ["Cr", 0.9, 0, 0], ["O", 0, 0.1, 0], ["O", -2.0, 0.4, 0], ["O", -0.5, 0.8, 0.7], ["O", -0.5, 0.8, -0.7], ["O", 0.5, -0.8, 0.7], ["O", 0.5, -0.8, -0.7], ["O", 2.0, 0.4, 0]],
    H2O2: [["O", -0.74, 0, 0], ["O", 0.74, 0, 0], ["H", -1.0, 0.9, 0], ["H", 1.0, -0.9, 0]],
    CaCO3: [["C", 0, 0, 0], ["O", -1.1, 0, 0], ["O", 1.1, 0, 0], ["O", 0, 1.05, 0], ["Ca", 0, -1.6, 0]],
    CO3: [["C", 0, 0, 0], ["O", -1.1, 0, 0], ["O", 1.1, 0, 0], ["O", 0, 1.05, 0]],
    NO3: [["N", 0, 0, 0], ["O", -1.1, 0, 0], ["O", 1.1, 0, 0], ["O", 0, 1.05, 0]],
    HCl: [["H", -0.65, 0, 0], ["Cl", 0.65, 0, 0]],
    CaCl2: [["Ca", 0, 0, 0], ["Cl", -1.9, 0, 0], ["Cl", 1.9, 0, 0]]
  };
  function fibSphere(m) {
    var pts = [];
    for (var i = 0; i < m; i++) {
      var y = 1 - (i + 0.5) / m * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), phi = i * 2.399963;
      pts.push([Math.cos(phi) * r, y, Math.sin(phi) * r]);
    }
    return pts;
  }
  // 球棍模型里球和键会互相吞掉：H₂ 的键长只有 0.74，而两个 H 球半径各 0.55，
  // 两球深深插进对方体内，中间那根"H—H"整根不可见 —— 学生看到的是两个黏在一起的球，
  // 既看不出成键，也点不中键。这里按"分子内最近邻间距"给球半径封顶：
  // 球最多占间距的 42%，相邻两球之间永远露出一段键。
  var BOND_GAP = 0.42;

  // 返回 {spheres, sticks}；spheres 带分子内索引 mi，sticks 带 ai/bi（原子在分子内的索引）
  function molecule(spec, cx, cy, cz, scale, group) {
    scale = scale == null ? 1 : scale;
    var spheres = [], sticks = [], keyFull = clean(spec);
    var geom = GEOM[keyFull];
    if (!geom) {
      var ats = atoms(spec), el0 = ats[0];
      if (ats.length === 1) geom = [[el0, 0, 0, 0]];
      else {
        geom = [[el0, 0, 0, 0]];
        fibSphere(Math.max(1, ats.length - 1)).forEach(function (p, i) { geom.push([ats[i + 1], p[0] * 0.95, p[1] * 0.95, p[2] * 0.95]); });
      }
    }
    // 每个原子到自己最近邻的距离，用它给球半径封顶（单原子分子没有约束）
    var near = geom.map(function (a, i) {
      var best = Infinity;
      for (var j = 0; j < geom.length; j++) {
        if (j === i) continue;
        var dx = a[1] - geom[j][1], dy = a[2] - geom[j][2], dz = a[3] - geom[j][3];
        var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < best) best = d;
      }
      return best;
    });
    geom.forEach(function (g, gi) {
      var r0 = radius(g[0]);
      if (near[gi] < Infinity) r0 = Math.min(r0, near[gi] * BOND_GAP);
      spheres.push({ x: cx + g[1] * scale, y: cy + g[2] * scale, z: cz + g[3] * scale,
        r: r0 * scale, color: CPK[g[0]] || "#8a94a6", label: g[0], group: group || 0, mi: gi });
    });
    if (geom.length > 1) {
      var h = geom[0];
      geom.slice(1).forEach(function (g, k) {
        sticks.push({ a: [cx + h[1] * scale, cy + h[2] * scale, cz + h[3] * scale],
          b: [cx + g[1] * scale, cy + g[2] * scale, cz + g[3] * scale],
          color: "#b8c0cc", ca: CPK[h[0]] || "#8a94a6", cb: CPK[g[0]] || "#8a94a6",
          r: 0.075 * scale, group: group || 0, bond: true, ai: 0, bi: k + 1 });
      });
    }
    return { spheres: spheres, sticks: sticks };
  }

  // ---------- 通用取景工具 ----------
  function allPoints(scene) {
    var pts = [];
    (scene.spheres || []).forEach(function (s) {
      var r = s.r || 0, x = s.x, y = s.y, z = s.z;
      [-r, r].forEach(function (dx) { [-r, r].forEach(function (dy) { [-r, r].forEach(function (dz) { pts.push([x + dx, y + dy, z + dz]); }); }); });
    });
    (scene.labels || []).forEach(function (l) { pts.push([l.x, l.y, l.z]); });
    (scene.sticks || []).forEach(function (s) { pts.push(s.a); pts.push(s.b); });
    (scene.polylines || []).forEach(function (s) { (s.pts || []).forEach(function (p) { pts.push(p); }); });
    return pts;
  }
  function project(p, center, dist, yaw, persp) {
    persp = persp == null ? 1 : persp;
    var px = p[0] - center[0], py = p[1] - center[1], pz = p[2] - center[2];
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy, y1 = py;
    var y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
    var zcam = Math.max(dist - z2 * persp, 1), f = FOCAL / zcam;
    return [x1 * f, -y2 * f];
  }
  function extent(rel, dist, yawFrom, yawTo, samples, persp) {
    if (yawFrom == null) yawFrom = BASE_YAW - SWING;
    if (yawTo == null) yawTo = BASE_YAW + SWING;
    var n = samples || Math.max(8, YAW_SAMPLES), wx = 0, wy = 0;
    for (var k = 0; k <= n; k++) {
      var yaw = yawFrom + (yawTo - yawFrom) * k / n;
      rel.forEach(function (p) {
        var q = project(p, [0, 0, 0], dist, yaw, persp);
        wx = Math.max(wx, Math.abs(q[0])); wy = Math.max(wy, Math.abs(q[1]));
      });
    }
    return [wx, wy];
  }
  function autofit(scene, base, nominal, yawCenter, yawSwing, persp) {
    base = base || 16; nominal = nominal || [1240, 780];
    var yc = yawCenter == null ? BASE_YAW : yawCenter, ysw = yawSwing == null ? SWING : yawSwing;
    persp = persp == null ? 1 : persp;
    var pts = allPoints(scene);
    if (!pts.length) { scene.dist = base; return scene; }
    var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; }), zs = pts.map(function (p) { return p[2]; });
    var cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
    var cy = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2;
    var cz = (Math.min.apply(null, zs) + Math.max.apply(null, zs)) / 2;
    var rel = pts.map(function (p) { return [p[0] - cx, p[1] - cy, p[2] - cz]; });
    var radius = Math.max.apply(null, rel.map(function (p) { return Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]); }).concat([1]));
    var tx = FILL_X * nominal[0] / 2, ty = FILL_Y * nominal[1] / 2;
    function ok(d) { var e = extent(rel, d, yc - ysw, yc + ysw, null, persp); return e[0] <= tx && e[1] <= ty; }
    var lo = radius * 1.05, hi = radius * 80 + 400;
    for (var i = 0; i < 56; i++) { var mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
    scene.dist = Math.round(Math.max(6, hi) * 100) / 100;
    scene.center = [Math.round(cx * 1000) / 1000, Math.round(cy * 1000) / 1000, Math.round(cz * 1000) / 1000];
    scene.radius = Math.round(radius * 1000) / 1000;
    scene.baseYaw = yc; scene.swing = ysw; scene.persp = persp;
    return scene;
  }

  // ---------------- 化学场景：拆解再组合 ----------------
  // ①-⑮ 之后补 ⑯-㉟。旧版只到 ⑮，24 个分子的场景里 9 个编号退化成 "(16)"~"(24)"，
  // 既不是圈号也和小字号的其它标注混在一起。
  var CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮" +
                "⑯⑰⑱⑲⑳⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿" +
                "㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟";
  function mark(n) { return n < CIRCLED.length ? CIRCLED[n] : "(" + (n + 1) + ")"; }

  // opts 可选：{ w, h } 目标画布尺寸估算值，用来决定横排/竖排并给出 autofit 的真实基准。
  // 缺省时按竖排处理（真实三维页 iframe 是 812×909~1063，竖版远多于横版）。
  function chemScene(payload, opts) {
    opts = opts || {};
    var oW = (opts.w > 0 ? opts.w : 0) || 1240, oH = (opts.h > 0 ? opts.h : 0) || 780;
    var targetAspect = oW / oH;
    var vertical = targetAspect < 2.2;   // 画布不够宽就走竖排
    var reactants = payload.reactants || [], products = payload.products || [], coeff = payload.coefficients || {};
    function coef(sp) { var v = parseInt(coeff[sp], 10); return isFinite(v) ? Math.max(1, v) : 1; }
    function halfWidth(spec) {
      var mol = molecule(spec, 0, 0, 0, 1, 0), best = 0;
      mol.spheres.forEach(function (a) { best = Math.max(best, Math.sqrt(a.x * a.x + a.y * a.y) + a.r); });
      return best || 0.6;
    }
    function expand(species) {
      var out = [];
      species.forEach(function (sp) { var c = coef(sp); for (var k = 0; k < c; k++) out.push(sp); });
      return out;
    }
    // 分子间距。半径放大后球本身提供了视觉分隔，间距可同步收紧。
    var GAP_X = 1.5, GAP_Y = 1.3;
    // 布局分子中心，返回 [{spec, cx, cy, mol}]（mol 带 mi/ai/bi 索引）
    // maxCols 控制每行最多几个分子：横排时 3 列最省宽度，竖排时必须能压到 1~2 列，
    // 否则「反应物块 + 生成物块」各自横铺一排，整幅内容仍然是又宽又扁的横条，
    // 塞进竖画布只能宽受限，纵向填充率只剩 2%~10%（实测生成物阶段 2%）。
    function layoutMolecules(list, xCenter, yCenter, maxCols) {
      var lim = maxCols > 0 ? maxCols : 3;
      var hw = list.map(halfWidth), cols = Math.min(lim, Math.max(1, list.length)), rows = [], i;
      for (i = 0; i < list.length; i += cols) rows.push(list.slice(i, Math.min(i + cols, list.length)).map(function (_, k) { return i + k; }));
      var rowW = rows.map(function (r) { return r.reduce(function (a, idx) { return a + 2 * hw[idx]; }, 0) + GAP_X * (r.length - 1); });
      var rowH = rows.map(function (r) { return Math.max.apply(null, r.map(function (idx) { return 2 * hw[idx]; })); });
      var blockW = Math.max.apply(null, rowW.concat([0]));
      var blockH = rowH.reduce(function (a, b) { return a + b; }, 0) + GAP_Y * (rows.length - 1);
      var top = yCenter + blockH / 2, rhiSum = 0, out = [];
      rows.forEach(function (r, ri) {
        var x = xCenter - rowW[ri] / 2, cy = top - rowH[ri] / 2 - rhiSum - GAP_Y * ri;
        r.forEach(function (idx) {
          var cx = x + hw[idx];
          out.push({ spec: list[idx], cx: cx, cy: cy, mol: molecule(list[idx], cx, cy, 0, 1, 0) });
          x += 2 * hw[idx] + GAP_X;
        });
        rhiSum += rowH[ri];
      });
      return { items: out, blockW: blockW, blockH: blockH };
    }

    var rList = expand(reactants), pList = expand(products);
    var rLayout, pLayout;
    var arrowLen, gap, rCenterX, pCenterX, rCenterY, pCenterY, xL;
    if (vertical) {
      // 竖排：反应物在上、生成物在下，中间一段竖直箭头。
      // 但「竖排」只解决了两块之间的上下关系，每块内部若仍按 3 列横铺，
      // 整幅内容依旧是又宽又扁的横条（实测生成物阶段纵向填充率只有 2%）。
      // 列数按「两块各自的宽高比」挑，而不是按二者合起来的宽高比：
      // 动画在同一时刻只有一块是满的（mt=0 全是反应物、mt=1 全是生成物），
      // 拿合并后的外框去贴合画布，等于用一个永远填不满的框去定取景。
      arrowLen = 2.4; gap = 1.2;
      var bestCols = 1, bestScore = Infinity, bestR = null, bestP = null;
      for (var nc = 1; nc <= 3; nc++) {
        var rT = layoutMolecules(rList, 0, 0, nc), pT = layoutMolecules(pList, 0, 0, nc);
        var eR = Math.abs(Math.log((rT.blockW / Math.max(0.01, rT.blockH)) / targetAspect));
        var eP = Math.abs(Math.log((pT.blockW / Math.max(0.01, pT.blockH)) / targetAspect));
        var sc = Math.max(eR, eP);
        if (sc < bestScore) { bestScore = sc; bestCols = nc; bestR = rT; bestP = pT; }
      }
      rLayout = bestR; pLayout = bestP;
      var totalH = rLayout.blockH + gap + arrowLen + gap + pLayout.blockH;
      var topY = totalH / 2;
      rCenterY = topY - rLayout.blockH / 2;
      pCenterY = -topY + pLayout.blockH / 2;
      rCenterX = 0; pCenterX = 0;
      rLayout = layoutMolecules(rList, rCenterX, rCenterY, bestCols);
      pLayout = layoutMolecules(pList, pCenterX, pCenterY, bestCols);
      xL = -Math.max(rLayout.blockW, pLayout.blockW) / 2;
    } else {
      // 横排：反应物在左、箭头、生成物在右（原有行为）。
      // 箭头段 + 两侧留白原本是 6.4 + 3.0×2 = 12.4 世界单位，占整幅内容宽度 33%~49%，
      // 是"内容永远宽受限"的主因。压缩到 2.6 + 1.1×2 = 4.8。
      arrowLen = 2.6; gap = 1.1;
      var totalW = rLayout.blockW + gap + arrowLen + gap + pLayout.blockW;
      xL = -totalW / 2;
      rCenterX = xL + rLayout.blockW / 2;
      pCenterX = xL + rLayout.blockW + gap + arrowLen + gap + pLayout.blockW / 2;
      rLayout = layoutMolecules(rList, rCenterX, 0);
      pLayout = layoutMolecules(pList, pCenterX, 0);
      rCenterY = 0; pCenterY = 0;
    }

    // 收集反应物原子（作为统一原子列表的基准）
    // 同时记录"每个分子 item 占了哪些原子下标"，供标签绑定用。
    var atoms = [], reactBonds = [], rItemAtoms = [];
    rLayout.items.forEach(function (item) {
      var base = atoms.length, idxs = [];
      item.mol.spheres.forEach(function (s) {
        idxs.push(atoms.length);
        atoms.push({ el: s.label, color: s.color, r: s.r, start: [s.x, s.y, s.z], end: null, pool: null });
      });
      item.mol.sticks.forEach(function (st) { reactBonds.push([base + st.ai, base + st.bi]); });
      rItemAtoms.push(idxs);
    });
    // 收集生成物原子到临时列表
    var pAtoms = [], prodBonds = [], pItemAtoms = [];
    pLayout.items.forEach(function (item) {
      var base = pAtoms.length, idxs = [];
      item.mol.spheres.forEach(function (s) {
        idxs.push(pAtoms.length);
        pAtoms.push({ el: s.label, color: s.color, r: s.r, end: [s.x, s.y, s.z] });
      });
      item.mol.sticks.forEach(function (st) { prodBonds.push([base + st.ai, base + st.bi]); });
      pItemAtoms.push(idxs);
    });
    // 按元素一一配对（配平保证两侧同元素原子数相等）
    var byEl = {}, pByEl = {};
    var pAtomToAtom = [];          // 生成物原子下标 -> 统一原子下标（配对结果）
    atoms.forEach(function (a, i) { (byEl[a.el] = byEl[a.el] || []).push(i); });
    pAtoms.forEach(function (p, i) { (pByEl[p.el] = pByEl[p.el] || []).push(i); });
    Object.keys(byEl).forEach(function (el) {
      var ri = byEl[el], pi = pByEl[el] || [];
      ri.forEach(function (atomIdx, k) {
        var pIdx = pi[k % pi.length], p = pAtoms[pIdx];
        if (p) {
          atoms[atomIdx].end = p.end; atoms[atomIdx].color = p.color || atoms[atomIdx].color;
          // 半径也要跟着生成物侧走：否则 H₂ 这类"两侧分子几何不同"的物种，
          // 一直沿用反应物侧（单个 H⁺ 没有近邻约束，半径 0.55）的球径，
          // 到生成物阶段两颗 H 球仍比 H—H 键还大，键被整个吞掉。
          // 记成 rEnd 而不是直接改 r：反应物阶段仍用原半径，靠 engine3d 在
          // 重组段（0.60→0.78）里平滑过渡，原子不会飞到一半突然缩小。
          if (p.r && Math.abs(p.r - atoms[atomIdx].r) > 1e-6) atoms[atomIdx].rEnd = p.r;
          pAtomToAtom[pIdx] = atomIdx;
        }
      });
    });
    // 中间自由池位置：按元素分层，散布在画面中部（拆解后原子短暂自由存在）
    var els = Object.keys(byEl);
    atoms.forEach(function (a, i) {
      if (!a.end) a.end = a.start.slice();
      var elIdx = els.indexOf(a.el), rank = byEl[a.el].indexOf(i), cnt = byEl[a.el].length;
      var py = (rank - (cnt - 1) / 2) * 1.15;
      var px = -2.6 + elIdx * 1.7 + Math.sin(i * 2.31) * 0.55;
      var pz = Math.cos(i * 1.73) * 1.6;
      a.pool = [px, py, pz];
    });

    // 阶段标签与电子路径
    // 每个分子一个编号，图例要给出「该物种第一次出现的编号」。
    // 早先统一用 mark(counter - 1)，于是 24 个分子时图例里 6 行全写「(24)」，
    // 学生按图例根本找不到画面上哪堆是 H₂O。
    // 编号按「物种」分配，同物种共用同一号（旧版按分子逐个 counter++，
    // 于是 5 个 Fe²⁺ 拿到 ②③④⑤ 四个不同编号，而图例里只写 ②，学生对不上）。
    var labels = [], speciesMarks = [];
    // 区域标题要绑到整块原子的下标上（见下方 labels.push 的注释）
    var rTitleBind = [], pTitleBind = [];
    rItemAtoms.forEach(function (arr) { arr.forEach(function (i) { rTitleBind.push(i); }); });
    pItemAtoms.forEach(function (arr) {
      arr.forEach(function (pi) { if (pAtomToAtom[pi] != null && pTitleBind.indexOf(pAtomToAtom[pi]) < 0) pTitleBind.push(pAtomToAtom[pi]); });
    });
    var spOrder = [];
    reactants.concat(products).forEach(function (sp) { if (spOrder.indexOf(sp) < 0) spOrder.push(sp); });
    var spMark = {};
    spOrder.forEach(function (sp, i) { spMark[sp] = mark(i); });
    // bind 让编号跟着分子在屏幕上的位置走（引擎按 _atomPos 实时投影），
    // anchor:"top" 表示贴在分子最高那颗球的正上方固定像素偏移处。
    rLayout.items.forEach(function (it, k) {
      labels.push({ x: it.cx, y: it.cy + halfWidth(it.spec) + 1.0, z: 0,
                    text: spMark[it.spec], color: "#232827", size: 15,
                    mark: true, bind: rItemAtoms[k], anchor: "top", fade: "react" });
    });
    pLayout.items.forEach(function (it, k) {
      var bound = [];
      pItemAtoms[k].forEach(function (pi) { if (pAtomToAtom[pi] != null) bound.push(pAtomToAtom[pi]); });
      labels.push({ x: it.cx, y: it.cy + halfWidth(it.spec) + 1.0, z: 0,
                    text: spMark[it.spec], color: "#232827", size: 15,
                    mark: true, bind: bound, anchor: "top", fade: "prod" });
    });
    spOrder.forEach(function (sp) {
      speciesMarks.push({ mark: spMark[sp], formula: sp, coef: String(coef(sp)),
                          side: reactants.indexOf(sp) >= 0 ? "反应物" : "生成物" });
    });
    var marks = speciesMarks;
    // 反应物标题 / 生成物标题 / 电子数标签
    // 三者统一排在内容顶端同一条水平线上（旧版分别是 blockH/2+2.4 与固定的 3.4，
    // 单原子分子 blockH 极小时"反应物"会飞到画布顶上，跟"转移 N 个电子"叠在一起）。
    // 「反应物」「生成物」是"区域"标签，不是"物体"标签 —— 锚点钉在各自 layout 区域
    // 的正中上方（世界坐标静态），靠 fade 在分子飞散后淡出，而不是跟着原子跑。
    var ePath = [];
    if (vertical) {
      // 反应物标题在上、生成物标题在下；箭头竖直，电子沿箭头上下短弧流动。
      // 「反应物」「生成物」用区域标题，但锚点必须绑在自己的那堆原子上：
      // 相机是分阶段取景的，世界坐标写死的标题会被甩到画布外（实测 1440 下
      // 「生成物」锚点 y=476 超出 440 画布、「反应物」y=-367 直接不见）。
      labels.push({ x: 0, y: rCenterY + rLayout.blockH / 2 + 0.9, z: 0, text: "反应物",
                    color: "#333a38", size: 17, fade: "react",
                    bind: rTitleBind, anchor: "top" });
      labels.push({ x: 0, y: pCenterY - pLayout.blockH / 2 - 0.9, z: 0, text: "生成物",
                    color: "#333a38", size: 17, fade: "prod",
                    bind: pTitleBind, anchor: "bottom" });
      var ya0 = rCenterY - rLayout.blockH / 2 - gap - 0.2;
      var ya1 = ya0 - (arrowLen - 0.4);
      // 「转移 N 个电子」放箭头右侧（竖排下箭头两侧都是空白，右侧不压分子）
      labels.push({ x: 2.0, y: (ya0 + ya1) / 2, z: 0,
                    text: "转移 " + (payload.electron_transfer || 0) + " 个电子",
                    color: "#333a38", size: 14, fade: "arrow" });
      for (var i = 0; i <= 20; i++) {
        var t = i / 20;
        // 沿竖直箭头上下流动，x 方向做小幅摆动形成短弧
        ePath.push([Math.sin(t * Math.PI) * 0.55, ya0 + (ya1 - ya0) * t, 0.6]);
      }
    } else {
      var titleY = Math.max(rLayout.blockH, pLayout.blockH) / 2 + 0.9;
      labels.push({ x: rCenterX, y: titleY, z: 0, text: "反应物", color: "#333a38", size: 17, fade: "react",
                    bind: rTitleBind, anchor: "top" });
      labels.push({ x: pCenterX, y: titleY, z: 0, text: "生成物", color: "#333a38", size: 17, fade: "prod",
                    bind: pTitleBind, anchor: "bottom" });
      var xa0 = xL + rLayout.blockW + gap + 0.3, xa1 = xa0 + arrowLen - 0.6;
      labels.push({ x: (xa0 + xa1) / 2, y: titleY, z: 0,
                    text: "转移 " + (payload.electron_transfer || 0) + " 个电子",
                    color: "#333a38", size: 14, fade: "arrow" });
      for (var i2 = 0; i2 <= 30; i2++) {
        var t2 = i2 / 30, ex = xa0 + (xa1 - xa0) * t2, ey = 0.6 + Math.sin(t2 * Math.PI) * 1.3;
        ePath.push([ex, ey, 0.6]);
      }
    }

    // 用所有 start/end/pool 位置构建取景用场景（动画全程都在画面内）
    var frameSpheres = [];
    atoms.forEach(function (a) {
      [a.start, a.pool, a.end].forEach(function (p) { frameSpheres.push({ x: p[0], y: p[1], z: p[2], r: a.r, color: a.color, label: "" }); });
    });
    // 取景只框原子。旧版把 labels 也塞进 allPoints，而「反应物」标题的世界 y 是
    // blockH/2 + 2.4，单原子分子时这个偏移相对内容尺寸极大，会把内容整体压小。
    // 文字改为在屏幕端夹回可见区（engine3d 的 draw 已实现）。
    // nominal 用真实画布比例：旧版死写 [1240,780]（宽高比 1.59），
    // 而实际画布是 812×909~1063（宽高比 0.77~0.89），基准都不一致，dist 必然算不对。
    var scene = autofit({ spheres: frameSpheres, sticks: [], polylines: [], labels: [], ground: null, autorotate: false },
                        20, [oW, oH]);
    scene.labels = labels;   // 标签不参与取景，但必须留在 scene 里给引擎绘制
    scene.marks = marks;
    scene.layout = vertical ? "vertical" : "horizontal";
    scene.targetAspect = Math.round(targetAspect * 100) / 100;
    scene.spheres = atoms.map(function (a) { return { label: a.el, color: a.color }; }); // 供图例使用
    scene.animation = {
      type: "recombination", atoms: atoms,
      reactBonds: reactBonds, prodBonds: prodBonds,
      electronPath: payload.electron_transfer > 0 ? ePath : [],
      electrons: Math.max(0, Math.min(8, payload.electron_transfer || 0)),
      period: 7600, electronPeriod: 2600
    };
    return scene;
  }

  function build(payload) { return chemScene(payload); }
  window.HWScene3D = { build: build, molecule: molecule, autofit: autofit, project: project, allPoints: allPoints };
})();
