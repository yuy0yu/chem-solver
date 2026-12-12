/* js/organic.js —— 有机化学 / 高分子模块（纯 ES5，零依赖）
 * 暴露 window.HWOrganic：PROBLEMS / match / prettyPolymer / checkAssembly / render
 * 双环境可用：浏览器挂到 window，Node 测试脚本挂到 global。
 */
(function (root) {
  'use strict';

  // ---------- 小工具（全部 ES5） ----------
  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function trim(s) {
    return String(s == null ? '' : s).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  }
  // 下标 / 上标归一，便于关键词匹配（CH₂=CH₂ 与 CH2=CH2 视为同一串）
  var SUB_MAP = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', 'ₙ': 'n' };
  function normalize(s) {
    var out = '', i, ch;
    s = String(s == null ? '' : s).toLowerCase();
    for (i = 0; i < s.length; i++) {
      ch = s.charAt(i);
      out += hasOwn(SUB_MAP, ch) ? SUB_MAP[ch] : ch;
    }
    return out.replace(/[\s\u3000]/g, '').replace(/[—–－]/g, '-');
  }
  function tokenValue(t) {
    if (t && typeof t === 'object') {
      if (t.token != null) return String(t.token);
      if (t.label != null) return String(t.label);
      if (t.formula != null) return String(t.formula);
      return '';
    }
    return t == null ? '' : String(t);
  }
  function valuesOf(list) {
    var out = [], i, v;
    if (Object.prototype.toString.call(list) !== '[object Array]') return out;
    for (i = 0; i < list.length; i++) {
      v = tokenValue(list[i]);
      if (v !== '') out.push(v);
    }
    return out;
  }
  // 期望链节：加聚/缩聚题取 polymer.repeatUnit；识别题取 assemblyTargets / functionalGroups
  function expectedTokens(problem) {
    if (!problem) return [];
    if (problem.polymer && problem.polymer.repeatUnit) return valuesOf(problem.polymer.repeatUnit);
    if (problem.assemblyTargets) return valuesOf(problem.assemblyTargets);
    if (problem.functionalGroups) return valuesOf(problem.functionalGroups);
    return [];
  }

  // ---------- 6 个样例题 ----------
  var PROBLEMS = [
    {
      id: 'org_polyethylene',
      name: '乙烯加聚生成聚乙烯',
      category: '有机化学/高分子',
      keywords: ['乙烯', '聚乙烯', '加聚', 'CH2=CH2', '高分子', '链节', '单体'],
      rawQuestion: '写出乙烯发生加聚反应生成聚乙烯的化学方程式，并指出链节和单体。',
      type: '加成聚合',
      monomer: {
        formula: 'CH2=CH2', display: 'CH₂=CH₂', name: '乙烯',
        structureTokens: [{ id: 't1', label: 'CH₂' }, { id: 't2', label: 'CH₂' }]
      },
      polymer: {
        repeatUnit: [{ token: 'CH₂' }, { token: 'CH₂' }],
        notation: '—[CH₂—CH₂]ₙ—',
        nMeaning: '聚合度 n：链节重复的次数',
        derivedFrom: '由乙烯 CH₂=CH₂ 的双键打开、彼此相连而成'
      },
      /* 自由拼装：学生从原子团池里挑出构成链节的部分，自己决定顺序与个数 */
      build: {
        mode: '链节拼装',
        palette: [
          { id: 'p-CH2', label: 'CH₂', full: '—CH₂—', kind: '碳链' },
          { id: 'p-CH',  label: 'CH',  full: '—CH—',  kind: '碳链' },
          { id: 'p-CH3', label: 'CH₃', full: '—CH₃',  kind: '端基' },
          { id: 'p-O',   label: 'O',   full: '—O—',   kind: '杂原子' },
          { id: 'p-C2H4', label: 'C₂H₄', full: 'C₂H₄', kind: '分子' }
        ],
        answers: [
          { name: '聚乙烯链节', tokens: ['p-CH2', 'p-CH2'] }
        ],
        hint: '聚乙烯的链节由两个 CH₂ 组成：—CH₂—CH₂—。',
        why: '乙烯 CH₂=CH₂ 的双键全部打开，每个碳保留两个氢，所以链节里是 CH₂ 不是 CH₃。'
      },
      tokens: [
        { id: 't1', label: 'CH₂', kind: '碳链', correctPosition: 0 },
        { id: 't2', label: 'CH₂', kind: '碳链', correctPosition: 1 },
        { id: 'd1', label: 'CH₃', kind: '干扰项', correctPosition: -1 },
        { id: 'b1', label: '—', kind: '连接键', correctPosition: -1 }
      ],
      slotTips: ['双键打开后，每个碳仍连两个氢：这里应是 CH₂，不是 CH₃。', '链节的两个碳完全等价，第二个位置同样是 CH₂。'],
      functionalGroups: [{ name: '碳碳双键', formula: 'C=C', note: '加聚反应发生的位置' }],
      knowledge: ['加聚反应', '链节', '单体', '聚合度'],
      mistakes: ['把链节写成 CH3—CH3', '把 n 写到括号内', '漏写端基短线'],
      stepsExplain: [
        '乙烯分子的碳碳双键打开，每个碳原子各留下一个未成对电子。',
        '无数乙烯分子首尾相连，形成 —CH₂—CH₂— 的重复骨架。',
        '把重复单元写进方括号，n 标在括号外右下角，得到 —[CH₂—CH₂]ₙ—。'
      ]
    },
    {
      id: 'org_polyvinylchloride',
      name: '氯乙烯加聚生成聚氯乙烯',
      category: '有机化学/高分子',
      keywords: ['氯乙烯', '聚氯乙烯', '加聚', 'CH2=CHCl', 'PVC', '高分子', '链节'],
      rawQuestion: '氯乙烯 CH₂=CHCl 发生加聚反应，写出聚氯乙烯的链节与高分子简式。',
      type: '加成聚合',
      monomer: {
        formula: 'CH2=CHCl', display: 'CH₂=CHCl', name: '氯乙烯',
        structureTokens: [{ id: 't1', label: 'CH₂' }, { id: 't2', label: 'CHCl' }]
      },
      polymer: {
        repeatUnit: [{ token: 'CH₂' }, { token: 'CHCl' }],
        notation: '—[CH₂—CHCl]ₙ—',
        nMeaning: '聚合度 n：链节重复的次数',
        derivedFrom: '氯乙烯的 C=C 双键打开，氯原子作为取代基保留在链节上'
      },
      build: {
        mode: '链节拼装',
        palette: [
          { id: 'p-CH2', label: 'CH₂', full: '—CH₂—', kind: '碳链' },
          { id: 'p-CHCl', label: 'CHCl', full: '—CHCl—', kind: '碳链' },
          { id: 'p-CH3', label: 'CH₃', full: '—CH₃', kind: '端基' },
          { id: 'p-CH2Cl', label: 'CH₂Cl', full: '—CH₂Cl', kind: '取代基' },
          { id: 'p-Cl', label: 'Cl', full: '—Cl', kind: '杂原子' }
        ],
        answers: [
          { name: '聚氯乙烯链节', tokens: ['p-CH2', 'p-CHCl'] }
        ],
        hint: '链节是两个碳：一个 CH₂，一个连氯的 CHCl。',
        why: '氯乙烯 CH₂=CHCl 的取代基 Cl 保留在链上，所以是 CHCl 而不是 CH₂Cl。'
      },
      tokens: [
        { id: 't1', label: 'CH₂', kind: '碳链', correctPosition: 0 },
        { id: 't2', label: 'CHCl', kind: '碳链', correctPosition: 1 },
        { id: 'd1', label: 'CH₃', kind: '干扰项', correctPosition: -1 },
        { id: 'd2', label: 'CH₂Cl', kind: '干扰项', correctPosition: -1 },
        { id: 'b1', label: '—', kind: '连接键', correctPosition: -1 }
      ],
      slotTips: ['双键打开不改变取代基：第一个碳上是 CH₂。', '氯连在第二个碳上，写作 CHCl；CH₂Cl 是干扰项。'],
      functionalGroups: [
        { name: '碳碳双键', formula: 'C=C', note: '加聚发生的位置' },
        { name: '碳氯键', formula: 'C—Cl', note: '保留在链节侧基上' }
      ],
      knowledge: ['加聚反应', '取代基', '聚氯乙烯', '聚合度'],
      mistakes: ['把链节写成 CH₂—CH₂Cl', '漏掉氯原子', '把 n 写进方括号'],
      stepsExplain: [
        '找出单体中的碳碳双键：CH₂=CHCl。',
        '双键打开后两端相连，—CH₂—CHCl— 成为重复单元。',
        '规范书写为 —[CH₂—CHCl]ₙ—，氯原子不能丢失。'
      ]
    },
    {
      id: 'org_polystyrene',
      name: '苯乙烯加聚生成聚苯乙烯',
      category: '有机化学/高分子',
      keywords: ['苯乙烯', '聚苯乙烯', '加聚', 'C6H5', '高分子', '链节'],
      rawQuestion: '苯乙烯发生加聚反应生成聚苯乙烯，请写出其链节和高分子简式。',
      type: '加成聚合',
      monomer: {
        formula: 'CH2=CH-C6H5', display: 'CH₂=CH—C₆H₅', name: '苯乙烯',
        structureTokens: [{ id: 't1', label: 'CH₂' }, { id: 't2', label: 'CH' }, { id: 't3', label: 'C₆H₅' }]
      },
      polymer: {
        repeatUnit: [{ token: 'CH₂' }, { token: 'CH(C₆H₅)' }],
        notation: '—[CH₂—CH(C₆H₅)]ₙ—',
        nMeaning: '聚合度 n：链节重复的次数',
        derivedFrom: '苯乙烯侧链的 C=C 打开，苯基 C₆H₅ 作为侧基挂在链节上'
      },
      build: {
        mode: '链节拼装',
        palette: [
          { id: 'p-CH2', label: 'CH₂', full: '—CH₂—', kind: '碳链' },
          { id: 'p-CH',  label: 'CH',  full: '—CH—',  kind: '碳链' },
          { id: 'p-Ph',  label: 'C₆H₅', full: '—C₆H₅', kind: '苯基' },
          { id: 'p-CH3', label: 'CH₃', full: '—CH₃',  kind: '端基' }
        ],
        answers: [
          { name: '聚苯乙烯链节', tokens: ['p-CH2', 'p-CH', 'p-Ph'] }
        ],
        hint: '先放两个碳形成主链，再把苯基挂到第二个碳上。',
        why: '苯乙烯 CH₂=CH—C₆H₅ 加聚后，苯基作为侧基连在主链第二个碳上，形成 —CH₂—CH(C₆H₅)—。'
      },
      tokens: [
        { id: 't1', label: 'CH₂', kind: '碳链', correctPosition: 0 },
        { id: 't2', label: 'CH(C₆H₅)', kind: '碳链', correctPosition: 1 },
        { id: 'd1', label: 'CH₃', kind: '干扰项', correctPosition: -1 },
        { id: 'd2', label: 'C₆H₅', kind: '干扰项', correctPosition: -1 },
        { id: 'b1', label: '—', kind: '连接键', correctPosition: -1 }
      ],
      slotTips: ['打开的是侧链双键，第一个位置是 CH₂。', '苯基不能单独成为链节：它连在第二个碳上，应写 CH(C₆H₅)。'],
      functionalGroups: [
        { name: '碳碳双键', formula: 'C=C', note: '侧链上的加聚位点' },
        { name: '苯环', formula: 'C₆H₅', note: '侧基，不参与主链构建' }
      ],
      knowledge: ['加聚反应', '侧基', '苯环', '聚合度'],
      mistakes: ['把苯基单独放进主链', '把链节写成 CH₂—CH₂', '漏写括号'],
      stepsExplain: [
        '苯乙烯中参与加聚的是乙烯基 CH₂=CH—，苯环保持稳定。',
        '双键打开后，主链为 —CH₂—CH—，苯基挂在第二个碳上。',
        '规范书写为 —[CH₂—CH(C₆H₅)]ₙ—。'
      ]
    },
    {
      id: 'org_polyester',
      name: '对苯二甲酸与乙二醇缩聚生成聚酯',
      category: '有机化学/高分子',
      keywords: ['对苯二甲酸', '乙二醇', '缩聚', '聚酯', 'H2O', '高分子', 'PET'],
      rawQuestion: '对苯二甲酸与乙二醇发生缩聚反应生成聚酯，写出链节简式并说明脱去的小分子。',
      type: '缩合聚合',
      monomer: {
        formula: 'HOOC-C6H4-COOH', display: 'HOOC—C₆H₄—COOH', name: '对苯二甲酸',
        structureTokens: [{ id: 't1', label: 'HOOC' }, { id: 't2', label: 'C₆H₄' }, { id: 't3', label: 'COOH' }]
      },
      coMonomer: {
        formula: 'HO-CH2-CH2-OH', display: 'HO—CH₂—CH₂—OH', name: '乙二醇',
        structureTokens: [{ id: 'c1', label: 'HO' }, { id: 'c2', label: 'CH₂' }, { id: 'c3', label: 'CH₂' }, { id: 'c4', label: 'OH' }]
      },
      polymer: {
        repeatUnit: [{ token: 'OCH₂CH₂O' }, { token: 'CO' }, { token: 'C₆H₄' }, { token: 'CO' }],
        notation: '—[OCH₂CH₂O—CO—C₆H₄—CO]ₙ—',
        nMeaning: '聚合度 n：酯化重复的次数',
        derivedFrom: '羧基与羟基反复酯化，每形成一个酯键脱去一分子 H₂O',
        condensation: true,
        smallMolecule: 'H₂O'
      },
      build: {
        mode: '缩聚链节拼装',
        palette: [
          { id: 'p-OCH2CH2O', label: 'OCH₂CH₂O', full: '—OCH₂CH₂O—', kind: '醇残基' },
          { id: 'p-CO', label: 'CO', full: '—CO—', kind: '酰基' },
          { id: 'p-C6H4', label: 'C₆H₄', full: '—C₆H₄—', kind: '苯环' },
          { id: 'p-C6H5', label: 'C₆H₅', full: '—C₆H₅', kind: '苯基（错）' },
          { id: 'p-OCH2CH2', label: 'OCH₂CH₂', full: '—OCH₂CH₂—', kind: '错：少一个 O' }
        ],
        answers: [
          { name: '聚酯链节', tokens: ['p-OCH2CH2O', 'p-CO', 'p-C6H4', 'p-CO'] }
        ],
        hint: '酯键由「醇残基 + 酰基」交替构成，中间夹一个对位苯环。',
        why: '乙二醇（HOCH₂CH₂OH）脱去两个 H 留下 —OCH₂CH₂O—；对苯二甲酸脱去两个 OH 留下 —CO—C₆H₄—CO—，两者交替成环。'
      },
      tokens: [
        { id: 't1', label: 'OCH₂CH₂O', kind: '二元醇残基', correctPosition: 0 },
        { id: 't2', label: 'CO', kind: '羰基', correctPosition: 1 },
        { id: 't3', label: 'C₆H₄', kind: '苯环', correctPosition: 2 },
        { id: 't4', label: 'CO', kind: '羰基', correctPosition: 3 },
        { id: 'd1', label: 'CH₂', kind: '干扰项', correctPosition: -1 },
        { id: 'd2', label: 'C₆H₅', kind: '干扰项', correctPosition: -1 },
        { id: 'd3', label: 'CO₂', kind: '干扰项', correctPosition: -1 }
      ],
      slotTips: ['先放乙二醇残基 OCH₂CH₂O（两端各失去一个 H）。', '对苯二甲酸提供羰基 CO。', '中间是对位取代的苯环 C₆H₄，不是 C₆H₅。', '再接一个羰基 CO，完成一个酯键循环。'],
      functionalGroups: [
        { name: '羧基', formula: '—COOH', note: '对苯二甲酸的端基' },
        { name: '羟基', formula: '—OH', note: '乙二醇的端基' },
        { name: '酯基', formula: '—COO—', note: '缩聚后形成的新基团' }
      ],
      knowledge: ['缩聚反应', '酯化反应', '链节', '小分子副产物'],
      mistakes: ['漏写脱去的 H₂O', '把 C₆H₄ 写成 C₆H₅', '误认为缩聚没有小分子生成'],
      stepsExplain: [
        '对苯二甲酸有两个 —COOH，乙二醇有两个 —OH。',
        '羧基与羟基反复酯化，每连接一次脱去一分子 H₂O。',
        '把残基按顺序写进方括号，得到 —[OCH₂CH₂O—CO—C₆H₄—CO]ₙ—。'
      ]
    },
    {
      id: 'org_ethanol_groups',
      name: '乙醇的官能团识别',
      category: '有机化学/高分子',
      keywords: ['乙醇', '官能团', '羟基', 'OH', 'CH3CH2OH', '醇'],
      rawQuestion: '指出乙醇 CH₃CH₂OH 中的官能团，并说明它由哪两部分组成。',
      type: '官能团识别',
      monomer: {
        formula: 'CH3CH2OH', display: 'CH₃—CH₂—OH', name: '乙醇',
        structureTokens: [{ id: 't1', label: 'CH₃' }, { id: 't2', label: 'CH₂' }, { id: 't3', label: 'OH' }]
      },
      polymer: null,
      assemblyTargets: ['—OH', 'CH₃CH₂—'],
      build: {
        mode: '官能团拼装',
        palette: [
          { id: 'p-OH',   label: '—OH',  full: '羟基', kind: '官能团' },
          { id: 'p-CH3',  label: 'CH₃—', full: '甲基', kind: '烃基' },
          { id: 'p-CH2',  label: '—CH₂—', full: '亚甲基', kind: '烃基' },
          { id: 'p-CHO',  label: '—CHO', full: '醛基', kind: '干扰项' },
          { id: 'p-COOH', label: '—COOH', full: '羧基', kind: '干扰项' }
        ],
        answers: [
          { name: '乙醇的正确分解', tokens: ['p-CH3', 'p-CH2', 'p-OH'] }
        ],
        hint: '乙醇 CH₃CH₂OH 可以拆成 甲基 + 亚甲基 + 羟基。',
        why: '决定醇类性质的是羟基 —OH；—CHO（醛基）和 —COOH（羧基）都是别的官能团。'
      },
      tokens: [
        { id: 'g1', label: '—OH', kind: '官能团', correctPosition: 0 },
        { id: 'g2', label: 'CH₃CH₂—', kind: '烃基', correctPosition: 1 },
        { id: 'd1', label: 'C=C', kind: '干扰项', correctPosition: -1 },
        { id: 'd2', label: '—CHO', kind: '干扰项', correctPosition: -1 },
        { id: 'd3', label: '—COOH', kind: '干扰项', correctPosition: -1 }
      ],
      slotTips: ['决定醇类性质的是羟基 —OH，注意短横线表示连接位置。', '剩下的是乙基 CH₃CH₂—，它是烃基，不是官能团。'],
      functionalGroups: [
        { name: '羟基', formula: '—OH', note: '醇的官能团，可发生酯化与氧化' },
        { name: '碳氧单键', formula: 'C—O', note: '连接烃基与羟基' }
      ],
      knowledge: ['官能团', '醇', '羟基', '烃基'],
      mistakes: ['把乙基当作官能团', '把 —OH 写成 OH⁻', '漏写羟基前的短线'],
      stepsExplain: [
        '乙醇结构为 CH₃—CH₂—OH，由乙基与羟基组成。',
        '决定化学特性的是羟基 —OH，因此乙醇属于醇类。',
        '乙基 CH₃CH₂— 只是烃基，不属于官能团。'
      ]
    },
    {
      id: 'org_butane_isomers',
      name: 'C₄H₁₀ 的两种同分异构体',
      category: '有机化学/高分子',
      keywords: ['C4H10', 'C₄H₁₀', '同分异构', '正丁烷', '异丁烷', '丁烷'],
      rawQuestion: '写出分子式为 C₄H₁₀ 的两种同分异构体的结构简式。',
      type: '同分异构',
      monomer: {
        formula: 'C4H10', display: 'C₄H₁₀', name: '丁烷',
        structureTokens: [{ id: 't1', label: '正丁烷' }, { id: 't2', label: '异丁烷' }]
      },
      polymer: null,
      assemblyTargets: ['CH₃—CH₂—CH₂—CH₃', 'CH₃—CH(CH₃)—CH₃'],
      build: {
        mode: '同分异构拼装',
        palette: [
          { id: 'p-CH3', label: 'CH₃', full: '—CH₃', kind: '甲基（端点）' },
          { id: 'p-CH2', label: 'CH₂', full: '—CH₂—', kind: '亚甲基（链中）' },
          { id: 'p-CH',  label: 'CH',  full: '—CH—', kind: '次甲基（可接支链）' },
          { id: 'p-CH4', label: 'CH₄', full: 'CH₄', kind: '干扰项（甲烷）' },
          { id: 'p-C-C', label: 'C=C', full: 'C=C', kind: '干扰项（双键）' }
        ],
        answers: [
          { name: '正丁烷（直链）', tokens: ['p-CH3', 'p-CH2', 'p-CH2', 'p-CH3'] },
          { name: '异丁烷（支链）', tokens: ['p-CH3', 'p-CH', 'p-CH3', 'p-CH3'] }
        ],
        hint: '四个碳有两种排法：一条直链；或三个碳成主链、第四个碳挂中间。',
        why: '两种排法都满足每个碳 4 个键、分子式都是 C₄H₁₀。链状烷烃的碳架不同就互为同分异构体。'
      },
      tokens: [
        { id: 't1', label: 'CH₃—CH₂—CH₂—CH₃', kind: '正丁烷', correctPosition: 0 },
        { id: 't2', label: 'CH₃—CH(CH₃)—CH₃', kind: '异丁烷', correctPosition: 1 },
        { id: 'd1', label: 'C₄H₈', kind: '干扰项', correctPosition: -1 },
        { id: 'd2', label: '环丁烷', kind: '干扰项', correctPosition: -1 },
        { id: 'd3', label: 'C=C', kind: '干扰项', correctPosition: -1 }
      ],
      slotTips: ['碳链成一条直链：CH₃—CH₂—CH₂—CH₃（正丁烷）。', '碳链带一个支链：CH₃—CH(CH₃)—CH₃（异丁烷），分子式仍是 C₄H₁₀。'],
      functionalGroups: [{ name: '碳碳单键', formula: 'C—C', note: '烷烃骨架只有单键，无特征官能团' }],
      knowledge: ['同分异构现象', '碳链异构', '正丁烷', '异丁烷', '系统命名'],
      mistakes: ['把 C₄H₈ 当成 C₄H₁₀ 的异构体', '把两种写法当作同一种物质', '漏掉支链上的甲基'],
      stepsExplain: [
        'C₄H₁₀ 符合烷烃通式 CₙH₂ₙ₊₂，只能是饱和链烃。',
        '四个碳排成直链，得到正丁烷 CH₃—CH₂—CH₂—CH₃。',
        '三个碳成主链、一个碳作支链，得到异丁烷 CH₃—CH(CH₃)—CH₃。'
      ]
    }
  ];

  // ---------- API ----------
  function match(question) {
    var q = normalize(question);
    var best = null, bestScore = 0, bestNamed = false;
    var i, j, p, score, named, kw, seen, kws, nameHit;
    if (!q) return { problem: null, level: 'none', score: 0 };
    for (i = 0; i < PROBLEMS.length; i++) {
      p = PROBLEMS[i];
      score = 0;
      seen = {};
      kws = p.keywords || [];
      for (j = 0; j < kws.length; j++) {
        kw = normalize(kws[j]);
        if (!kw || hasOwn(seen, kw)) continue;
        if (q.indexOf(kw) >= 0) { seen[kw] = 1; score++; }
      }
      named = false;
      nameHit = normalize(p.name);
      if (nameHit && q.indexOf(nameHit) >= 0) { named = true; score += 3; }
      if (q.indexOf(normalize(p.id)) >= 0) { named = true; score += 3; }
      if (score > bestScore || (score === bestScore && score > 0 && named && !bestNamed)) {
        best = p; bestScore = score; bestNamed = named;
      }
    }
    if (!best || bestScore === 0) return { problem: null, level: 'none', score: 0 };
    return { problem: best, level: bestScore >= 2 || bestNamed ? 'exact' : 'near', score: bestScore };
  }

  function prettyPolymer(repeatUnit, notation) {
    if (typeof notation === 'string' && trim(notation) !== '') return notation;
    var arr = valuesOf(repeatUnit);
    if (!arr.length) return '';
    return '—[' + arr.join('—') + ']ₙ—';
  }

  function checkAssembly(problem, slotTokens) {
    var expected = expectedTokens(problem);
    var slots = Object.prototype.toString.call(slotTokens) === '[object Array]' ? slotTokens : [];
    var i, exp, got;
    for (i = 0; i < expected.length; i++) {
      exp = trim(expected[i]);
      got = i < slots.length ? trim(tokenValue(slots[i])) : '（空）';
      if (exp !== got) {
        return {
          correct: false,
          position: i,
          hint: '第 ' + (i + 1) + ' 个位置应该是 ' + exp + ' 而不是 ' + got
        };
      }
    }
    if (slots.length > expected.length) {
      got = trim(tokenValue(slots[expected.length]));
      return {
        correct: false,
        position: expected.length,
        hint: '第 ' + (expected.length + 1) + ' 个位置应该是 （无需再放） 而不是 ' + got
      };
    }
    return { correct: true, position: null, hint: '' };
  }

  function fallbackHtml(problem) {
    var name = problem && problem.name ? problem.name : '有机化学题';
    var raw = problem && problem.rawQuestion ? problem.rawQuestion : '暂时无法展示该题的结构解析。';
    return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      '<title>' + name + '</title></head>\n<body style="margin:0;padding:28px;background:#f6f7f6;' +
      'color:#232827;font-family:PingFang SC,Microsoft YaHei,sans-serif;line-height:1.7;">' +
      '<div style="max-width:760px;margin:0 auto;background:#fff;border:1px solid #e7e9e8;' +
      'border-radius:14px;padding:24px 26px;">' +
      '<div style="font-size:12px;color:#848c89;">有机化学 / 高分子 · 结构解析</div>' +
      '<h1 style="font-size:20px;margin:8px 0 14px;">' + name + '</h1>' +
      '<p style="font-size:14px;">' + raw + '</p>' +
      '<p style="font-size:13px;color:#848c89;">结构模板暂未加载，题目数据已保留（聚合度等相关讲解需模板加载后显示）。请稍后重试。</p>' +
      '</div>\n</body>\n</html>';
  }

  function render(problem) {
    var tpl = null;
    if (typeof window !== 'undefined' && window.HWTemplates && typeof window.HWTemplates.organic === 'string') {
      tpl = window.HWTemplates.organic;
    }
    if (!tpl || tpl.indexOf('__ORGANIC_JSON__') < 0) return fallbackHtml(problem);
    // 统一走 HWCore.safeJson：除了 < > & 还要挡 U+2028 / U+2029（旧版行分隔符在 JS 里非法）。
    var C = (typeof window !== 'undefined') ? window.HWCore : null;
    var payload = (C && C.safeJson) ? C.safeJson(problem || {}) : JSON.stringify(problem || {})
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026');
    return tpl.split('__ORGANIC_JSON__').join(payload);
  }

  var API = {
    version: '1.0',
    PROBLEMS: PROBLEMS,
    match: match,
    prettyPolymer: prettyPolymer,
    checkAssembly: checkAssembly,
    render: render
  };

  root.HWOrganic = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
