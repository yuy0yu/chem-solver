/* scene-lab.js —— 理化题目可视化智能体·3D 实验装置场景库
 * 纯 ES5 IIFE，零依赖，可在 file:// 下直接运行。
 * 导出 window.HWSceneLab = { version, DEVICES, match, build }
 * 场景数据严格遵守 D:/DSH/hwtest/PART_SCENE_CONTRACT.md（engine3d.js 通用部件渲染契约）。
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";

  // ---------- 契约部件构造器（保证 id/kind/pos 必填，几何参数按 kind 取用） ----------
  function part(id, kind, name, pos, color, info, group, cut, explode, geom, alpha) {
    var p = {
      id: id,
      kind: kind,
      name: name,
      pos: pos.slice(),
      color: color,
      info: info,
      group: group,
      cut: !!cut,
      explode: explode.slice()
    };
    if (alpha !== null && alpha !== undefined) p.alpha = alpha;
    if (geom) {
      if (geom.size) p.size = geom.size.slice();
      if (geom.r !== null && geom.r !== undefined) p.r = geom.r;
      if (geom.h !== null && geom.h !== undefined) p.h = geom.h;
      if (geom.axis) p.axis = geom.axis;
      // rTop 必须一起拷：漏掉它圆台就退化成圆锥，锥形瓶瓶身又缩成一个尖
      if (geom.rTop !== null && geom.rTop !== undefined) p.rTop = geom.rTop;
    }
    return p;
  }
  function boxPart(id, name, pos, size, color, info, group, cut, explode, alpha) {
    return part(id, "box", name, pos, color, info, group, cut, explode, { size: size }, alpha);
  }
  function cylPart(id, name, pos, r, h, axis, color, info, group, cut, explode, alpha) {
    return part(id, "cyl", name, pos, color, info, group, cut, explode, { r: r, h: h, axis: axis }, alpha);
  }
  // rTop：上口半径。给 0 是圆锥（火焰），给正数就是圆台（锥形瓶身、量筒）。
  function conePart(id, name, pos, r, h, axis, color, info, group, cut, explode, alpha, rTop) {
    return part(id, "cone", name, pos, color, info, group, cut, explode,
                { r: r, h: h, axis: axis, rTop: (rTop || 0) }, alpha);
  }
  function sphPart(id, name, pos, r, color, info, group, cut, explode, alpha) {
    return part(id, "sphere", name, pos, color, info, group, cut, explode, { r: r }, alpha);
  }
  function step(name, desc, focus, move, show) {
    return {
      name: name,
      desc: desc,
      focus: focus.slice(),
      move: move || {},
      show: (show || []).slice()
    };
  }

  var V0 = [0, 0, 0];
  var UP = [0, 1, 0];
  var DOWN = [0, -1, 0];
  var RIGHT = [1, 0, 0];
  var LEFT = [-1, 0, 0];
  var FRONT = [0, 0, 1];
  var BACK = [0, 0, -1];

  // ---------- 4 个实验装置场景 ----------
  var DEVICES = {
    // 1. 烧杯反应：Zn + H2SO4 → ZnSO4 + H2↑
    beaker: {
      id: "beaker",
      name: "烧杯反应装置",
      desc: "锌粒与稀硫酸在烧杯中发生置换反应，生成硫酸锌与氢气，可观察气泡并检验氢气。",
      equation: "Zn + H2SO4 → ZnSO4 + H2↑",
      type: "parts",
      title: "烧杯反应 · Zn + H₂SO₄ → ZnSO₄ + H₂↑",
      subtitle: "锌粒与稀硫酸制取氢气",
      baseYaw: -0.55,
      swing: 0.28,
      persp: 1,
      autorotate: true,
      parts: [
        cylPart("bk_wall", "烧杯壁", [0, 0, 0], 2.2, 3.2, "y", "#9fb6c2", "玻璃烧杯外壁，剖切模式下隐藏以便观察内部溶液与气泡。", 0, true, BACK, 0.32),
        cylPart("bk_bottom", "烧杯底", [0, -1.6, 0], 2.2, 0.18, "y", "#8ea7b5", "烧杯厚玻璃底部，起支撑液体作用。", 0, true, DOWN, 0.45),
        cylPart("bk_lip", "烧杯口沿", [0, 1.6, 0], 2.28, 0.14, "y", "#b6cad4", "烧杯口外翻的厚边，便于倾倒液体。", 0, true, UP, 0.5),
        cylPart("bk_solution", "稀硫酸溶液", [0, -0.5, 0], 2.05, 2.0, "y", "#6ec6c9", "稀硫酸（H₂SO₄）为无色液体，提供 H⁺ 与锌发生置换反应。", 1, false, UP, 0.62),
        cylPart("bk_surface", "液面", [0, 0.5, 0], 2.05, 0.06, "y", "#a3e4e7", "反应液的上表面，气泡自此逸出。", 1, false, UP, 0.7),
        sphPart("bk_zn1", "锌粒一", [-0.8, -1.1, 0.2], 0.28, "#b8bec6", "银灰色锌粒，表面与稀硫酸反应持续放出氢气。", 2, false, LEFT),
        sphPart("bk_zn2", "锌粒二", [0.6, -1.2, -0.3], 0.25, "#b8bec6", "第二颗锌粒，随反应进行逐渐溶解变小。", 2, false, RIGHT),
        sphPart("bk_zn3", "锌粒三", [0.1, -0.9, 0.7], 0.22, "#c2c8cf", "第三颗锌粒，与酸接触面积越大反应越快。", 2, false, FRONT),
        sphPart("bk_zn_frag", "溶解碎片", [-0.35, -1.35, -0.55], 0.12, "#d9dde2", "锌溶解后残留的细小颗粒，体现固体逐渐消耗。", 2, false, DOWN),
        sphPart("bk_bub1", "气泡一", [-0.7, -0.55, 0.25], 0.16, "#e6f7ff", "锌粒表面生成的氢气气泡，无色无味。", 3, false, UP, 0.85),
        sphPart("bk_bub2", "气泡二", [0.55, -0.3, -0.1], 0.14, "#e6f7ff", "上升中的氢气气泡，到达液面后破裂逸出。", 3, false, UP, 0.85),
        sphPart("bk_bub3", "气泡三", [0.05, 0.0, 0.55], 0.13, "#e6f7ff", "气泡上升过程示意，说明气体难溶于水。", 3, false, UP, 0.85),
        sphPart("bk_bub4", "气泡四", [-0.25, 0.35, -0.35], 0.12, "#e6f7ff", "接近液面的气泡，即将逸散到空气中。", 3, false, UP, 0.85),
        sphPart("bk_h2cloud", "氢气云", [0, 2.25, 0], 0.6, "#dff4ff", "逸出的氢气聚集区，点燃前必须先验纯。", 3, false, UP, 0.4),
        cylPart("bk_rod", "玻璃棒", [1.1, 0.4, 0.9], 0.07, 2.8, "y", "#cfe2ea", "搅拌用玻璃棒，可使锌粒与稀硫酸充分接触。", 2, false, RIGHT, 0.8),
        boxPart("bk_table", "实验台面", [0, -1.95, 0], [5.8, 0.22, 3.0], "#3f4d57", "放置烧杯的实验台，起支撑作用。", 5, false, DOWN)
      ],
      steps: [
        step("① 加入试剂", "向烧杯中倒入适量稀硫酸，液面没过杯底的锌粒位置。", ["bk_solution", "bk_surface"], {}, ["bk_solution", "bk_surface", "bk_table"]),
        step("② 放入锌粒", "将几颗锌粒投入稀硫酸，锌粒沉入杯底并与酸开始接触。", ["bk_zn1", "bk_zn2", "bk_zn3", "bk_zn_frag"], { "bk_zn1": [0, -0.15, 0], "bk_zn2": [0, -0.15, 0], "bk_zn3": [0, -0.15, 0] }, ["bk_zn1", "bk_zn2", "bk_zn3", "bk_zn_frag"]),
        step("③ 观察气泡", "锌粒表面产生大量无色气泡，说明生成了难溶于水的氢气。", ["bk_bub1", "bk_bub2", "bk_bub3", "bk_bub4"], { "bk_bub1": [0, 0.2, 0], "bk_bub2": [0, 0.3, 0] }, ["bk_bub1", "bk_bub2", "bk_bub3", "bk_bub4"]),
        step("④ 检验气体", "在杯口收集氢气并点燃，纯净氢气安静燃烧，不纯时发出爆鸣声。", ["bk_h2cloud"], { "bk_h2cloud": [0, 0.35, 0] }, ["bk_h2cloud"])
      ],
      notes: [
        "反应实质：Zn + 2H⁺ → Zn²⁺ + H₂↑，锌作还原剂，H⁺ 作氧化剂。",
        "现象：锌粒表面产生大量气泡，锌逐渐溶解，溶液仍为无色。",
        "安全：点燃氢气前必须验纯，防止氢气与空气混合发生爆炸。"
      ]
    },

    // 2. 试管加热：Cu2(OH)2CO3 受热分解
    testtube: {
      id: "testtube",
      name: "试管加热装置",
      desc: "碱式碳酸铜（铜绿）在试管中受热分解，生成黑色氧化铜、水和二氧化碳。",
      equation: "Cu2(OH)2CO3 --Δ--> 2CuO + H2O + CO2↑",
      type: "parts",
      title: "试管加热 · Cu₂(OH)₂CO₃ 受热分解",
      subtitle: "铜绿的受热分解实验",
      baseYaw: -0.5,
      swing: 0.25,
      persp: 1,
      autorotate: true,
      parts: [
        cylPart("tt_wall", "试管壁", [-1.5, 1.0, 0], 0.62, 5.0, "y", "#9fb6c2", "硬质玻璃试管，可直接加热；剖切模式下隐藏以便观察固体变化。", 0, true, BACK, 0.3),
        sphPart("tt_bottom", "试管底", [-1.5, -1.4, 0], 0.62, "#8ea7b5", "圆底试管底部，受热时须均匀预热。", 0, true, DOWN, 0.45),
        cylPart("tt_rim", "试管口", [-1.5, 3.5, 0], 0.68, 0.12, "y", "#b6cad4", "试管口略向下倾斜，防止冷凝水倒流。", 0, true, UP, 0.5),
        cylPart("tt_stopper", "橡皮塞", [-1.5, 3.62, 0], 0.66, 0.34, "y", "#b07a4a", "单孔橡皮塞，可连接导管将生成气体导出。", 2, false, UP),
        cylPart("tt_green", "碱式碳酸铜", [-1.5, -0.85, 0], 0.5, 1.0, "y", "#4fbf7a", "绿色粉末 Cu₂(OH)₂CO₃（铜绿），受热后逐渐变黑。", 1, false, UP),
        cylPart("tt_black", "氧化铜生成物", [-1.5, -0.85, 0], 0.5, 0.6, "y", "#2b2b30", "黑色 CuO 固体，是碱式碳酸铜分解后的主要固体产物。", 4, false, DOWN),
        sphPart("tt_water1", "水滴一", [-1.1, 1.6, 0.35], 0.15, "#8fd4ff", "试管口附近的冷凝水珠，证明分解生成了水。", 4, false, FRONT, 0.9),
        sphPart("tt_water2", "水滴二", [-1.85, 2.0, -0.3], 0.14, "#8fd4ff", "另一处冷凝水滴，说明生成物中有水蒸气。", 4, false, BACK, 0.9),
        sphPart("tt_co2", "二氧化碳云", [-0.9, 4.2, 0], 0.42, "#c9d8de", "导出的 CO₂ 气体，通入澄清石灰水会使其变浑浊。", 4, false, UP, 0.4),
        sphPart("tt_lamp", "酒精灯灯体", [1.8, -2.0, 0], 0.85, "#b8c4cc", "酒精灯，提供加热所需热源，灯内装酒精。", 5, false, RIGHT, 0.9),
        cylPart("tt_wick", "灯芯", [1.8, -1.1, 0], 0.1, 0.6, "y", "#3b3b3b", "浸有酒精的灯芯，点燃后产生稳定火焰。", 5, false, UP),
        conePart("tt_flameOuter", "外焰", [1.8, -0.25, 0], 0.5, 1.4, "y", "#ff9a3c", "酒精灯外焰温度最高，应用外焰加热试管。", 3, false, UP, 0.85),
        conePart("tt_flameInner", "焰心", [1.8, -0.45, 0], 0.25, 0.8, "y", "#ffd24a", "火焰内层温度较低，呈淡蓝色。", 3, false, UP, 0.9),
        boxPart("tt_standBase", "铁架台底座", [-0.4, -2.9, 0], [4.2, 0.25, 2.4], "#4a5b66", "铁架台底座，保证加热装置稳定。", 6, false, DOWN),
        cylPart("tt_standPole", "铁架台立柱", [1.4, -0.6, -0.9], 0.1, 4.5, "y", "#8b98a3", "竖直支柱，用于固定试管夹。", 6, false, UP),
        // 夹臂要真的够到试管：试管壁 x 跨 -2.4~-0.6、立柱在 x=1.4，
        // （试管半径 0.62）原来 1.4 长的短臂两头都悬空，看起来是一块浮着的板。
        boxPart("tt_clamp", "试管夹", [-0.25, 1.2, -0.4], [3.4, 0.2, 0.3], "#7d8790", "铁夹夹持试管中上部，试管口略向下倾斜。", 6, false, LEFT)
      ],
      steps: [
        step("① 装填药品", "在干燥试管底部铺一层绿色碱式碳酸铜粉末，塞好带导管的橡皮塞。", ["tt_green", "tt_stopper", "tt_wall"], {}, ["tt_green", "tt_stopper", "tt_wall"]),
        step("② 点燃加热", "先预热试管，再用酒精灯外焰集中加热药品所在部位。", ["tt_flameOuter", "tt_flameInner", "tt_wick", "tt_lamp"], { "tt_flameOuter": [0, 0.15, 0] }, ["tt_flameOuter", "tt_flameInner", "tt_wick", "tt_lamp"]),
        step("③ 观察变化", "绿色粉末逐渐变成黑色，试管口出现水珠，证明生成 CuO 和 H₂O。", ["tt_black", "tt_water1", "tt_water2"], { "tt_black": [0, -0.1, 0] }, ["tt_black", "tt_water1", "tt_water2"]),
        step("④ 检验气体", "将导出的气体通入澄清石灰水，石灰水变浑浊，证明生成 CO₂。", ["tt_co2"], { "tt_co2": [-0.2, 0.2, 0] }, ["tt_co2"])
      ],
      notes: [
        "化学方程式：Cu₂(OH)₂CO₃ —Δ→ 2CuO + H₂O + CO₂↑，属于分解反应。",
        "试管口应略向下倾斜，防止冷凝水倒流至灼热处导致试管炸裂。",
        "黑色固体可用稀硫酸溶解得到蓝色硫酸铜溶液，从而验证氧化铜。"
      ]
    },

    // 3. 锥形瓶气体制备：CaCO3 + 2HCl → CaCl2 + H2O + CO2↑
    flask: {
      id: "flask",
      name: "锥形瓶气体制备装置",
      desc: "大理石与稀盐酸在锥形瓶中反应制取二氧化碳，经导管导入集气瓶并用石灰水检验。",
      equation: "CaCO3 + 2HCl → CaCl2 + H2O + CO2↑",
      type: "parts",
      title: "锥形瓶制气 · CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑",
      subtitle: "大理石与稀盐酸制取二氧化碳",
      baseYaw: -0.6,
      swing: 0.3,
      persp: 1,
      autorotate: true,
      parts: [
        // rTop=0.6 与瓶颈同半径，瓶身才收在瓶颈底部而不是缩成一个尖
        conePart("fk_wall", "锥形瓶壁", [-0.9, -0.3, 0], 2.0, 3.2, "y", "#9fb6c2", "锥形瓶外壳，剖切模式下隐藏以展示瓶内大理石与酸液。", 0, true, BACK, 0.3, 0.6),
        cylPart("fk_neck", "锥形瓶颈", [-0.9, 1.9, 0], 0.6, 1.4, "y", "#9fb6c2", "瓶口收窄的颈部，用橡皮塞密封并插入导气管。", 0, true, UP, 0.35),
        cylPart("fk_base", "锥形瓶底", [-0.9, -1.9, 0], 2.0, 0.15, "y", "#8ea7b5", "锥形瓶平底，可稳定放置在实验台上。", 0, true, DOWN, 0.45),
        // 液面半径跟着瓶壁收窄，不然液体会从瓶壁里穿出去
        conePart("fk_acid", "稀盐酸", [-0.9, -1.0, 0], 1.75, 1.9, "y", "#bfe3ef", "稀盐酸（HCl）为无色液体，与大理石反应生成 CO₂。", 1, false, UP, 0.6, 1.15),
        sphPart("fk_marble1", "大理石一", [-1.7, -1.4, 0.2], 0.4, "#d9d3c2", "块状大理石（主要成分 CaCO₃），颗粒状可加快反应。", 2, false, LEFT),
        sphPart("fk_marble2", "大理石二", [-0.2, -1.5, -0.2], 0.35, "#d9d3c2", "第二块大理石，与盐酸接触面持续产生气泡。", 2, false, RIGHT),
        sphPart("fk_marble3", "大理石三", [-0.8, -1.2, 0.7], 0.3, "#e2ddcf", "第三块大理石，反应后逐渐变小。", 2, false, FRONT),
        cylPart("fk_stopper", "双孔橡皮塞", [-0.9, 2.5, 0], 0.62, 0.4, "y", "#b07a4a", "密封瓶口并固定导气管，防止 CO₂ 逸散。", 2, false, UP),
        cylPart("fk_tube1", "导气管竖段", [-0.9, 3.05, 0], 0.12, 0.85, "y", "#9fb6c2", "导气管穿过橡皮塞的竖直段。", 3, false, UP),
        cylPart("fk_tube2", "导气管横段", [0.65, 3.45, 0], 0.12, 3.0, "x", "#9fb6c2", "导气管水平段，将 CO₂ 引向集气瓶上方。", 3, false, RIGHT),
        cylPart("fk_tube3", "导气管下降段", [2.2, 2.0, 0], 0.12, 2.9, "y", "#9fb6c2", "导管末端伸入集气瓶底部，便于向上排空气收集。", 3, false, DOWN),
        cylPart("fk_jar", "集气瓶壁", [2.2, -0.3, 0], 1.1, 3.0, "y", "#9fb6c2", "收集 CO₂ 的集气瓶，剖切模式下隐藏以观察气体。", 0, true, BACK, 0.32),
        cylPart("fk_jarBase", "集气瓶底", [2.2, -1.8, 0], 1.1, 0.15, "y", "#8ea7b5", "集气瓶厚玻璃底，支撑瓶内气体。", 0, true, DOWN, 0.45),
        cylPart("fk_jarLip", "集气瓶口", [2.2, 1.2, 0], 1.15, 0.12, "y", "#b6cad4", "集气瓶磨砂瓶口，便于盖玻璃片。", 0, true, UP, 0.5),
        cylPart("fk_co2", "二氧化碳气体", [2.2, -0.4, 0], 1.0, 2.2, "y", "#b9d4d9", "集气瓶内收集的 CO₂，密度比空气大，不支持燃烧。", 4, false, UP, 0.38),
        sphPart("fk_bub1", "气泡一", [-1.5, -0.7, 0.1], 0.16, "#e6f7ff", "大理石表面生成的 CO₂ 气泡。", 4, false, UP, 0.85),
        sphPart("fk_bub2", "气泡二", [-0.4, -0.6, -0.1], 0.14, "#e6f7ff", "气泡上升至液面后经导管导出。", 4, false, UP, 0.85),
        sphPart("fk_bub3", "气泡三", [-0.9, -0.4, 0.45], 0.13, "#e6f7ff", "反应持续进行，气泡不断产生。", 4, false, UP, 0.85),
        // 台面按「两只瓶的占地都在台上」定尺寸，不是随手拍一个宽高：
        // 锥形瓶 x=-0.9 半径 2.0（z 方向也占 ±2.0）、集气瓶 x=2.2 半径 1.1
        // → 台面 x 从 -3.0 到 3.6、z 从 -2.2 到 2.2，瓶底正好落在台面里。
        // 深度必须 ≥4.0，否则锥形瓶下半截会伸出台沿悬在空中（实测 2.1 深时
        // 瓶子像半挂在桌边）。台面顶面 -1.91 托住瓶底 -1.975。
        boxPart("fk_table", "实验台面", [0.3, -2.0, 0], [6.6, 0.18, 4.4], "#3f4d57", "放置锥形瓶与集气瓶的实验台。", 6, false, DOWN)
      ],
      steps: [
        step("① 加入大理石", "向锥形瓶中放入几块大理石，注意块状固体沿瓶壁缓缓滑入。", ["fk_marble1", "fk_marble2", "fk_marble3"], {}, ["fk_marble1", "fk_marble2", "fk_marble3", "fk_wall"]),
        step("② 倒入稀盐酸", "加入稀盐酸至浸没大理石，立即塞紧橡皮塞，观察大量气泡产生。", ["fk_acid", "fk_bub1", "fk_bub2", "fk_bub3"], { "fk_bub1": [0, 0.25, 0], "fk_bub2": [0, 0.25, 0] }, ["fk_acid", "fk_bub1", "fk_bub2", "fk_bub3", "fk_stopper"]),
        step("③ 收集气体", "CO₂ 经导管进入集气瓶底部，用向上排空气法收集。", ["fk_tube1", "fk_tube2", "fk_tube3", "fk_co2", "fk_jar"], {}, ["fk_tube1", "fk_tube2", "fk_tube3", "fk_co2", "fk_jar"]),
        step("④ 检验气体", "将气体通入澄清石灰水，石灰水变浑浊；瓶口木条熄灭说明已满。", ["fk_co2"], {}, ["fk_co2", "fk_jarLip"])
      ],
      notes: [
        "反应原理：CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂↑。",
        "不用稀硫酸代替稀盐酸：生成的微溶 CaSO₄ 会覆盖大理石表面阻碍反应。",
        "CO₂ 验满：将燃着的木条放在集气瓶口，若木条熄灭则已收集满。"
      ]
    },

    // 4. 燃烧匙：铁丝在氧气中燃烧 3Fe + 2O2 → Fe3O4
    burner: {
      id: "burner",
      name: "燃烧匙装置",
      desc: "系有火柴的螺旋铁丝在燃烧匙中点燃后伸入盛有氧气的集气瓶，火星四射生成四氧化三铁。",
      equation: "3Fe + 2O2 → Fe3O4",
      type: "parts",
      title: "燃烧匙 · 铁丝在氧气中燃烧",
      subtitle: "3Fe + 2O₂ → Fe₃O₄",
      baseYaw: -0.55,
      swing: 0.26,
      persp: 1,
      autorotate: true,
      parts: [
        cylPart("bn_jarWall", "集气瓶壁", [0, 0, 0], 2.0, 4.2, "y", "#9fb6c2", "盛装氧气的集气瓶，剖切模式下隐藏以观察燃烧现象。", 0, true, BACK, 0.3),
        cylPart("bn_jarBase", "集气瓶底", [0, -2.1, 0], 2.0, 0.18, "y", "#8ea7b5", "集气瓶底部预先放少量水或细沙。", 0, true, DOWN, 0.45),
        cylPart("bn_jarLip", "集气瓶口", [0, 2.1, 0], 2.08, 0.14, "y", "#b6cad4", "集气瓶瓶口，燃烧匙由此伸入瓶内。", 0, true, UP, 0.5),
        cylPart("bn_oxygen", "氧气", [0, 0, 0], 1.85, 3.8, "y", "#9fd8ef", "瓶内装满氧气，浓度高于空气使铁丝剧烈燃烧。", 1, false, RIGHT, 0.32),
        cylPart("bn_water", "瓶底水层", [0, -1.8, 0], 1.85, 0.35, "y", "#7fb8d6", "瓶底少量水吸收热量，防止熔融物溅落炸裂瓶底。", 1, false, DOWN, 0.65),
        cylPart("bn_spoonHandle", "燃烧匙柄", [0.9, 1.5, 0], 0.09, 3.0, "y", "#8b98a3", "金属长柄，手持端在瓶外，便于将燃烧匙伸入瓶内。", 2, false, RIGHT),
        sphPart("bn_spoonCup", "燃烧匙勺", [0, -0.2, 0], 0.45, "#7d8790", "燃烧匙前端小勺，固定螺旋状铁丝。", 2, false, DOWN),
        cylPart("bn_wire1", "螺旋铁丝一", [-0.2, 0.2, 0], 0.08, 1.2, "y", "#b0b6bd", "绕成螺旋状的细铁丝，增大与氧气的接触面积。", 2, false, UP),
        cylPart("bn_wire2", "螺旋铁丝二", [-0.15, 0.6, 0.2], 0.07, 0.9, "x", "#b0b6bd", "铁丝螺旋的第二段，预热后红热燃烧。", 2, false, RIGHT),
        cylPart("bn_wire3", "螺旋铁丝三", [-0.15, 0.9, -0.1], 0.07, 0.9, "z", "#b8bec6", "铁丝螺旋的第三段，末端系火柴引燃。", 2, false, BACK),
        conePart("bn_flame", "燃烧火焰", [0, 0.5, 0], 0.5, 1.1, "y", "#ffd15c", "铁丝在氧气中剧烈燃烧产生的明亮火焰。", 3, false, UP, 0.9),
        sphPart("bn_spark1", "火星一", [-0.7, 0.9, 0.3], 0.15, "#ffb347", "四射的火星，是铁燃烧时高温熔融颗粒飞溅。", 3, false, LEFT, 0.95),
        sphPart("bn_spark2", "火星二", [0.8, 1.1, -0.2], 0.14, "#ffb347", "向右侧飞溅的火星，体现反应的剧烈程度。", 3, false, RIGHT, 0.95),
        sphPart("bn_spark3", "火星三", [0.3, 1.5, 0.5], 0.12, "#ffcb66", "向上飞溅的火星，伴随放出大量热。", 3, false, UP, 0.95),
        sphPart("bn_spark4", "火星四", [-0.5, 1.6, -0.4], 0.11, "#ffcb66", "瓶内四处飞散的火星，燃烧持续进行。", 3, false, BACK, 0.95),
        sphPart("bn_fe3o4", "四氧化三铁", [0, -1.25, 0], 0.4, "#2a2a30", "生成的黑色固体 Fe₃O₄，熔融后落入瓶底水中。", 4, false, DOWN),
        boxPart("bn_table", "实验台面", [0, -2.3, 0], [5.4, 0.22, 3.0], "#3f4d57", "放置集气瓶的实验台。", 5, false, DOWN)
      ],
      steps: [
        step("① 盛放氧气", "在集气瓶中装满氧气，瓶底预先放入少量水或铺一层细沙。", ["bn_oxygen", "bn_water", "bn_jarWall"], {}, ["bn_oxygen", "bn_water", "bn_jarWall"]),
        step("② 点燃铁丝", "将铁丝绕成螺旋状并在末端系火柴，点燃后待火柴快燃尽时伸入瓶中。", ["bn_spoonCup", "bn_spoonHandle", "bn_wire1", "bn_wire2", "bn_wire3", "bn_flame"], {}, ["bn_spoonCup", "bn_spoonHandle", "bn_wire1", "bn_wire2", "bn_wire3", "bn_flame"]),
        step("③ 观察火星", "铁丝在氧气中剧烈燃烧，火星四射，放出大量热。", ["bn_spark1", "bn_spark2", "bn_spark3", "bn_spark4"], { "bn_spark1": [-0.1, 0.1, 0], "bn_spark2": [0.1, 0.1, 0] }, ["bn_spark1", "bn_spark2", "bn_spark3", "bn_spark4"]),
        step("④ 观察产物", "燃烧结束，瓶底生成黑色固体四氧化三铁。", ["bn_fe3o4"], { "bn_fe3o4": [0, -0.15, 0] }, ["bn_fe3o4"])
      ],
      notes: [
        "化学方程式：3Fe + 2O₂ —点燃→ Fe₃O₄，产物是黑色四氧化三铁而非氧化铁。",
        "瓶底放少量水或细沙，防止高温熔融物溅落使集气瓶炸裂。",
        "铁丝绕成螺旋状并系火柴引燃，待火柴快燃尽时再伸入氧气瓶。"
      ]
    }
  };

  // ---------- 关键词匹配规则（ES5 正则） ----------
  var RULES = [
    {
      id: "beaker",
      strong: [/烧杯/, /锌粒/i, /稀硫酸/, /硫酸锌/, /ZnSO.?4/i, /H.?2SO.?4/i],
      medium: [/锌/, /气泡/, /氢气/, /H.?2/i, /置换/],
      weak: [/硫酸/, /酸/, /溶解/]
    },
    {
      id: "testtube",
      strong: [/试管/, /碱式碳酸铜/, /铜绿/, /Cu.?2\(OH\).?2CO.?3/i],
      medium: [/加热/, /受热/, /分解/, /酒精灯/, /氧化铜/, /CuO/i],
      weak: [/黑色固体/, /水珠/, /二氧化碳/]
    },
    {
      id: "flask",
      strong: [/锥形瓶/, /大理石/, /碳酸钙/, /CaCO.?3/i],
      medium: [/稀盐酸/, /二氧化碳/, /CO.?2/i, /导管/, /集气瓶/, /石灰水/],
      weak: [/盐酸/, /气体制备/, /氯化钙/]
    },
    {
      id: "burner",
      strong: [/铁丝/, /燃烧匙/, /四氧化三铁/, /Fe.?3O.?4/i],
      medium: [/氧气/, /火星/, /剧烈燃烧/, /O.?2/i],
      weak: [/燃烧/, /集气瓶/, /螺旋/]
    }
  ];

  function countHit(text, regs) {
    var n = 0;
    for (var i = 0; i < regs.length; i++) {
      if (regs[i].test(text)) n++;
    }
    return n;
  }

  function match(question) {
    var q = String(question === null || question === undefined ? "" : question);
    var bestId = null;
    var bestScore = 0;
    for (var i = 0; i < RULES.length; i++) {
      var rule = RULES[i];
      var score = countHit(q, rule.strong) * 3 + countHit(q, rule.medium) * 2 + countHit(q, rule.weak) * 1;
      if (score > bestScore) {
        bestScore = score;
        bestId = rule.id;
      }
    }
    var level = bestScore >= 3 ? "exact" : (bestScore > 0 ? "near" : "none");
    return {
      device: level === "none" ? null : bestId,
      level: level,
      score: bestScore
    };
  }

  function build(deviceOrId) {
    var key = deviceOrId;
    if (deviceOrId && typeof deviceOrId === "object") key = deviceOrId.id;
    var scene = DEVICES[key];
    if (!scene) return null;
    return JSON.parse(JSON.stringify(scene));
  }

  var api = {
    version: VERSION,
    DEVICES: DEVICES,
    match: match,
    build: build
  };

  if (typeof module !== "undefined" && module && module.exports) {
    module.exports = api;
  }
  global.HWSceneLab = api;
})(typeof window !== "undefined" ? window : this);
