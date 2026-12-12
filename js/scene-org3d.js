/* js/scene-org3d.js —— 3D 有机物结构场景库（纯 ES5 IIFE，零依赖）
 * 导出 window.HWSceneOrg3D = {version, MOLECULES, match, build, fromPolymer}
 * 场景数据遵循 PART_SCENE_CONTRACT.md v1（type:"parts"，engine3d.js 通用渲染）。
 * 无 let/const/箭头函数/模板字符串/fetch/import，可在 file:// 下直接运行。
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  // 碳色不能用标准 CPK 的近黑：#2b2b2b/#414947 在深色画布上直接糊成一团黑洞，
  // 球只看得见外圈一圈高光，读起来像画错了。这里抬到中深灰，仍与 O 的红、H 的白分得开。
  var COL = { C: '#6f7a76', O: '#d1523d', H: '#f4f6f4', BOND: '#9fb6c2', PI: '#6fa0b5' };
  var RAD = { C: 0.62, O: 0.60, H: 0.34, PI: 0.16 };

  function isArr(v) {
    return Object.prototype.toString.call(v) === '[object Array]';
  }

  // 原子球：C 深灰且半径稍大，O 红，H 白且半径较小
  function atom(id, el, x, y, z, name, info) {
    return {
      id: id, kind: 'sphere', name: name, pos: [x, y, z],
      color: COL[el] || COL.C, info: info, group: 0, cut: false,
      explode: [0, 0, 0], alpha: 1, r: RAD[el] || RAD.C, element: el
    };
  }

  // 辅助示意球（π 电子云 / 孤对电子），半透明小球，不参与成键
  function marker(id, x, y, z, color, r, name, info) {
    return {
      id: id, kind: 'sphere', name: name, pos: [x, y, z],
      color: color, info: info, group: 0, cut: false,
      explode: [0, 0, 0], alpha: 0.7, r: r
    };
  }

  // 端基短线（聚乙烯链端），沿 x 轴的细圆柱
  function stub(id, x, y, z, name, info) {
    return {
      id: id, kind: 'cyl', name: name, pos: [x, y, z],
      color: COL.BOND, info: info, group: 0, cut: false,
      explode: [0, 0, 0], r: 0.07, h: 0.9, axis: 'x'
    };
  }

  function bond(a, b, r, color) {
    return { a: a, b: b, color: color || COL.BOND, r: r || 0.06 };
  }

  function step(name, desc, focus) {
    return { name: name, desc: desc, focus: focus };
  }

  function scene(title, subtitle, parts, bonds, highlight, steps, notes) {
    return {
      type: 'parts', title: title, subtitle: subtitle,
      baseYaw: -0.55, swing: 0.28, persp: 1, autorotate: true,
      parts: parts, bonds: bonds, labels: [], highlight: highlight,
      steps: steps, notes: notes
    };
  }

  // ---------- 1. 乙烯 C2H4（平面；C=C 用两条 bond 表示双键） ----------
  var ethylene = scene(
    '乙烯 C₂H₄', '平面分子 · 碳碳双键 C=C',
    [
      atom('c1', 'C', -0.70, 0, 0, '碳 C1', 'sp² 杂化碳，与另一碳形成双键。'),
      atom('c2', 'C', 0.70, 0, 0, '碳 C2', 'sp² 杂化碳，双键由 σ 键与 π 键组成。'),
      atom('h1', 'H', -1.62, 0.92, 0, '氢 H1', '连在 C1 上的氢。'),
      atom('h2', 'H', -1.62, -0.92, 0, '氢 H2', '连在 C1 上的氢。'),
      atom('h3', 'H', 1.62, 0.92, 0, '氢 H3', '连在 C2 上的氢。'),
      atom('h4', 'H', 1.62, -0.92, 0, '氢 H4', '连在 C2 上的氢。'),
      marker('pi1', -0.34, 0, 0.52, COL.PI, RAD.PI, 'π 电子云（上左）', '双键 π 电子云位于分子平面上方。'),
      marker('pi2', 0.34, 0, 0.52, COL.PI, RAD.PI, 'π 电子云（上右）', '双键 π 电子云位于分子平面上方。'),
      marker('pi3', -0.34, 0, -0.52, COL.PI, RAD.PI, 'π 电子云（下左）', '双键 π 电子云位于分子平面下方。'),
      marker('pi4', 0.34, 0, -0.52, COL.PI, RAD.PI, 'π 电子云（下右）', '双键 π 电子云位于分子平面下方。')
    ],
    [
      bond('c1', 'c2', 0.10, '#8fa7b4'), bond('c1', 'c2', 0.05, '#6f8b9c'),
      bond('c1', 'h1'), bond('c1', 'h2'), bond('c2', 'h3'), bond('c2', 'h4')
    ],
    ['c1', 'c2'],
    [
      step('① 骨架', '两个 sp² 碳以双键相连，六个原子共处于同一平面。', ['c1', 'c2']),
      step('② 官能团', '碳碳双键 C=C 是乙烯的官能团，也是加聚反应的发生位置。', ['c1', 'c2', 'pi1', 'pi2', 'pi3', 'pi4']),
      step('③ 空间构型', '键角约 120°，呈平面三角形构型。', ['c1', 'c2', 'h1', 'h2', 'h3', 'h4'])
    ],
    [
      '乙烯 C₂H₄ 是平面分子，两个碳与四个氢全部共面。',
      'C=C 由一个 σ 键和一个 π 键构成，π 电子云分布在分子平面上下两侧。',
      '双键打开后彼此相连，是生成聚乙烯的结构基础。'
    ]
  );

  // ---------- 2. 乙醇 C2H5OH（突出羟基 —OH，O 红 / 羟基 H 白） ----------
  var ethanol = scene(
    '乙醇 C₂H₅OH', '官能团识别 · 羟基 —OH',
    [
      atom('c1', 'C', -2.20, 0.10, 0, '甲基碳 C1', 'CH₃ 的碳，连有三个氢。'),
      atom('c2', 'C', -0.60, -0.40, 0, '亚甲基碳 C2', 'CH₂ 的碳，连接甲基与羟基。'),
      atom('o', 'O', 1.00, 0.20, 0, '羟基氧 O', '羟基中的氧，红色示踪，电负性大。'),
      atom('h1', 'H', -3.20, 0.90, 0, '氢 H1', '甲基上的氢。'),
      atom('h2', 'H', -3.10, -0.80, 0.45, '氢 H2', '甲基上的氢。'),
      atom('h3', 'H', -2.00, 0.95, -0.70, '氢 H3', '甲基上的氢。'),
      atom('h4', 'H', -0.90, -1.50, 0.50, '氢 H4', '亚甲基上的氢。'),
      atom('h5', 'H', -0.40, -1.20, -0.80, '氢 H5', '亚甲基上的氢。'),
      atom('ho', 'H', 1.90, -0.50, 0, '羟基氢 H', '羟基上的白色氢，可形成氢键。'),
      marker('lp1', 1.35, 0.95, 0.45, COL.PI, 0.12, '孤对电子 1', '氧原子上的孤对电子，使羟基具有极性。'),
      marker('lp2', 1.35, 0.95, -0.45, COL.PI, 0.12, '孤对电子 2', '氧原子上的另一对孤对电子。')
    ],
    [
      bond('c1', 'c2'), bond('c2', 'o'), bond('o', 'ho'),
      bond('c1', 'h1'), bond('c1', 'h2'), bond('c1', 'h3'),
      bond('c2', 'h4'), bond('c2', 'h5')
    ],
    ['o', 'ho', 'lp1', 'lp2'],
    [
      step('① 骨架', '先搭出 CH₃—CH₂—O 的碳氧骨架。', ['c1', 'c2', 'o']),
      step('② 官能团', '羟基 —OH（红色 O 与白色 H）是乙醇的官能团。', ['o', 'ho', 'lp1', 'lp2']),
      step('③ 空间构型', '氧近似 sp³ 杂化，C—O—H 键角约 104.5°。', ['c2', 'o', 'ho'])
    ],
    [
      '羟基 —OH 决定醇类的化学性质，可发生酯化与氧化。',
      '氧原子电负性大，O—H 键极性较强，羟基氢能与水形成氢键。',
      '乙基 CH₃CH₂— 只是烃基，不属于官能团。'
    ]
  );

  // ---------- 3. 乙酸 CH3COOH（突出羧基 —COOH） ----------
  var acetic = scene(
    '乙酸 CH₃COOH', '羧基 —COOH · 弱酸性',
    [
      atom('c1', 'C', -2.20, 0.30, 0, '甲基碳 C1', 'CH₃ 的碳。'),
      atom('c2', 'C', -0.50, -0.30, 0, '羧基碳 C2', '羰基碳，sp² 杂化。'),
      atom('o1', 'O', -0.30, 1.30, 0, '羰基氧 O1', 'C=O 中的氧，红色。'),
      atom('o2', 'O', 1.20, -0.60, 0, '羟基氧 O2', '羧基中 —OH 的氧，红色。'),
      atom('h1', 'H', -3.20, 1.10, 0, '氢 H1', '甲基上的氢。'),
      atom('h2', 'H', -3.10, -0.50, 0.60, '氢 H2', '甲基上的氢。'),
      atom('h3', 'H', -2.00, 1.20, -0.70, '氢 H3', '甲基上的氢。'),
      atom('ho', 'H', 2.10, 0.10, 0, '羧基氢 H', '羧基羟基上的氢，比醇羟基氢更易电离。'),
      marker('pi1', -0.35, 0.75, 0.52, COL.PI, RAD.PI, 'π 电子云（上）', '羰基 C=O 的 π 电子云。'),
      marker('pi2', -0.35, 0.75, -0.52, COL.PI, RAD.PI, 'π 电子云（下）', '羰基 C=O 的 π 电子云。')
    ],
    [
      bond('c1', 'c2'),
      bond('c2', 'o1', 0.10, '#8fa7b4'), bond('c2', 'o1', 0.05, '#6f8b9c'),
      bond('c2', 'o2'), bond('o2', 'ho'),
      bond('c1', 'h1'), bond('c1', 'h2'), bond('c1', 'h3')
    ],
    ['c2', 'o1', 'o2', 'ho', 'pi1', 'pi2'],
    [
      step('① 骨架', '搭出 CH₃—C 骨架，羧基碳连两个氧。', ['c1', 'c2', 'o1', 'o2']),
      step('② 官能团', '羧基 —COOH 由羰基 C=O 与羟基 —OH 共同组成。', ['c2', 'o1', 'o2', 'ho', 'pi1', 'pi2']),
      step('③ 空间构型', '羧基碳 sp² 杂化，C、O、O 近似共平面。', ['c2', 'o1', 'o2', 'ho'])
    ],
    [
      '羧基 —COOH 是乙酸的官能团，由羰基和羟基组成。',
      '受羰基吸电子影响，羧基中的 O—H 更易电离，乙酸显弱酸性。',
      '羧基碳为 sp² 杂化，四个原子近似共面。'
    ]
  );

  // ---------- 4. 苯 C6H6（六元环，6 条等长 bond 表示离域键） ----------
  var benzene = scene(
    '苯 C₆H₆', '平面正六边形 · 离域大 π 键',
    [
      atom('c1', 'C', 1.80, 0, 0, '碳 C1', '环上 sp² 碳，与相邻碳等距相连。'),
      atom('c2', 'C', 0.90, 1.56, 0, '碳 C2', '环上 sp² 碳。'),
      atom('c3', 'C', -0.90, 1.56, 0, '碳 C3', '环上 sp² 碳。'),
      atom('c4', 'C', -1.80, 0, 0, '碳 C4', '环上 sp² 碳。'),
      atom('c5', 'C', -0.90, -1.56, 0, '碳 C5', '环上 sp² 碳。'),
      atom('c6', 'C', 0.90, -1.56, 0, '碳 C6', '环上 sp² 碳。'),
      atom('h1', 'H', 2.90, 0, 0, '氢 H1', '连在 C1 上。'),
      atom('h2', 'H', 1.45, 2.51, 0, '氢 H2', '连在 C2 上。'),
      atom('h3', 'H', -1.45, 2.51, 0, '氢 H3', '连在 C3 上。'),
      atom('h4', 'H', -2.90, 0, 0, '氢 H4', '连在 C4 上。'),
      atom('h5', 'H', -1.45, -2.51, 0, '氢 H5', '连在 C5 上。'),
      atom('h6', 'H', 1.45, -2.51, 0, '氢 H6', '连在 C6 上。'),
      marker('piTop', 0, 0, 0.75, COL.PI, 0.30, '离域 π 电子云（上）', '6 个 π 电子在环平面上下离域。'),
      marker('piBottom', 0, 0, -0.75, COL.PI, 0.30, '离域 π 电子云（下）', '6 个 π 电子离域形成大 π 键。')
    ],
    [
      bond('c1', 'c2'), bond('c2', 'c3'), bond('c3', 'c4'),
      bond('c4', 'c5'), bond('c5', 'c6'), bond('c6', 'c1'),
      bond('c1', 'h1'), bond('c2', 'h2'), bond('c3', 'h3'),
      bond('c4', 'h4'), bond('c5', 'h5'), bond('c6', 'h6')
    ],
    ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'piTop', 'piBottom'],
    [
      step('① 骨架', '六个碳围成平面正六边形，每个碳连一个氢。', ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
      step('② 官能团', '六条等长 bond 表示离域键，而非单双键交替。', ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'piTop', 'piBottom']),
      step('③ 空间构型', '所有原子共面，键角 120°，π 电子云在环上下方。', ['piTop', 'piBottom'])
    ],
    [
      '苯环是平面正六边形，六个碳碳键完全等长，介于单键与双键之间。',
      '6 个 p 电子侧向重叠形成离域大 π 键，常用环内圆圈表示。',
      '离域使苯环比普通烯烃更稳定，易发生取代反应、难发生加成反应。'
    ]
  );

  // ---------- 5. 聚乙烯链节 —[CH2—CH2]n—（锯齿长链 + 端基短线） ----------
  var pe = scene(
    '聚乙烯 —[CH₂—CH₂]ₙ—', '加聚产物 · 链节与聚合度 n',
    [
      atom('c1', 'C', -6.00, 0.35, 0, '主链碳 C1', '链节起点碳。'),
      atom('c2', 'C', -4.70, -0.35, 0, '主链碳 C2', '锯齿链上的碳。'),
      atom('c3', 'C', -3.40, 0.35, 0, '主链碳 C3', '锯齿链上的碳。'),
      atom('c4', 'C', -2.10, -0.35, 0, '主链碳 C4', '锯齿链上的碳。'),
      atom('c5', 'C', -0.80, 0.35, 0, '主链碳 C5', '锯齿链上的碳。'),
      atom('c6', 'C', 0.50, -0.35, 0, '主链碳 C6', '锯齿链上的碳。'),
      atom('c7', 'C', 1.80, 0.35, 0, '主链碳 C7', '锯齿链上的碳。'),
      atom('c8', 'C', 3.10, -0.35, 0, '主链碳 C8', '锯齿链上的碳。'),
      atom('c9', 'C', 4.40, 0.35, 0, '主链碳 C9', '锯齿链上的碳。'),
      atom('c10', 'C', 5.70, -0.35, 0, '主链碳 C10', '链节终点碳。'),
      atom('h1', 'H', -6.55, 1.05, 0, '端氢 H1', '链端碳上的氢（其余氢省略以免过密）。'),
      atom('h2', 'H', -6.55, -0.35, 0, '端氢 H2', '链端碳上的氢。'),
      atom('h3', 'H', 6.25, 0.35, 0, '端氢 H3', '链端碳上的氢。'),
      atom('h4', 'H', 6.25, -1.05, 0, '端氢 H4', '链端碳上的氢。'),
      stub('s1', -6.75, 0.35, 0, '左端短线', '端基短线表示碳链向左侧继续延伸。'),
      stub('s2', 6.45, -0.35, 0, '右端短线', '端基短线表示碳链向右侧继续延伸。')
    ],
    [
      bond('c1', 'c2'), bond('c2', 'c3'), bond('c3', 'c4'), bond('c4', 'c5'),
      bond('c5', 'c6'), bond('c6', 'c7'), bond('c7', 'c8'), bond('c8', 'c9'), bond('c9', 'c10'),
      bond('c1', 'h1'), bond('c1', 'h2'), bond('c10', 'h3'), bond('c10', 'h4')
    ],
    ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'],
    [
      step('① 骨架', '乙烯双键打开后首尾相连，形成锯齿状碳链。', ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']),
      step('② 官能团', '重复单元 —CH₂—CH₂— 即链节；聚乙烯主链无特征官能团。', ['c1', 'c2']),
      step('③ 空间构型', '碳呈四面体取向故碳链呈锯齿形，两端短线表示链的延续。', ['s1', 's2'])
    ],
    [
      '聚乙烯由乙烯 CH₂=CH₂ 加聚而成，链节为 —CH₂—CH₂—。',
      '方括号外的 n 是聚合度，表示链节重复的次数；两端短线不可省略。',
      '锯齿状长链反映 sp³ 碳的四面体取向，中间碳上省略的氢仍满足四价。'
    ]
  );

  var MOLECULES = {
    ethylene: ethylene, ethanol: ethanol, acetic: acetic,
    benzene: benzene, pe: pe
  };

  // ---------- 关键词匹配（下标/上标归一后子串匹配） ----------
  var SUB_MAP = {
    '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5',
    '₆': '6', '₇': '7', '₈': '8', '₉': '9', 'ₙ': 'n'
  };
  function normalize(v) {
    var s = String(v == null ? '' : v).toLowerCase(), out = '', i, ch;
    for (i = 0; i < s.length; i++) {
      ch = s.charAt(i);
      out += Object.prototype.hasOwnProperty.call(SUB_MAP, ch) ? SUB_MAP[ch] : ch;
    }
    return out.replace(/[\s\u3000]/g, '').replace(/[—–－]/g, '-');
  }

  var RULES = [
    { id: 'ethylene', words: [['乙烯', 3], ['c2h4', 3], ['ch2=ch2', 3]] },
    { id: 'ethanol', words: [['乙醇', 3], ['酒精', 3], ['羟基', 3], ['-oh', 3], ['ch3ch2oh', 3]] },
    { id: 'acetic', words: [['乙酸', 3], ['醋酸', 3], ['羧基', 3], ['-cooh', 3], ['ch3cooh', 3]] },
    { id: 'benzene', words: [['苯乙烯', 4], ['苯', 3], ['c6h6', 3]] },
    { id: 'pe', words: [['聚乙烯', 4], ['pe', 3], ['聚合', 3]] }
  ];

  function match(question) {
    var q = normalize(question), i, j, score, best = null, bestScore = 0;
    if (!q) return { molecule: null, level: 'none', score: 0 };
    for (i = 0; i < RULES.length; i++) {
      score = 0;
      for (j = 0; j < RULES[i].words.length; j++) {
        if (q.indexOf(RULES[i].words[j][0]) >= 0) score += RULES[i].words[j][1];
      }
      if (score > bestScore) { bestScore = score; best = RULES[i].id; }
    }
    if (!best) return { molecule: null, level: 'none', score: 0 };
    return { molecule: best, level: bestScore >= 3 ? 'exact' : 'near', score: bestScore };
  }

  // ---------- 链节字符串 → 已有场景 id ----------
  function tokenText(t) {
    if (t && typeof t === 'object') {
      if (t.token != null) return String(t.token);
      if (t.label != null) return String(t.label);
      if (t.formula != null) return String(t.formula);
      return '';
    }
    return t == null ? '' : String(t);
  }
  function fromPolymer(repeatUnit, notation) {
    var arr = isArr(repeatUnit) ? repeatUnit : [repeatUnit], s = '', i;
    for (i = 0; i < arr.length; i++) s += tokenText(arr[i]) + ' ';
    s = normalize(s + ' ' + (notation == null ? '' : String(notation)));
    if (!s) return null;
    if (s.indexOf('苯') >= 0 || s.indexOf('c6h') >= 0) return 'benzene';
    if (s.indexOf('cooh') >= 0 || s.indexOf('羧') >= 0) return 'acetic';
    if (s.indexOf('oh') >= 0 || s.indexOf('羟基') >= 0) return 'ethanol';
    if (s.indexOf('ch2') >= 0 || s.indexOf('亚甲基') >= 0) return 'pe';
    if (s.indexOf('c=c') >= 0 || s.indexOf('ch=ch') >= 0 || s.indexOf('乙烯') >= 0) return 'ethylene';
    return null;
  }

  // ---------- 深拷贝场景 ----------
  function clone(v) {
    var i, k, a, o;
    if (v === null || typeof v !== 'object') return v;
    if (isArr(v)) {
      a = [];
      for (i = 0; i < v.length; i++) a[i] = clone(v[i]);
      return a;
    }
    o = {};
    for (k in v) {
      if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = clone(v[k]);
    }
    return o;
  }
  function build(moleculeOrId) {
    var src = null, id = null;
    if (typeof moleculeOrId === 'string') id = moleculeOrId;
    else if (moleculeOrId && typeof moleculeOrId === 'object') {
      if (typeof moleculeOrId.molecule === 'string' && !moleculeOrId.parts) id = moleculeOrId.molecule;
      else src = moleculeOrId;
    }
    if (id) {
      if (!Object.prototype.hasOwnProperty.call(MOLECULES, id)) return null;
      src = MOLECULES[id];
    }
    return src ? clone(src) : null;
  }

  var API = {
    version: VERSION,
    MOLECULES: MOLECULES,
    match: match,
    build: build,
    fromPolymer: fromPolymer
  };
  root.HWSceneOrg3D = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
