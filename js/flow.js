/* js/flow.js —— 化工流程题模块（纯前端 ES5，file:// 可直接运行）
 *
 * 暴露 window.HWFlow：
 *   version: "1.0"
 *   PROBLEMS: 5 个流程题对象
 *   match(question)          -> { problem: p|null, level: exact|near|none, score: n }
 *   verifyProblem(problem)   -> [allOk, checksArray]
 *   render(problem)          -> 完整自包含 HTML 字符串
 *   _tpl()                   -> 模板源码字符串（window.HWTemplates.flow，可能为空）
 *
 * 所有带 equation 的步骤都用 window.HWCore.verifyEquationBalanced 验真；
 * 非氧化还原步骤一律 oxidationStates:[]、electrons:0。
 * 模板源码在构建时由 _build_tpl.js 注入 window.HWTemplates.flow，
 * 本文件不 fetch（file:// 下 fetch 不可用）。
 */
(function (global) {
  'use strict';

  var C = global.HWCore;

  // ---------------- 5 个经典化工流程题 ----------------
  var PROBLEMS = [
    {
      id: 'flow_alumina',
      name: '从铝土矿提纯氧化铝并电解制铝',
      category: '化工流程',
      keywords: ['铝土矿', '氧化铝', '电解铝', 'Al2O3', '拜耳法', '偏铝酸钠', 'Al2O₃', '电解制铝'],
      rawQuestion: '以铝土矿（主要成分 Al2O3，含 Fe2O3、SiO2 杂质）为原料制备金属铝：铝土矿经粉碎后用过量 NaOH 溶液加热溶解，过滤除去不溶的 Fe2O3；滤液通入过量 CO2 得 Al(OH)3 沉淀，灼烧得 Al2O3，最后电解熔融 Al2O3 制得金属铝。写出各步方程式并说明除杂原理。',
      brief: '粉碎 → 碱溶 → 过滤 → 碳酸化 → 灼烧 → 电解，逐步除杂并富集铝元素。',
      steps: [
        {
          id: 's1', title: '粉碎', type: '操作',
          input: ['铝土矿'], output: ['矿粉'], condition: '机械粉碎',
          purpose: '增大固体表面积，加快后续碱溶速率，提高铝的浸出率',
          note: '物理变化；Fe2O3、SiO2 随矿粉一起进入下一步。'
        },
        {
          id: 's2', title: '碱溶', type: '反应',
          input: ['Al2O3', 'NaOH'], output: ['NaAlO2', 'H2O'],
          condition: '过量 NaOH 溶液、加热',
          purpose: '利用 Al2O3 的两性，把铝转化为可溶的偏铝酸钠进入滤液，与不溶于强碱的 Fe2O3 分离',
          equation: {
            reactants: ['Al2O3', 'NaOH'], products: ['NaAlO2', 'H2O'],
            equationText: 'Al2O3 + 2NaOH = 2NaAlO2 + H2O',
            oxidationStates: [], electrons: 0
          },
          note: 'SiO2 也会与 NaOH 反应生成 Na2SiO3，工业上需进一步除硅；此处仅讨论铝的富集主线。'
        },
        {
          id: 's3', title: '过滤', type: '操作',
          input: ['碱溶浆料'], output: ['NaAlO2 滤液', 'Fe2O3 滤渣'],
          condition: '趁热过滤',
          purpose: '固液分离：Fe2O3 不溶于强碱成为滤渣除去，铝以 NaAlO2 形式留在滤液中',
          note: '滤渣的主要成分是 Fe2O3（红棕色）。'
        },
        {
          id: 's4', title: '碳酸化', type: '反应',
          input: ['NaAlO2', 'CO2', 'H2O'], output: ['Al(OH)3', 'NaHCO3'],
          condition: '向滤液中通入过量 CO2',
          purpose: 'CO2 与偏铝酸根反应生成 Al(OH)3 沉淀，使铝从溶液中析出',
          equation: {
            reactants: ['NaAlO2', 'CO2', 'H2O'], products: ['Al(OH)3', 'NaHCO3'],
            equationText: 'NaAlO2 + CO2 + 2H2O = Al(OH)3↓ + NaHCO3',
            oxidationStates: [], electrons: 0
          },
          note: '生成白色胶状 Al(OH)3 沉淀；通入过量 CO2 可避免生成 Na2CO3 造成碱性过强。'
        },
        {
          id: 's5', title: '灼烧', type: '反应',
          input: ['Al(OH)3'], output: ['Al2O3', 'H2O'],
          condition: '高温灼烧',
          purpose: '使 Al(OH)3 分解，得到可供电解的纯净 Al2O3',
          equation: {
            reactants: ['Al(OH)3'], products: ['Al2O3', 'H2O'],
            equationText: '2Al(OH)3 = Al2O3 + 3H2O（高温）',
            oxidationStates: [], electrons: 0
          },
          note: '现象：白色沉淀失水，生成白色粉末状 Al2O3。'
        },
        {
          id: 's6', title: '电解', type: '反应',
          input: ['Al2O3'], output: ['Al', 'O2'],
          condition: '熔融 Al2O3（冰晶石作熔剂），通电',
          purpose: '电解熔融氧化铝，使 Al3+ 在阴极还原为金属铝',
          equation: {
            reactants: ['Al2O3'], products: ['Al', 'O2'],
            equationText: '2Al2O3(熔融) = 4Al + 3O2↑（通电）',
            oxidationStates: [
              { element: 'Al', before: 3, after: 0, changed: '降低', atoms: 4 },
              { element: 'O', before: -2, after: 0, changed: '升高', atoms: 6 }
            ],
            electrons: 12
          },
          note: '阴极：Al3+ + 3e⁻ → Al；阳极：2O2⁻ − 4e⁻ → O2↑。冰晶石降低 Al2O3 熔点。'
        }
      ],
      knowledge: ['两性氧化物', 'Al(OH)3 的两性', '过滤与除杂', '电解熔融盐', '冰晶石作熔剂'],
      mistakes: [
        '把 Al2O3 当碱性氧化物用酸溶，导致 Fe2O3 一起溶解而无法分离',
        '电解 AlCl3 溶液制铝（AlCl3 是共价化合物，应电解熔融 Al2O3）',
        '向偏铝酸钠滤液中通入少量 CO2：应通入过量 CO2 才得到 Al(OH)3'
      ],
      stepsExplain: [
        '第一步粉碎只增大接触面积，不改变物质组成，目的是加快后续碱溶速率。',
        '第二步碱溶利用 Al2O3 的两性：Al2O3 + 2NaOH = 2NaAlO2 + H2O，铝变为可溶盐进入溶液。',
        '第三步过滤利用 Fe2O3 不溶于强碱的性质，把铁杂质作为滤渣除去。',
        '第四步碳酸化：NaAlO2 + CO2 + 2H2O = Al(OH)3↓ + NaHCO3，铝重新以沉淀形式析出。',
        '第五步灼烧：2Al(OH)3 = Al2O3 + 3H2O，得到纯净 Al2O3。',
        '第六步电解熔融 Al2O3：2Al2O3 = 4Al + 3O2↑，Al 由 +3 价降到 0 价，每生成 4 mol Al 转移 12 mol 电子。'
      ]
    },
    {
      id: 'flow_sulfuric_acid',
      name: '工业制硫酸（接触法）',
      category: '化工流程',
      keywords: ['制硫酸', '制备硫酸', '工业制硫酸', '接触法', 'FeS2', '黄铁矿', 'SO2', 'SO3', '吸收塔'],
      rawQuestion: '以黄铁矿（FeS2）为原料用接触法制硫酸：FeS2 在空气中焙烧生成 Fe2O3 和 SO2；SO2 经净化后在催化剂（V2O5）和加热条件下与 O2 反应生成 SO3；SO3 在吸收塔中用 98.3% 浓硫酸吸收得到发烟硫酸，再加水稀释成硫酸。写出各步方程式。',
      brief: '焙烧 → 净化 → 接触氧化 → 吸收 → 稀释，核心是 SO2 催化氧化为 SO3。',
      steps: [
        {
          id: 's1', title: '焙烧', type: '反应',
          input: ['FeS2', 'O2'], output: ['Fe2O3', 'SO2'],
          condition: '高温焙烧（沸腾炉）',
          purpose: '把黄铁矿中的硫氧化为 SO2，为后续接触氧化提供原料气',
          equation: {
            reactants: ['FeS2', 'O2'], products: ['Fe2O3', 'SO2'],
            equationText: '4FeS2 + 11O2 = 2Fe2O3 + 8SO2（高温）',
            oxidationStates: [
              { element: 'S', before: -1, after: 4, changed: '升高', atoms: 8 },
              { element: 'Fe', before: 2, after: 3, changed: '升高', atoms: 4 },
              { element: 'O', before: 0, after: -2, changed: '降低', atoms: 22 }
            ],
            electrons: 44
          },
          note: 'FeS2 中 Fe 为 +2、S 为 −1（过硫键）；现象：产生有刺激性气味的气体，炉渣呈红棕色。'
        },
        {
          id: 's2', title: '净化', type: '操作',
          input: ['炉气（含 SO2、O2、粉尘、砷硒化合物）'], output: ['净化后的 SO2 与 O2 混合气'],
          condition: '除尘、洗涤、干燥',
          purpose: '除去粉尘和砷、硒杂质，防止催化剂中毒；干燥气体避免形成酸雾',
          note: '催化剂 V2O5 对杂质敏感，净化是接触氧化的必要前置步骤。'
        },
        {
          id: 's3', title: '接触氧化', type: '反应',
          input: ['SO2', 'O2'], output: ['SO3'],
          condition: 'V2O5 催化剂、400~500 ℃、常压',
          purpose: '在催化剂表面把 SO2 氧化为 SO3，这是制硫酸的核心反应',
          equation: {
            reactants: ['SO2', 'O2'], products: ['SO3'],
            equationText: '2SO2 + O2 ⇌ 2SO3（V2O5，加热）',
            oxidationStates: [
              { element: 'S', before: 4, after: 6, changed: '升高', atoms: 2 },
              { element: 'O', before: 0, after: -2, changed: '降低', atoms: 2 }
            ],
            electrons: 4
          },
          note: '可逆放热反应；常压即可获得较高转化率，加压经济效益不明显。'
        },
        {
          id: 's4', title: '吸收', type: '操作',
          input: ['SO3', '浓 H2SO4（98.3%）'], output: ['发烟硫酸（H2S2O7 等）'],
          condition: '吸收塔，用 98.3% 浓硫酸逆流吸收',
          purpose: 'SO3 直接溶于水会形成酸雾、吸收效率低，用浓硫酸吸收更充分',
          note: '不用水直接吸收 SO3；不用 NaOH 等碱液，否则引入杂质且成本高。'
        },
        {
          id: 's5', title: '稀释', type: '反应',
          input: ['SO3', 'H2O'], output: ['H2SO4'],
          condition: '发烟硫酸加适量水稀释',
          purpose: '把发烟硫酸配成所需浓度的商品硫酸',
          equation: {
            reactants: ['SO3', 'H2O'], products: ['H2SO4'],
            equationText: 'SO3 + H2O = H2SO4',
            oxidationStates: [], electrons: 0
          },
          note: '工业上稀释时把发烟硫酸缓慢加入水中并搅拌散热，切勿反向倾倒。'
        }
      ],
      knowledge: ['接触法制硫酸', 'SO2 的催化氧化', '可逆反应与平衡移动', '催化剂与中毒', '浓硫酸吸收 SO3'],
      mistakes: [
        '把 SO2 氧化写成 SO2 + O2 = SO3（未配平，正确为 2SO2 + O2 ⇌ 2SO3）',
        '用水直接吸收 SO3（会形成酸雾，吸收效率低）',
        '认为接触氧化需要高压（常压转化率已很高，加压不经济）'
      ],
      stepsExplain: [
        '第一步焙烧：4FeS2 + 11O2 = 2Fe2O3 + 8SO2，注意 FeS2 中 S 为 −1 价，配平系数易错。',
        '第二步净化除去粉尘和砷硒化合物，防止 V2O5 催化剂中毒。',
        '第三步接触氧化：2SO2 + O2 ⇌ 2SO3，V2O5 催化、400~500 ℃，是可逆放热反应。',
        '第四步用 98.3% 浓硫酸吸收 SO3，避免直接用水产生酸雾。',
        '第五步 SO3 + H2O = H2SO4，工业上以稀释发烟硫酸的方式完成。'
      ]
    },
    {
      id: 'flow_feso4',
      name: '废铁屑制备硫酸亚铁铵（FeSO4·7H2O）',
      category: '化工流程',
      keywords: ['废铁屑', '硫酸亚铁', 'FeSO4', '绿矾', '摩尔盐', '七水合硫酸亚铁'],
      rawQuestion: '用废铁屑（含少量铁锈 Fe2O3）制备 FeSO4·7H2O：先用 Na2CO3 溶液煮洗去油污，再加入稀硫酸溶解，过滤除去不溶杂质；滤液蒸发浓缩、冷却结晶、过滤洗涤得 FeSO4·7H2O 晶体。写出主要反应方程式并说明操作要点。',
      brief: '除油污 → 酸溶 → 过滤 → 蒸发浓缩 → 冷却结晶 → 洗涤，全程防止 Fe2+ 被氧化。',
      steps: [
        {
          id: 's1', title: '除油污', type: '操作',
          input: ['废铁屑', 'Na2CO3 溶液'], output: ['洁净铁屑'],
          condition: 'Na2CO3 溶液加热煮沸',
          purpose: '利用碳酸钠水解呈碱性，去除铁屑表面的油污',
          note: '碱性条件去油污；随后须用水洗净残留碱液。'
        },
        {
          id: 's2', title: '酸溶', type: '反应',
          input: ['Fe', 'H2SO4'], output: ['FeSO4', 'H2'],
          condition: '稀硫酸、加热（铁屑过量）',
          purpose: '使铁与稀硫酸反应生成 FeSO4；铁屑过量可保证酸耗尽并抑制 Fe2+ 被氧化',
          equation: {
            reactants: ['Fe', 'H2SO4'], products: ['FeSO4', 'H2'],
            equationText: 'Fe + H2SO4 = FeSO4 + H2↑',
            oxidationStates: [
              { element: 'Fe', before: 0, after: 2, changed: '升高', atoms: 1 },
              { element: 'H', before: 1, after: 0, changed: '降低', atoms: 2 }
            ],
            electrons: 2
          },
          note: '现象：铁屑溶解，产生无色气泡（H2），溶液由无色变为浅绿色（Fe2+）。'
        },
        {
          id: 's3', title: '除铁锈', type: '反应',
          input: ['Fe2O3', 'H2SO4'], output: ['Fe2(SO4)3', 'H2O'],
          condition: '稀硫酸',
          purpose: '把铁锈溶解为 Fe3+，随后由过量铁屑还原为 Fe2+，避免产品中混有 Fe3+',
          equation: {
            reactants: ['Fe2O3', 'H2SO4'], products: ['Fe2(SO4)3', 'H2O'],
            equationText: 'Fe2O3 + 3H2SO4 = Fe2(SO4)3 + 3H2O',
            oxidationStates: [], electrons: 0
          },
          note: '铁锈与酸反应不产生气体；溶液呈黄色（Fe3+），遇过量铁屑即被还原。'
        },
        {
          id: 's4', title: '还原 Fe3+', type: '反应',
          input: ['Fe', 'Fe2(SO4)3'], output: ['FeSO4'],
          condition: '过量铁屑、酸性溶液',
          purpose: '把铁锈溶解产生的 Fe3+ 全部还原为 Fe2+，保证产品纯度',
          equation: {
            reactants: ['Fe', 'Fe2(SO4)3'], products: ['FeSO4'],
            equationText: 'Fe + Fe2(SO4)3 = 3FeSO4',
            oxidationStates: [
              { element: 'Fe', before: 0, after: 2, changed: '升高', atoms: 1 },
              { element: 'Fe', before: 3, after: 2, changed: '降低', atoms: 2 }
            ],
            electrons: 2
          },
          note: '归中反应：单质铁把 Fe3+ 还原为 Fe2+，自身也被氧化为 Fe2+。'
        },
        {
          id: 's5', title: '过滤', type: '操作',
          input: ['酸溶浆料'], output: ['FeSO4 滤液', '不溶杂质'],
          condition: '趁热过滤',
          purpose: '除去过量铁屑和不溶性杂质，得到澄清的浅绿色 FeSO4 溶液',
          note: '滤渣为剩余铁屑及不溶杂质。'
        },
        {
          id: 's6', title: '结晶', type: '操作',
          input: ['FeSO4 滤液'], output: ['FeSO4·7H2O 晶体'],
          condition: '蒸发浓缩、冷却结晶、过滤、用乙醇洗涤、低温干燥',
          purpose: '利用 FeSO4 溶解度随温度降低显著减小的性质析出七水合晶体',
          equation: {
            reactants: ['FeSO4', 'H2O'], products: ['FeSO4·7H2O'],
            equationText: 'FeSO4 + 7H2O = FeSO4·7H2O',
            oxidationStates: [], electrons: 0
          },
          note: '必须避免蒸干和高温：Fe2+ 易被空气中 O2 氧化为 Fe3+，晶体受热易失水。'
        }
      ],
      knowledge: ['Fe2+ 的还原性', 'Fe3+ 与 Fe 的归中反应', '结晶水合物', '蒸发浓缩与冷却结晶', '防氧化操作'],
      mistakes: [
        '用过量稀硫酸使铁屑完全溶解（应铁屑过量，防止 Fe2+ 被氧化并减少 Fe3+）',
        '认为铁锈与稀硫酸反应生成 FeSO4（先生成 Fe2(SO4)3，再被 Fe 还原为 FeSO4）',
        '蒸发时加热至干（Fe2+ 会被氧化，晶体失去结晶水）'
      ],
      stepsExplain: [
        '第一步用 Na2CO3 碱性溶液煮洗，利用水解产生的 OH⁻ 去除油污。',
        '第二步酸溶：Fe + H2SO4 = FeSO4 + H2↑，铁屑过量可保证酸完全消耗并抑制 Fe2+ 氧化。',
        '第三步铁锈与酸反应：Fe2O3 + 3H2SO4 = Fe2(SO4)3 + 3H2O，生成 Fe3+。',
        '第四步过量铁屑把 Fe3+ 还原：Fe + Fe2(SO4)3 = 3FeSO4，属于归中反应。',
        '第五步过滤除去剩余铁屑与不溶杂质，得到浅绿色 FeSO4 溶液。',
        '第六步蒸发浓缩、冷却结晶得 FeSO4·7H2O；操作全程要隔绝空气、避免高温。'
      ]
    },
    {
      id: 'flow_magnesium',
      name: '海水提镁（Mg(OH)2 → MgCl2 → 电解）',
      category: '化工流程',
      keywords: ['海水提镁', 'Mg(OH)2', 'MgCl2', '电解镁', '贝壳', '石灰乳'],
      rawQuestion: '海水中含 Mg2+，工业上用贝壳（CaCO3）制石灰乳作沉淀剂：石灰乳与海水中的 MgCl2 反应生成 Mg(OH)2 沉淀；沉淀过滤后用盐酸溶解得 MgCl2 溶液，蒸发浓缩、冷却结晶得 MgCl2·6H2O，在 HCl 气流中脱水得无水 MgCl2，最后电解熔融 MgCl2 制得金属镁。写出各步方程式。',
      brief: '贝壳煅烧 → 制石灰乳 → 沉淀 Mg(OH)2 → 盐酸溶解 → 脱水 → 电解熔融 MgCl2。',
      steps: [
        {
          id: 's1', title: '煅烧贝壳', type: '反应',
          input: ['CaCO3'], output: ['CaO', 'CO2'],
          condition: '高温煅烧',
          purpose: '把贝壳中的碳酸钙分解为 CaO，为制备石灰乳提供原料',
          equation: {
            reactants: ['CaCO3'], products: ['CaO', 'CO2'],
            equationText: 'CaCO3 = CaO + CO2↑（高温）',
            oxidationStates: [], electrons: 0
          },
          note: '分解反应；生成的 CO2 可回收利用。'
        },
        {
          id: 's2', title: '制石灰乳', type: '反应',
          input: ['CaO', 'H2O'], output: ['Ca(OH)2'],
          condition: '加水消化',
          purpose: '把 CaO 转化为 Ca(OH)2 乳浊液，作为沉淀 Mg2+ 的碱源，成本低于 NaOH',
          equation: {
            reactants: ['CaO', 'H2O'], products: ['Ca(OH)2'],
            equationText: 'CaO + H2O = Ca(OH)2',
            oxidationStates: [], electrons: 0
          },
          note: '放热反应；石灰乳比石灰水浓度大，更适合工业沉淀。'
        },
        {
          id: 's3', title: '沉淀', type: '反应',
          input: ['MgCl2', 'Ca(OH)2'], output: ['Mg(OH)2', 'CaCl2'],
          condition: '向海水中加入石灰乳',
          purpose: '使 Mg2+ 转化为难溶的 Mg(OH)2 沉淀，从海水中分离富集镁',
          equation: {
            reactants: ['MgCl2', 'Ca(OH)2'], products: ['Mg(OH)2', 'CaCl2'],
            equationText: 'MgCl2 + Ca(OH)2 = Mg(OH)2↓ + CaCl2',
            oxidationStates: [], electrons: 0
          },
          note: '利用 Mg(OH)2 溶解度比 Ca(OH)2 小得多；现象：生成白色沉淀。'
        },
        {
          id: 's4', title: '过滤与溶解', type: '反应',
          input: ['Mg(OH)2', 'HCl'], output: ['MgCl2', 'H2O'],
          condition: '过滤洗涤沉淀后加盐酸',
          purpose: '把 Mg(OH)2 转化为可溶的 MgCl2，得到较纯的氯化镁溶液',
          equation: {
            reactants: ['Mg(OH)2', 'HCl'], products: ['MgCl2', 'H2O'],
            equationText: 'Mg(OH)2 + 2HCl = MgCl2 + 2H2O',
            oxidationStates: [], electrons: 0
          },
          note: '中和反应，沉淀溶解，溶液无色。'
        },
        {
          id: 's5', title: '脱水', type: '反应',
          input: ['MgCl2·6H2O'], output: ['MgCl2', 'H2O'],
          condition: '在 HCl 气流中加热脱水',
          purpose: '除去结晶水得到无水 MgCl2；HCl 气流抑制 MgCl2 水解生成 MgO',
          equation: {
            reactants: ['MgCl2·6H2O'], products: ['MgCl2', 'H2O'],
            equationText: 'MgCl2·6H2O = MgCl2 + 6H2O（HCl 气流中加热）',
            oxidationStates: [], electrons: 0
          },
          note: '直接加热 MgCl2·6H2O 会水解生成 MgO（或 Mg(OH)Cl），必须在 HCl 气氛中脱水。'
        },
        {
          id: 's6', title: '电解', type: '反应',
          input: ['MgCl2'], output: ['Mg', 'Cl2'],
          condition: '电解熔融无水 MgCl2',
          purpose: '电解熔融氯化镁，在阴极得到金属镁，阳极得到氯气',
          equation: {
            reactants: ['MgCl2'], products: ['Mg', 'Cl2'],
            equationText: 'MgCl2(熔融) = Mg + Cl2↑（通电）',
            oxidationStates: [
              { element: 'Mg', before: 2, after: 0, changed: '降低', atoms: 1 },
              { element: 'Cl', before: -1, after: 0, changed: '升高', atoms: 2 }
            ],
            electrons: 2
          },
          note: '阴极：Mg2+ + 2e⁻ → Mg；阳极：2Cl⁻ − 2e⁻ → Cl2↑。不能电解 MgCl2 溶液（会析出 H2）。'
        }
      ],
      knowledge: ['沉淀溶解平衡', '贝壳制石灰乳', '结晶水合物脱水', '抑制水解', '电解熔融盐'],
      mistakes: [
        '电解 MgCl2 溶液制镁（阴极析出 H2，应电解熔融无水 MgCl2）',
        '直接加热 MgCl2·6H2O 脱水（会水解生成 MgO，应在 HCl 气流中脱水）',
        '用 NaOH 代替石灰乳沉淀 Mg2+（工业成本过高，石灰乳来自贝壳更经济）'
      ],
      stepsExplain: [
        '第一步煅烧贝壳：CaCO3 = CaO + CO2↑，得到 CaO。',
        '第二步消化：CaO + H2O = Ca(OH)2，制成便宜的石灰乳。',
        '第三步沉淀：MgCl2 + Ca(OH)2 = Mg(OH)2↓ + CaCl2，利用溶解度差异富集镁。',
        '第四步溶解：Mg(OH)2 + 2HCl = MgCl2 + 2H2O，得到氯化镁溶液。',
        '第五步在 HCl 气流中加热 MgCl2·6H2O 脱水，防止水解生成 MgO。',
        '第六步电解熔融 MgCl2：MgCl2 = Mg + Cl2↑，Mg 由 +2 价降到 0 价，转移 2 mol 电子。'
      ]
    },
    {
      id: 'flow_ammonia',
      name: '工业合成氨（哈伯法）',
      category: '化工流程',
      keywords: ['合成氨', '哈伯法', 'N2', 'H2', 'NH3', '氨气', '铁触媒'],
      rawQuestion: '工业上用氮气和氢气合成氨：以煤和水为原料制取氢气（C + H2O → CO + H2，CO + H2O → CO2 + H2），空气分离得氮气；N2 与 H2 按 1:3 混合，经净化后在铁触媒、400~500 ℃、20~50 MPa 条件下反应生成 NH3，冷凝分离液氨，未反应气体循环使用。写出主要方程式。',
      brief: '造气 → 净化 → 压缩 → 催化合成 → 冷凝分离 → 循环，核心是可逆反应 N2 + 3H2 ⇌ 2NH3。',
      steps: [
        {
          id: 's1', title: '造气（制 H2）', type: '反应',
          input: ['C', 'H2O'], output: ['CO', 'H2'],
          condition: '高温（水蒸气与炽热碳反应）',
          purpose: '以煤和水蒸气为原料制取氢气，提供合成氨所需的 H2',
          equation: {
            reactants: ['C', 'H2O'], products: ['CO', 'H2'],
            equationText: 'C + H2O(g) = CO + H2（高温）',
            oxidationStates: [
              { element: 'C', before: 0, after: 2, changed: '升高', atoms: 1 },
              { element: 'H', before: 1, after: 0, changed: '降低', atoms: 2 }
            ],
            electrons: 2
          },
          note: '水煤气反应，生成的 CO 还可进一步变换制氢。'
        },
        {
          id: 's2', title: 'CO 变换', type: '反应',
          input: ['CO', 'H2O'], output: ['CO2', 'H2'],
          condition: '催化剂、加热',
          purpose: '把 CO 中的化学能进一步转化为 H2，同时便于除去 CO2',
          equation: {
            reactants: ['CO', 'H2O'], products: ['CO2', 'H2'],
            equationText: 'CO + H2O(g) = CO2 + H2（催化剂、加热）',
            oxidationStates: [
              { element: 'C', before: 2, after: 4, changed: '升高', atoms: 1 },
              { element: 'H', before: 1, after: 0, changed: '降低', atoms: 2 }
            ],
            electrons: 2
          },
          note: 'C 由 +2 升到 +4，水被还原为 H2；CO2 可被碱液或变压吸附除去。'
        },
        {
          id: 's3', title: '净化与压缩', type: '操作',
          input: ['N2（空分）', 'H2（造气）'], output: ['洁净的 N2 与 H2 混合气（1:3）'],
          condition: '除去 CO、CO2、H2S 等杂质后压缩至 20~50 MPa',
          purpose: '除去使催化剂中毒的杂质；高压有利于平衡向生成 NH3 的方向移动并提高速率',
          note: 'N2 与 H2 体积比控制在 1:3，符合化学计量比。'
        },
        {
          id: 's4', title: '催化合成', type: '反应',
          input: ['N2', 'H2'], output: ['NH3'],
          condition: '铁触媒、400~500 ℃、20~50 MPa',
          purpose: '在催化剂和高压条件下使 N2 与 H2 化合生成氨，是哈伯法的核心反应',
          equation: {
            reactants: ['N2', 'H2'], products: ['NH3'],
            equationText: 'N2 + 3H2 ⇌ 2NH3（铁触媒、高温高压）',
            oxidationStates: [
              { element: 'N', before: 0, after: -3, changed: '降低', atoms: 2 },
              { element: 'H', before: 0, after: 1, changed: '升高', atoms: 6 }
            ],
            electrons: 6
          },
          note: '可逆、放热、气体分子数减小的反应；低温高压有利于平衡但需兼顾速率与设备成本。'
        },
        {
          id: 's5', title: '冷凝分离', type: '操作',
          input: ['含 NH3 的合成气'], output: ['液氨', '未反应的 N2 与 H2'],
          condition: '冷却使 NH3 液化',
          purpose: '利用 NH3 易液化的性质分离产物；未反应的 N2、H2 循环回合成塔，提高原料利用率',
          note: '分离液氨后循环气继续反应，单程转化率不高但总转化率很高。'
        }
      ],
      knowledge: ['合成氨条件选择', '催化剂与化学平衡', '可逆反应', '水煤气反应', '循环操作'],
      mistakes: [
        '认为合成氨温度越低越好（温度过低反应速率太慢，需兼顾催化剂活性温度）',
        '把反应写成 N2 + H2 = NH3（未配平，正确为 N2 + 3H2 ⇌ 2NH3）',
        '认为高压只是加快速率（高压同时使平衡正向移动，因为正反应气体分子数减小）'
      ],
      stepsExplain: [
        '第一步水煤气反应：C + H2O(g) = CO + H2，制取氢气。',
        '第二步 CO 变换：CO + H2O(g) = CO2 + H2，进一步增产氢气。',
        '第三步净化除去 CO、CO2 等使铁触媒中毒的杂质，并按 1:3 配比压缩 N2 与 H2。',
        '第四步催化合成：N2 + 3H2 ⇌ 2NH3，铁触媒、400~500 ℃、20~50 MPa；N 由 0 降到 −3，H 由 0 升到 +1。',
        '第五步冷凝分离液氨，未反应气体循环使用，提高原料利用率。'
      ]
    }
  ];

  // ---------------- 匹配 ----------------
  // 关键词计分：命中一个关键词 +3；标题整体包含 +2；长查询按覆盖度微调。
  // 只在有实质命中时才给出 exact/near，否则 none，避免"随便一句话都盖上绿勾"。
  function match(question) {
    var q = String(question == null ? '' : question);
    var best = null, bestScore = 0, secondScore = 0;
    if (q) {
      for (var i = 0; i < PROBLEMS.length; i++) {
        var p = PROBLEMS[i], s = 0;
        if (q.indexOf(p.name) >= 0) s += 6;
        (p.keywords || []).forEach(function (kw) {
          if (q.indexOf(kw) >= 0) s += 3;
        });
        if (s > bestScore) { secondScore = bestScore; bestScore = s; best = p; }
        else if (s > secondScore) { secondScore = s; }
      }
    }
    var level = 'none';
    if (best) {
      if (bestScore >= 6 && bestScore >= secondScore * 1.2) level = 'exact';
      else if (bestScore >= 3) level = 'near';
    }
    return { problem: (level === 'none' ? null : best), level: level, score: bestScore };
  }

  // ---------------- 验真 ----------------
  // 用 HWCore.verifyEquationBalanced 核每个带 equation 的步骤。
  // 返回 [allOk, checksArray]；每条 check 的 name 提到步骤号与物质。
  function verifyProblem(problem) {
    var checks = [], allOk = true;
    if (!problem || !Array.isArray(problem.steps)) return [false, [{
      name: '流程数据', passed: false, detail: 'problem.steps 不是数组'
    }]];
    problem.steps.forEach(function (step) {
      var eq = step && step.equation;
      if (!eq) return;
      if (!C || typeof C.verifyEquationBalanced !== 'function') {
        allOk = false;
        checks.push({ name: step.id + ' ' + step.title, passed: false, detail: 'HWCore 未加载，无法验真' });
        return;
      }
      var vr = C.verifyEquationBalanced(eq.reactants || [], eq.products || []);
      var balanced = !!vr[0];
      var atomCounts = vr[1] || {}, atomChecks = vr[2] || [], coeffMap = vr[3] || {};
      var failed = atomChecks.filter(function (c) { return !c.passed; });
      if (!balanced || failed.length) allOk = false;
      checks.push({
        stepId: step.id,
        stepTitle: step.title,
        name: step.id + ' ' + step.title + '：' + (eq.equationText || ''),
        passed: balanced,
        balanced: balanced,
        equationText: eq.equationText || '',
        equation: (eq.reactants || []).join('+') + ' -> ' + (eq.products || []).join('+'),
        coeffMap: coeffMap,
        coeffList: coeffMap.__list || [],
        atomCounts: atomCounts,
        failedChecks: failed,
        checks: atomChecks,
        detail: balanced ? '原子守恒（' + atomChecks.length + ' 项）' :
          ('配平失败：' + failed.map(function (c) { return c.name; }).join('、'))
      });
    });
    if (!checks.length) allOk = false;
    return [allOk, checks];
  }

  // ---------------- 渲染 ----------------
  var DEGRADED = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1.0"><title>化工流程 · 模板未构建</title>' +
    '<style>body{margin:0;background:#f6f7f6;color:#232827;font-family:"Microsoft YaHei",sans-serif;padding:32px;}' +
    '.box{background:#fff;border:1px solid #e7e9e8;border-radius:14px;padding:24px;max-width:640px;margin:auto;}' +
    'h1{font-size:20px;margin:0 0 12px;}p{line-height:1.7;font-size:14px;color:#848c89;}</style></head><body>' +
    '<div class="box"><h1>化工流程模板未构建</h1><p>js/flow.js 的 render() 需要 window.HWTemplates.flow（由 _build_tpl.js 从 _flow.src.html 编入 js/templates.js）。请先由集成方运行构建脚本，再刷新页面。</p></div></body></html>';

  function render(problem) {
    var T = global.HWTemplates;
    var tpl = T && typeof T.flow === 'string' ? T.flow : '';
    if (!tpl) return DEGRADED;
    var payload = problem || null;
    // iframe 是独立文档，拿不到父页的 HWCore；验真结果由父页算好放在
    // __verify 里，这里合并进 payload 传给模板展示。
    var extra = (problem && problem.__verify) || null;
    if (extra && payload) {
      try { payload = JSON.parse(JSON.stringify(payload)); } catch (e) { /* keep original */ }
      payload.verify = extra;
      delete payload.__verify;
    }
    // 只替换一次占位符；若问题对象含 __FLOW_JSON__ 字样也不影响（先替换模板侧）。
    // 走 safeJson + split/join：题干原文在 payload 里，"</script>" 会提前闭合 JSON 标签。
    var C = global.HWCore;
    var json = (C && C.safeJson) ? C.safeJson(payload) : JSON.stringify(payload).replace(/</g, '\\u003c');
    return tpl.split('__FLOW_JSON__').join(json);
  }

  function _tpl() {
    var T = global.HWTemplates;
    return (T && typeof T.flow === 'string') ? T.flow : '';
  }

  global.HWFlow = {
    version: '1.0',
    PROBLEMS: PROBLEMS,
    match: match,
    verifyProblem: verifyProblem,
    render: render,
    _tpl: _tpl
  };
})(typeof window !== 'undefined' ? window : this);
