/* scene-crystal.js —— 3D 晶体与大分子场景库（纯 ES5 IIFE）
 * 无依赖，可在 file:// 下直接运行；导出 window.HWSceneCrystal = {version, STRUCTURES, match, build}
 * 数据格式严格遵循 D:/DSH/hwtest/PART_SCENE_CONTRACT.md v1（type:"parts"）
 */
;(function (root) {
  "use strict";

  var VERSION = "1.0";
  var PHI = (1 + Math.sqrt(5)) / 2;

  /* ---------- 契约构造器 ---------- */
  function part(id, kind, name, pos, color, info, r, group) {
    return {
      id: id,
      kind: kind,
      name: name,
      pos: pos,
      color: color,
      info: info,
      group: group || 0,
      cut: false,
      explode: [0, 0, 0],
      alpha: 1,
      r: r
    };
  }
  function bond(a, b, color, r) {
    return { a: a, b: b, color: color || "#9fb6c2", r: r || 0.07 };
  }
  function scene(title, subtitle, parts, bonds, steps, notes) {
    return {
      type: "parts",
      title: title,
      subtitle: subtitle,
      baseYaw: -0.55,
      swing: 0.28,
      persp: 1,
      autorotate: true,
      parts: parts,
      bonds: bonds,
      labels: [],
      steps: steps,
      notes: notes
    };
  }

  /* ---------- 1. NaCl 离子晶体 ---------- */
  function makeNaCl() {
    var parts = [], bonds = [], index = {}, sp = 2.6, i, j, k, id, isNa, pos;
    for (i = 0; i < 3; i++) {
      for (j = 0; j < 3; j++) {
        for (k = 0; k < 3; k++) {
          isNa = ((i + j + k) % 2 === 0);
          id = (isNa ? "na_" : "cl_") + i + "_" + j + "_" + k;
          index[i + "_" + j + "_" + k] = id;
          pos = [(i - 1) * sp, (j - 1) * sp, (k - 1) * sp];
          parts.push(part(id, "sphere", isNa ? "Na⁺" : "Cl⁻", pos,
            isNa ? "#4a90d9" : "#5fbf6f",
            isNa
              ? "Na⁺ 离子（蓝色，半径较小）：位于 Cl⁻ 围成的八面体空隙中，配位数为 6。"
              : "Cl⁻ 离子（绿色，半径较大）：最近邻有 6 个 Na⁺，配位数同样为 6。",
            isNa ? 0.55 : 0.85, 0));
        }
      }
    }
    for (i = 0; i < 3; i++) {
      for (j = 0; j < 3; j++) {
        for (k = 0; k < 3; k++) {
          if (i < 2) bonds.push(bond(index[i + "_" + j + "_" + k], index[(i + 1) + "_" + j + "_" + k]));
          if (j < 2) bonds.push(bond(index[i + "_" + j + "_" + k], index[i + "_" + (j + 1) + "_" + k]));
          if (k < 2) bonds.push(bond(index[i + "_" + j + "_" + k], index[i + "_" + j + "_" + (k + 1)]));
        }
      }
    }
    return scene("氯化钠（NaCl）离子晶体", "3×3×3 离子点阵 · 配位数 6", parts, bonds, [
      { name: "① 晶胞结构", desc: "Na⁺ 与 Cl⁻ 交替占据立方点阵，蓝绿相间即氯化钠晶格。", focus: [index["0_0_0"], index["1_1_1"]] },
      { name: "② 配位环境", desc: "以中心离子看，沿 ±x、±y、±z 各有 1 个最近邻异号离子，配位数为 6。", focus: [index["1_1_1"]] },
      { name: "③ 性质联系", desc: "离子键强、晶格能大，NaCl 熔点高，熔融或溶于水后导电。", focus: [] }
    ], [
      "Na⁺ 半径小于 Cl⁻，图中用球体大小区分。",
      "球棍只连接最近邻异号离子，同号离子之间不直接成键。",
      "全部坐标位于 ±8 世界范围内，可直接交给 engine3d.js 渲染。"
    ]);
  }

  /* ---------- 2. 金刚石 ---------- */
  function makeDiamond() {
    var parts = [], bonds = [], a = 6, cx, s, id, pos, i, j, dx, dy, dz, d2;
    var seed = [
      [0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
      [0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25]
    ];
    for (cx = 0; cx < 2; cx++) {
      for (s = 0; s < seed.length; s++) {
        id = "c_" + cx + "_" + s;
        pos = [(cx + seed[s][0]) * a - a, seed[s][1] * a - a / 2, seed[s][2] * a - a / 2];
        parts.push(part(id, "sphere", "C", pos, "#9aa7b0",
          "C 原子：以 sp³ 杂化与四个相邻 C 形成共价键，键角约 109.5°，构成四面体网状结构。", 0.55, 0));
      }
    }
    for (i = 0; i < parts.length; i++) {
      for (j = i + 1; j < parts.length; j++) {
        dx = parts[i].pos[0] - parts[j].pos[0];
        dy = parts[i].pos[1] - parts[j].pos[1];
        dz = parts[i].pos[2] - parts[j].pos[2];
        d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 0.01 && d2 < 7.6) bonds.push(bond(parts[i].id, parts[j].id, "#b6c3cc", 0.08));
      }
    }
    return scene("金刚石（Diamond）", "sp³ 共价键 · 四面体网状", parts, bonds, [
      { name: "① 晶胞结构", desc: "面心立方基元加 (1/4,1/4,1/4) 位移，得到金刚石型晶胞。", focus: ["c_0_0", "c_0_4"] },
      { name: "② 四面体配位", desc: "每个 C 被四个 C 以 sp³ 共价键包围，呈正四面体构型。", focus: ["c_0_4", "c_1_4"] },
      { name: "③ 性质联系", desc: "三维共价网络极牢固，金刚石硬度极高且不导电。", focus: [] }
    ], [
      "最近邻 C—C 键长约 2.6 个世界单位，球棍即 sp³ 共价键。",
      "同族的硅晶体也采取相同结构。",
      "本场景取 2×1×1 超胞共 16 个 C 原子，边界原子配位数少于 4 属正常截断。"
    ]);
  }

  /* ---------- 3. 石墨 ---------- */
  function makeGraphite() {
    var parts = [], bonds = [], inner = [], outer = [], layer, k, ang, y, id, pos;
    for (layer = 0; layer < 2; layer++) {
      y = layer === 0 ? -1.8 : 1.8;
      inner[layer] = [];
      outer[layer] = [];
      for (k = 0; k < 6; k++) {
        ang = k * Math.PI / 3 + (layer === 1 ? Math.PI / 6 : 0);
        id = "gr_l" + layer + "_i" + k;
        inner[layer].push(id);
        pos = [2 * Math.cos(ang), y, 2 * Math.sin(ang)];
        parts.push(part(id, "sphere", "C（六元环）", pos, "#6f9ec4",
          "层状六元环中的 C：层内以 sp² 共价键相连，电子可离域，故沿层方向能导电。", 0.5, layer));
        id = "gr_l" + layer + "_o" + k;
        outer[layer].push(id);
        pos = [4 * Math.cos(ang), y, 4 * Math.sin(ang)];
        parts.push(part(id, "sphere", "C（环边缘）", pos, "#6f9ec4",
          "层状六元环边缘的 C：层内 sp² 共价键结合，层间只有范德华力，故石墨质软。", 0.5, layer));
      }
      for (k = 0; k < 6; k++) {
        bonds.push(bond(inner[layer][k], inner[layer][(k + 1) % 6]));
        bonds.push(bond(inner[layer][k], outer[layer][k]));
      }
    }
    return scene("石墨（Graphite）", "层状六元环 · 层内密键 / 层间无键", parts, bonds, [
      { name: "① 单层六元环", desc: "每一层由 sp² 碳组成蜂窝状六元环，层内球棍为强共价键。", focus: [inner[0][0], inner[0][1]] },
      { name: "② AB 堆积", desc: "第二层相对第一层旋转 30°，两层之间没有球棍连接，仅靠范德华力结合。", focus: [inner[1][0], inner[1][1]] },
      { name: "③ 性质联系", desc: "层间易滑动使石墨可作润滑剂；层内离域电子使其能导电。", focus: [] }
    ], [
      "层内 C—C 键长约 2 个世界单位，层间距约 3.6，层间刻意不画 bond。",
      "石墨与金刚石是碳的同素异形体，差异源于 sp² 层状与 sp³ 网状结构。"
    ]);
  }

  /* ---------- 4. DNA 双螺旋 ---------- */
  function makeDNA() {
    var parts = [], bonds = [], posA = [], posB = [], A = [], B = [], bases = [];
    var n = 12, R = 3.0, offset = 2.2, k, ang, y, idA, idB, idBase, p;

    for (k = 0; k < n; k++) {
      ang = k * Math.PI / 3;
      y = -4.4 + k * 0.8;
      idA = "dna_a" + k;
      idB = "dna_b" + k;
      A.push(idA);
      B.push(idB);
      posA.push([R * Math.cos(ang), y, R * Math.sin(ang)]);
      posB.push([R * Math.cos(ang + offset), y, R * Math.sin(ang + offset)]);
      parts.push(part(idA, "sphere", "糖磷酸骨架①", posA[k], "#5b8fd9",
        "糖磷酸骨架：脱氧核糖与磷酸交替连接，位于双螺旋外侧，方向为 5′→3′。", 0.42, 0));
      parts.push(part(idB, "sphere", "糖磷酸骨架②", posB[k], "#d98f5b",
        "另一条糖磷酸骨架：与第一条反向平行，共同缠绕成双螺旋。", 0.42, 0));
    }
    for (k = 2; k <= 9; k++) {
      idBase = "dna_pair" + k;
      bases.push(idBase);
      p = [(posA[k][0] + posB[k][0]) / 2, posA[k][1], (posA[k][2] + posB[k][2]) / 2];
      parts.push(part(idBase, "sphere", k % 2 === 0 ? "A—T 碱基对" : "G—C 碱基对", p,
        k % 2 === 0 ? "#63c08a" : "#b98fd9",
        "碱基互补配对：A 与 T 以 2 个氢键、G 与 C 以 3 个氢键配对，横档位于螺旋内侧。", 0.4, 1));
    }
    for (k = 0; k < n - 1; k++) {
      bonds.push(bond(A[k], A[k + 1], "#7fa8e0", 0.06));
      bonds.push(bond(B[k], B[k + 1], "#e0a87f", 0.06));
    }
    for (k = 2; k <= 9; k++) {
      bonds.push(bond(A[k], bases[k - 2], "#c8d2d8", 0.05));
      bonds.push(bond(bases[k - 2], B[k], "#c8d2d8", 0.05));
    }
    return scene("DNA 双螺旋", "两条糖磷酸骨架 · 8 对互补碱基横档", parts, bonds, [
      { name: "① 双螺旋骨架", desc: "两条糖磷酸链沿同一轴反向缠绕，每 6 个核苷酸旋转一周。", focus: [A[0], B[0]] },
      { name: "② 碱基互补配对", desc: "内侧 8 个横档为碱基对，A—T、G—C 严格互补配对。", focus: [bases[0], bases[1]] },
      { name: "③ 性质联系", desc: "碱基序列储存遗传信息，互补配对保证复制的准确性。", focus: [] }
    ], [
      "两骨架各 12 个球，螺旋半径 3，纵向范围 -4.4 ~ +4.4。",
      "碱基对球位于两骨架中点，共 8 对，用球棍连成横档。",
      "A—T 与 G—C 碱基对用不同颜色区分，体现互补配对规则。"
    ]);
  }

  /* ---------- 5. C60 足球烯 ---------- */
  function makeC60() {
    var parts = [], bonds = [], v = [], s = 4.5, i, j, p, d2;
    var seed = [
      [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
      [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
      [0, 1 / PHI, PHI], [0, 1 / PHI, -PHI], [0, -1 / PHI, PHI], [0, -1 / PHI, -PHI],
      [1 / PHI, PHI, 0], [1 / PHI, -PHI, 0], [-1 / PHI, PHI, 0], [-1 / PHI, -PHI, 0],
      [PHI, 0, 1 / PHI], [PHI, 0, -1 / PHI], [-PHI, 0, 1 / PHI], [-PHI, 0, -1 / PHI]
    ];
    for (i = 0; i < seed.length; i++) {
      p = [seed[i][0] * s, seed[i][1] * s, seed[i][2] * s];
      v.push(p);
      parts.push(part("c60_" + i, "sphere", "C", p, "#8fbfa0",
        "C60 足球烯：碳原子构成截角二十面体笼状结构，含 12 个五元环与 20 个六元环；此处以正十二面体 20 个顶点近似展示笼状骨架与五元环。", 0.5, 0));
    }
    for (i = 0; i < v.length; i++) {
      for (j = i + 1; j < v.length; j++) {
        d2 = (v[i][0] - v[j][0]) * (v[i][0] - v[j][0]) +
             (v[i][1] - v[j][1]) * (v[i][1] - v[j][1]) +
             (v[i][2] - v[j][2]) * (v[i][2] - v[j][2]);
        if (d2 > 0.01 && d2 < 31.5) bonds.push(bond("c60_" + i, "c60_" + j, "#a9c8b3", 0.07));
      }
    }
    return scene("C60 足球烯（富勒烯）", "截角二十面体近似 · 笼状结构", parts, bonds, [
      { name: "① 笼状骨架", desc: "20 个顶点按黄金比参数化排布在球面上，近似 C60 的截角二十面体笼状结构。", focus: ["c60_0", "c60_8"] },
      { name: "② 五元环 / 六元环", desc: "球棍连接最近邻顶点，围成五元环与六元环，正是足球烯的拼接方式。", focus: ["c60_1", "c60_2"] },
      { name: "③ 性质联系", desc: "中空笼状分子电子离域，C60 具有特殊的超导与抗氧化性质。", focus: [] }
    ], [
      "黄金比 φ=(1+√5)/2 生成十二面体顶点，最大坐标约 7.3，位于 ±8 内。",
      "实际 C60 含 60 个 C，本场景以 20 顶点近似展示笼状拓扑与五元环。"
    ]);
  }

  /* ---------- API ---------- */
  var STRUCTURES = {
    nacl: makeNaCl(),
    diamond: makeDiamond(),
    graphite: makeGraphite(),
    dna: makeDNA(),
    c60: makeC60()
  };

  var RULES = [
    { id: "nacl", exact: ["氯化钠", "NaCl", "离子晶体", "食盐", "氯化钠晶体"], near: ["钠离子", "氯离子", "晶胞", "配位数"] },
    { id: "diamond", exact: ["金刚石", "diamond", "钻石"], near: ["sp3", "sp³", "四面体", "共价晶体"] },
    { id: "graphite", exact: ["石墨", "graphite"], near: ["层状", "六元环", "导电", "石墨烯"] },
    { id: "dna", exact: ["DNA", "双螺旋", "脱氧核糖", "脱氧核糖核酸"], near: ["碱基", "遗传", "双链"] },
    { id: "c60", exact: ["C60", "足球烯", "富勒烯", "C₆₀"], near: ["笼状", "五元环", "足球"] }
  ];

  function match(question) {
    var q = String(question == null ? "" : question).toUpperCase();
    var best = null, bestScore = 0, i, j, hits, r, key;
    for (i = 0; i < RULES.length; i++) {
      r = RULES[i];
      hits = 0;
      for (j = 0; j < r.exact.length; j++) {
        key = r.exact[j].toUpperCase();
        if (q.indexOf(key) >= 0) hits++;
      }
      if (hits > 0 && 3 * hits > bestScore) { best = r.id; bestScore = 3 * hits; }
    }
    if (best) return { structure: best, level: "exact", score: bestScore };
    for (i = 0; i < RULES.length; i++) {
      r = RULES[i];
      hits = 0;
      for (j = 0; j < r.near.length; j++) {
        key = r.near[j].toUpperCase();
        if (q.indexOf(key) >= 0) hits++;
      }
      if (hits > 0 && Math.min(hits, 2) > bestScore) { best = r.id; bestScore = Math.min(hits, 2); }
    }
    if (best) return { structure: best, level: "near", score: bestScore };
    return { structure: null, level: "none", score: 0 };
  }

  function build(structureOrId) {
    var src = null;
    if (typeof structureOrId === "string") {
      src = STRUCTURES[structureOrId] || null;
    } else if (structureOrId && typeof structureOrId === "object") {
      src = structureOrId;
    }
    if (!src) return null;
    return JSON.parse(JSON.stringify(src));
  }

  root.HWSceneCrystal = {
    version: VERSION,
    STRUCTURES: STRUCTURES,
    match: match,
    build: build
  };
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
