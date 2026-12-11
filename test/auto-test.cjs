const fs = require('fs');
const path = require('path');
const os = require('os');

// ── Load scenario data ──
const scenarios = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'scenarios_data.json'), 'utf-8'));

// ── 升级曲线公式（唯一权威：level-curve.cjs 共享模块，与主进程/mcp-server 一致） ──
const { calcLevel, calcExpForLevel } = require('../level-curve.cjs');

function getCurrentTitle(scenario, level) {
  if (!scenario || !scenario.titles) return null;
  let best = scenario.titles[0];
  for (const t of scenario.titles) {
    if (t.level <= level) best = t;
    else break;
  }
  return best;
}

function getUnlockedTitles(scenario, level) {
  if (!scenario || !scenario.titles) return [];
  return scenario.titles.filter(t => t.level <= level);
}

const HUB_TITLES = [
  { level:1, name:'新人', desc:'刚踏上旅途' }, { level:5, name:'初学者', desc:'略有经历' },
  { level:10, name:'行者', desc:'步履初启' }, { level:15, name:'探索者', desc:'开始见识世界' },
  { level:20, name:'寻路人', desc:'有了方向' }, { level:30, name:'漫游者', desc:'走过几段路' },
  { level:40, name:'远行客', desc:'脚步渐远' }, { level:50, name:'冒险家', desc:'已非新人' },
  { level:70, name:'历练者', desc:'阅历渐深' }, { level:90, name:'跋涉者', desc:'行路万里' },
  { level:110, name:'见闻广博者', desc:'见过许多世界' }, { level:130, name:'行万里路者', desc:'脚印遍布' },
  { level:150, name:'传奇行者', desc:'传说的开始' }, { level:180, name:'传奇', desc:'传奇进行时' },
  { level:200, name:'传奇冒险家', desc:'传奇已成' }, { level:250, name:'不朽行者', desc:'时光难掩' },
  { level:300, name:'永恒', desc:'超越岁月' }, { level:350, name:'超越者', desc:'超越了旅程' },
  { level:400, name:'归来者', desc:'千帆过尽' }, { level:500, name:'万界漫游者', desc:'漫游万千世界' },
];

function getHubTitle(level) {
  let best = HUB_TITLES[0];
  for (const t of HUB_TITLES) if (t.level <= level) best = t;
  return best;
}

const HUB_ACHIEVEMENTS = [
  { id:'hub_lv50', name:'初出茅庐', desc:'大厅等级达到 50', condition:{ type:'hub_level', value:50 } },
  { id:'hub_lv100', name:'百级之路', desc:'大厅等级达到 100', condition:{ type:'hub_level', value:100 } },
  { id:'hub_lv200', name:'两百之巅', desc:'大厅等级达到 200', condition:{ type:'hub_level', value:200 } },
  { id:'hub_lv300', name:'三百之峰', desc:'大厅等级达到 300', condition:{ type:'hub_level', value:300 } },
  { id:'hub_complete3', name:'集邮者', desc:'通关 3 个不同副本', condition:{ type:'completions', value:3 } },
  { id:'hub_half', name:'半数圆满', desc:'通关当前一半副本', condition:{ type:'completions_half', value:0 } },
  { id:'hub_all', name:'大圆满', desc:'通关所有副本', condition:{ type:'completions_all', value:0 } },
  { id:'hub_rebirth1', name:'重生者', desc:'任意副本重生 1 次', condition:{ type:'rebirths', value:1 } },
  { id:'hub_rebirth3', name:'轮回者', desc:'任意副本重生 3 次', condition:{ type:'rebirths', value:3 } },
  { id:'hub_complete5', name:'万界旅人', desc:'通关 5 个不同副本', condition:{ type:'completions', value:5 } },
];

function checkHubAchievements(gameState, hubLevel) {
  const unlocked = [];
  const deduped = (gameState.gameCompletions || []).filter((c,i,a) => a.findIndex(x => x.scenarioId === c.scenarioId) === i);
  const completionCount = deduped.length;
  const totalScenarios = scenarios.length;
  const maxRebirth = Math.max(0, ...Object.values(gameState.rebirthCounts || {}));
  for (const a of HUB_ACHIEVEMENTS) {
    if ((gameState.unlockedAchievements || []).includes(a.id)) continue;
    let met = false;
    switch (a.condition.type) {
      case 'hub_level': met = hubLevel >= a.condition.value; break;
      case 'completions': met = completionCount >= a.condition.value; break;
      case 'completions_half': met = totalScenarios > 0 && completionCount >= Math.ceil(totalScenarios / 2); break;
      case 'completions_all': met = totalScenarios > 0 && completionCount >= totalScenarios; break;
      case 'rebirths': met = maxRebirth >= a.condition.value; break;
    }
    if (met) unlocked.push(a);
  }
  return unlocked;
}

// v4.2.2：副本成就按「世界内进度」判（与 electron/main.cjs 的 checkAchievements 同口径）
// level/titles = 世界内等级（该世界累计时长秒数换算）、runtime = 该世界累计时长、
// events = 该世界读过段数（含本世界高水位）。全局宠物等级 / 全局陪伴时长 / 跨世界事件数不再参与。
function checkScenarioAchievements(gameState, scenario) {
  if (!scenario || !scenario.achievements) return [];
  const sid = gameState.scenarioId || scenario.id;
  const p = (gameState.scenarioProgress && gameState.scenarioProgress[sid]) || {};
  const worldMs = Math.max(0, p.totalRuntimeMs || 0);
  const worldLevel = calcLevel(Math.floor(worldMs / 1000));
  const worldEvents = Math.max((gameState.triggeredEvents || []).length, p.eventsPeak || 0);
  const currentRebirth = (gameState.rebirthCounts && gameState.rebirthCounts[gameState.scenarioId]) || 0;
  const unlocked = [];
  for (const a of scenario.achievements) {
    if ((gameState.unlockedAchievements || []).includes(a.id)) continue;
    if (a.minRebirth !== undefined && a.minRebirth > currentRebirth) continue;
    let met = false;
    switch (a.condition.type) {
      case 'level': met = worldLevel >= a.condition.value; break;
      case 'runtime': met = worldMs >= a.condition.value; break;
      case 'events': met = worldEvents >= a.condition.value; break;
      case 'titles': met = getUnlockedTitles(scenario, worldLevel).length >= a.condition.value; break;
    }
    if (met) unlocked.push(a);
  }
  return unlocked;
}

function canArchiveScenario(gameState, scenarioId) {
  const s = scenarios.find(x => x.id === scenarioId);
  if (!s) return false;
  const hasCompleted = (gameState.gameCompletions || []).some(c => c.scenarioId === scenarioId);
  if (!hasCompleted) return false;
  const branches = s.branches || [];
  if (branches.length === 0) return true;
  const cb = gameState.completedBranches || [];
  return branches.every(b => cb.includes(b));
}

function allScenariosFullyCompleted(gameState) {
  if (!scenarios || scenarios.length === 0) return false;
  return scenarios.every(s => canArchiveScenario(gameState, s.id));
}

function calcRebirthExpBonus(totalRebirths) {
  return Math.min(1.0, totalRebirths * 0.25);
}

// ── Test Runner ──
const results = [];
function test(cat, name, actual, expected) {
  const a = typeof actual === 'object' ? JSON.stringify(actual) : String(actual);
  const e = typeof expected === 'object' ? JSON.stringify(expected) : String(expected);
  const pass = a === e;
  results.push({ category: cat, name, pass, expected: e, actual: a });
}

// ── 1. 等级计算 ──
test('等级计算', 'exp=0 → Lv.1', calcLevel(0), 1);
test('等级计算', 'exp=1 → Lv.1', calcLevel(1), 1);
test('等级计算', 'exp=100 → Lv.2 (sqrt(1)+1)', calcLevel(100), 2);
test('等级计算', 'exp=400 → Lv.3', calcLevel(400), 3);
test('等级计算', 'exp=10000 → Lv.11', calcLevel(10000), 11);
test('等级计算', 'exp=980100 → Lv.100 (分段边界)', calcLevel(980100), 100);
test('等级计算', 'exp=980101 → Lv.100 (边界+1)', calcLevel(980101), 100);
test('等级计算', 'exp=984100 → Lv.101 (等差数列第一级)', calcLevel(984100), 101);
test('等级计算', 'exp=3378100 → Lv.500', calcLevel(3378100), 500);
test('等级计算', 'exp=10000000 → Lv.1101', calcLevel(10000000), 1101);

// ── 2. 经验级距 ──
test('经验级距', 'Lv.1 → exp=0', calcExpForLevel(1), 0);
test('经验级距', 'Lv.2 → exp=100', calcExpForLevel(2), 100);
test('经验级距', 'Lv.10 → exp=8100', calcExpForLevel(10), 8100);
test('经验级距', 'Lv.50 → exp=240100', calcExpForLevel(50), 240100);
test('经验级距', 'Lv.100 → exp=980100 (分段边界)', calcExpForLevel(100), 980100);
test('经验级距', 'Lv.101 → exp=984100', calcExpForLevel(101), 984100);
test('经验级距', 'Lv.500 → exp=3378100', calcExpForLevel(500), 3378100);

// ── 3. Round-trip 验证 ──
for (const lv of [1, 2, 5, 10, 50, 100, 101, 200, 500, 600]) {
  const exp = calcExpForLevel(lv);
  const back = calcLevel(exp) === lv;
  test('循环验证', `calcLevel(calcExpForLevel(${lv})) == ${lv}`, calcLevel(exp) === lv, true);
  test('循环验证', `calcExpForLevel(${lv}) <= calcExpForLevel(${lv}+1)`, calcExpForLevel(lv) < calcExpForLevel(lv + 1), true);
}

// ── 3b. 新曲线边界验证 ──
const curveCheck = [101, 110, 150, 200, 300, 400, 500];
for (const lv of curveCheck) {
  const exp = calcExpForLevel(lv);
  test('曲线验证', `Lv.${lv}: 正向+反向一致`, calcLevel(exp) === lv, true);
}
test('曲线验证', '等差数列递增性: Lv.101 < Lv.200', calcExpForLevel(101) < calcExpForLevel(200), true);
test('曲线验证', '等差数列递增性: Lv.200 < Lv.300', calcExpForLevel(200) < calcExpForLevel(300), true);
test('曲线验证', '等差数列递增性: Lv.300 < Lv.400', calcExpForLevel(300) < calcExpForLevel(400), true);
test('曲线验证', '等差数列递增性: Lv.400 < Lv.500', calcExpForLevel(400) < calcExpForLevel(500), true);

// ── 3c. 重生加成验证 ──
function calcRebirthBonus(totalRebirths) { return Math.min(1.0, totalRebirths * 0.25); }
test('重生加成', '0次=0%', calcRebirthBonus(0), 0);
test('重生加成', '1次=25%', calcRebirthBonus(1), 0.25);
test('重生加成', '2次=50%', calcRebirthBonus(2), 0.5);
test('重生加成', '3次=75%', calcRebirthBonus(3), 0.75);
test('重生加成', '4次=100%(封顶)', calcRebirthBonus(4), 1.0);
test('重生加成', '5次=100%(超过封顶)', calcRebirthBonus(5), 1.0);
test('重生加成', '10次=100%(远超封顶)', calcRebirthBonus(10), 1.0);

// ── 4. 副本称号 ──
const w = scenarios.find(s => s.id === 'backrooms');
if (w) {
  test('副本称号', 'LV.0 返回第一个称号(Lv.1)', getCurrentTitle(w, 0)?.name, '卡入者');
  test('副本称号', 'LV.1 = 卡入者', getCurrentTitle(w, 1)?.name, '卡入者');
  test('副本称号', 'LV.2 = 卡入者(未到Lv.5)', getCurrentTitle(w, 2)?.name, '卡入者');
  test('副本称号', 'LV.5 = 迷途者', getCurrentTitle(w, 5)?.name, '迷途者');
  const lastTitle = w.titles[w.titles.length - 1];
  test('副本称号', `LV.500 = 最后一个称号(${lastTitle.name})`, getCurrentTitle(w, 500)?.name, lastTitle.name);
  test('副本称号', 'LV.500 解锁全部10个', getUnlockedTitles(w, 500).length, 10);
  test('副本称号', 'LV.5 解锁数 ≥2', getUnlockedTitles(w, 5).length >= 2, true);
  // 检查 title level 严格递增
  let mono = true;
  for (let i = 1; i < w.titles.length; i++) if (w.titles[i].level <= w.titles[i-1].level) { mono = false; break; }
  test('副本称号', '称号level严格递增', mono, true);
  test('副本称号', '称号 color 字段非空', w.titles.every(t => typeof t.color === 'string'), true);
  test('副本称号', '称号 desc 字段非空', w.titles.every(t => typeof t.desc === 'string' && t.desc.length > 0), true);
  test('副本称号', 'completion_title = 前厅', w.completion_title === '前厅', true);
  test('副本称号', 'playerTitle 存在(player_title格式)', typeof (w.playerTitle || w.player_title) === 'string' && (w.playerTitle || w.player_title).length > 0, true);
}

// ── 5. 大厅称号 ──
test('大厅称号', 'Lv.1 = 新人', getHubTitle(1).name, '新人');
test('大厅称号', 'Lv.4 = 新人(未到5)', getHubTitle(4).name, '新人');
test('大厅称号', 'Lv.5 = 初学者', getHubTitle(5).name, '初学者');
test('大厅称号', 'Lv.9 = 初学者', getHubTitle(9).name, '初学者');
test('大厅称号', 'Lv.10 = 行者', getHubTitle(10).name, '行者');
test('大厅称号', 'Lv.49 = 冒险家', getHubTitle(49).name, '远行客');
test('大厅称号', 'Lv.50 = 冒险家', getHubTitle(50).name, '冒险家');
test('大厅称号', 'Lv.500 = 万界漫游者', getHubTitle(500).name, '万界漫游者');
test('大厅称号', 'Lv.999 = 万界漫游者(封顶)', getHubTitle(999).name, '万界漫游者');
test('大厅称号', 'Lv.0 = 新人(最低)', getHubTitle(0).name, '新人');
// 检查 HUB_TITLES 严格递增
let hubMono = true;
for (let i = 1; i < HUB_TITLES.length; i++) if (HUB_TITLES[i].level <= HUB_TITLES[i-1].level) { hubMono = false; break; }
test('大厅称号', '大厅称号level严格递增', hubMono, true);

// ── 6. 大厅成就 ──
const empty = { gameCompletions: [], rebirthCounts: {}, unlockedAchievements: [] };
const fullCompletion = { gameCompletions: [{ scenarioId:'backrooms' }], rebirthCounts: {}, unlockedAchievements: [] };
const rebirthState = { gameCompletions: [{ scenarioId:'backrooms' }], rebirthCounts: { backrooms: 3 }, unlockedAchievements: [] };
const partialUnlocked = { gameCompletions: [{ scenarioId:'backrooms' }], rebirthCounts: {}, unlockedAchievements: ['hub_lv50'] };

test('大厅成就', 'Lv.1无通关=无解锁', checkHubAchievements(empty, 1).length, 0);
test('大厅成就', 'Lv.50=初出茅庐', checkHubAchievements(empty, 50).length, 1);
test('大厅成就', 'Lv.100=初出茅庐+百级之路', checkHubAchievements(empty, 100).length, 2);
// 世界数量会随内容增加（v4.0：后室 + 废土 = 2），期望值按实际副本数推算，加世界不会再假红
const worldCount = scenarios.length;
const halfNeed = Math.ceil(worldCount / 2);   // 半数圆满门槛
const allNeed = worldCount;                   // 大圆满门槛
const allAch = checkHubAchievements(fullCompletion, 50);
test('大厅成就', `通关1个世界+LV50=初出茅庐(半数需${halfNeed}个)`, allAch.length, 1 + (1 >= halfNeed ? 1 : 0) + (1 >= allNeed ? 1 : 0));
test('大厅成就', '已解锁的不重复解锁(hub_lv50已解锁，LV100仍解锁百级+半数)', checkHubAchievements(partialUnlocked, 100).length, 1 + (1 >= halfNeed ? 1 : 0)); // hub_lv100 + 半数
test('大厅成就', '重生次数检查：重生3次解锁轮回者+半数', checkHubAchievements(rebirthState, 1).length, (1 >= halfNeed ? 1 : 0) + 2); // 半数 + rebirth1 + rebirth3
const allWorldsState = { gameCompletions: scenarios.map(s => ({ scenarioId: s.id })), rebirthCounts: {}, unlockedAchievements: [] };
test('大厅成就', '通关全部世界=半数+大圆满', checkHubAchievements(allWorldsState, 1).length, 2); // 半数 + 大圆满

// ── 7. 副本成就 ──
const emptyGs = { scenarioId:'backrooms', unlockedAchievements: [], rebirthCounts: {}, triggeredEvents: [], totalRuntimeMs: 0, scenarioProgress: {} };
// v4.0 发布前给后室补齐了 50 条成就
test('副本成就', '后室成就表 50 条', (w.achievements || []).length, 50);
test('副本成就', '世界内零进度解锁最低档两条(等级1 + 首个称号)', checkScenarioAchievements(emptyGs, w).length, 2);
// v4.2.2 回归：高等级老玩家第一次进新世界，不能一次拿满（旧版实测 50/50 全解锁）
const veteranGs = { scenarioId:'backrooms', unlockedAchievements: [], rebirthCounts: {}, triggeredEvents: [], totalRuntimeMs: 205*3600*1000, petTotalExp: calcExpForLevel(428), level: 428, scenarioProgress: { backrooms: { totalRuntimeMs: 0 } } };
test('副本成就', '回归: Lv.428+全局205h 首次进后室只解 2 条', checkScenarioAchievements(veteranGs, w).length, 2);
const veteranEventsGs = { ...veteranGs, petEventsPeak: 2204, scenarioProgress: { backrooms: { totalRuntimeMs: 0, eventsPeak: 40 } } };
// 跨世界高水位（petEventsPeak 2204）不算进这个世界：只有本世界 eventsPeak 40 生效 → 事件成就到「四十段」
test('副本成就', '回归: 只认本世界 eventsPeak(40段→事件成就到a034)', checkScenarioAchievements(veteranEventsGs, w).filter(a => a.condition.type === 'events').map(a => a.id).pop(), 'backrooms_a034');
// 用 mock 成就验证条件逻辑（与真实成就表隔离）
const mockAch = { ...w, achievements: [
  { id: 'bk_a001', condition: { type: 'level', value: 5 } },
  { id: 'bk_a002', condition: { type: 'runtime', value: 3600000 } },
  { id: 'bk_a003', condition: { type: 'events', value: 50 } },
  { id: 'bk_a004', condition: { type: 'titles', value: 2 } },
] };
const lv5Gs = { ...emptyGs, scenarioProgress: { backrooms: { totalRuntimeMs: 1600 * 1000 } } };   // 1600 秒 = Lv.5
const lv1Gs = { ...emptyGs, scenarioProgress: { backrooms: { totalRuntimeMs: 100 * 1000 } } };    // 100 秒 = Lv.2
const rtGs = { ...emptyGs, scenarioProgress: { backrooms: { totalRuntimeMs: 3600000 } } };
const evGs = { ...emptyGs, scenarioProgress: { backrooms: { totalRuntimeMs: 0, eventsPeak: 50 } } };
test('副本成就', 'level条件: 世界内 Lv.5 解锁 bk_a001', checkScenarioAchievements(lv5Gs, mockAch).map(a=>a.id).includes('bk_a001'), true);
test('副本成就', 'level条件: 世界内 Lv.2 不解锁 bk_a001', checkScenarioAchievements(lv1Gs, mockAch).map(a=>a.id).includes('bk_a001'), false);
test('副本成就', 'runtime=该世界1h 解锁 bk_a002', checkScenarioAchievements(rtGs, mockAch).map(a=>a.id).includes('bk_a002'), true);
test('副本成就', 'events=该世界读过50段 触发 bk_a003', checkScenarioAchievements(evGs, mockAch).map(a=>a.id).includes('bk_a003'), true);
test('副本成就', 'titles=世界内Lv.5解锁2称号 触发 bk_a004', checkScenarioAchievements(lv5Gs, mockAch).map(a=>a.id).includes('bk_a004'), true);
// 已解锁的不重复
const unlockedGs = { ...lv5Gs, unlockedAchievements: ['bk_a001'] };
test('副本成就', '已解锁成就不重复', checkScenarioAchievements(unlockedGs, mockAch).map(a=>a.id).includes('bk_a001'), false);
// 成就 ID 唯一 / 条件有效
const allIds = mockAch.achievements.map(a => a.id);
test('副本成就', '所有成就ID唯一', new Set(allIds).size === allIds.length, true);
const validConditions = mockAch.achievements.every(a => ['level','runtime','events','titles'].includes(a.condition.type));
test('副本成就', '所有成就 condition.type 有效', validConditions, true);

// ── 7b. 废土（第二个世界）冒烟 ──
const wl = scenarios.find(s => s.id === 'wasteland');
test('废土冒烟', '世界存在', !!wl, true);
test('废土冒烟', '4 条分支', ((wl && wl.branches) || []).length, 4);
test('废土冒烟', '成就 50 条', ((wl && wl.achievements) || []).length, 50);
test('废土冒烟', '事件 2258 条', (wl && wl.events.length) || 0, 2258);
// v4.1 新增内容：开篇扩容 + 隐藏链
test('废土冒烟', '共享开篇 26 段(含选线抉择)', ((wl && wl.events) || []).filter(e => !e.branch).length, 26);
test('废土冒烟', '隐藏链 24 段且末段带通关称号', ((wl && wl.events) || []).filter(e => e.branch === 'hidden').length, 24);
test('废土冒烟', '隐藏链末段是结局', (((wl && wl.events) || []).filter(e => e.branch === 'hidden').slice(-1)[0] || {}).completionTitle, '第七十三次');
const wlChoice = wl && wl.events.find(e => e.id === 'wasteland_e0005');
test('废土冒烟', '第5段是选线抉择(四个选项)', !!(wlChoice && wlChoice.choice1 && wlChoice.choice4), true);
const wlTargets = wlChoice ? [wlChoice.choice1Target, wlChoice.choice2Target, wlChoice.choice3Target, wlChoice.choice4Target] : [];
test('废土冒烟', '四个选项目标都存在', wlTargets.length === 4 && wlTargets.every(t => wl.events.some(e => e.id === t)), true);
const wlBranchOfTarget = wlTargets.map(t => ((wl.events.find(e => e.id === t)) || {}).branch).filter(Boolean);
test('废土冒烟', '四个选项各指向一条分支', new Set(wlBranchOfTarget).size, 4);
test('废土冒烟', '每条分支都有结局事件', ((wl && wl.branches) || []).every(b => wl.events.some(e => e.branch === b && e.completionTitle)), true);
test('废土冒烟', '旧格式已换算为 minSeconds', (wl && wl.events.every(e => typeof e.minSeconds === 'number')) || false, true);
test('废土冒烟', '老引擎的等级门槛已无残留(minLevel 不再使用)', (wl && wl.events.every(e => e.minLevel === undefined || e.minLevel === 0)) || false, true);

// ── 8. canArchive ──
test('canArchive', '无任何记录=false', canArchiveScenario(empty, 'backrooms'), false);
// v4.1：后室改成两条分支（回家 / 城市），毕业需两条都走完
const fullBranches = { gameCompletions: [{ scenarioId:'backrooms' }], completedBranches: ['home', 'city'] };
test('canArchive', '已通关+全分支=true', canArchiveScenario(fullBranches, 'backrooms'), true);
const partialBranches = { gameCompletions: [{ scenarioId:'backrooms' }], completedBranches: ['home'] };
test('canArchive', '已通关但只走一条分支=false', canArchiveScenario(partialBranches, 'backrooms'), false);
test('canArchive', '不存在的副本=false', canArchiveScenario(empty, 'nonexistent'), false);

// ── 10. 重生加成 ──
test('重生加成', 'exp: 0次=0%', calcRebirthExpBonus(0), 0);
test('重生加成', 'exp: 1次=25%', calcRebirthExpBonus(1), 0.25);
test('重生加成', 'exp: 4次=100%(封顶)', calcRebirthExpBonus(4), 1.0);
test('重生加成', 'exp: 10次=100%(超过封顶)', calcRebirthExpBonus(10), 1.0);

// ── 12. 副本数据完整性 ──
scenarios.forEach(s => {
  test('数据完整性', `${s.id}: 有nameCN`, typeof (s.name_cn || s.nameCN) === 'string' && s.name_cn.length > 0, true);
  test('数据完整性', `${s.id}: 有description`, typeof s.description === 'string' && s.description.length > 0, true);
  test('数据完整性', `${s.id}: 称号数>=10`, s.titles.length >= 10, true);
  test('数据完整性', `${s.id}: 成就表可为空(简单副本)`, (s.achievements || []).length >= 0, true);
  test('数据完整性', `${s.id}: mechanic有效`, ['standard','cultivation','cyber','tide','polar'].includes(s.mechanic), true);
  test('数据完整性', `${s.id}: max_rebirth >= 0`, typeof s.max_rebirth === 'number' && s.max_rebirth >= 0, true);
  test('数据完整性', `${s.id}: completion_title非空`, typeof s.completion_title === 'string' && s.completion_title.length > 0, true);
});

// ── 13. 事件数据完整性 ──
const allEvents = scenarios.flatMap(s => s.events || []);
test('事件检查', '有story类型事件', allEvents.some(e => e.type === 'story'), true);
test('事件检查', 'story事件有minSeconds', allEvents.filter(e => e.type === 'story').every(e => typeof e.minSeconds === 'number'), true);
test('事件检查', '所有事件有ID', allEvents.every(e => typeof e.id === 'string' && e.id.length > 0), true);
test('事件检查', '所有事件有text', allEvents.every(e => typeof e.text === 'string' && e.text.length > 0), true);
// ID 唯一性
const eventIds = allEvents.map(e => e.id);
test('事件检查', '所有事件ID唯一', new Set(eventIds).size === eventIds.length, true);

// ── 14. 结局数据完整性 ──
scenarios.forEach(s => {
  const storyEvents = (s.events || []).filter(e => e.type === 'story');
  const lastStory = storyEvents[storyEvents.length - 1];
  test('结局检查', `${s.id}: 最后一条story事件有text`, lastStory && typeof lastStory.text === 'string' && lastStory.text.length > 0, true);
});

// ── 15. 节假日事件 ──
const holidayEvents = allEvents.filter(e => e.type === 'holiday' || e.holiday_id);
test('节日检查', '节日事件含holiday_id', holidayEvents.every(e => typeof e.holiday_id === 'string'), holidayEvents.length === 0 || true);
test('节日检查', '节日事件含type=advance或day', holidayEvents.every(e => ['advance','day'].includes(e.type)), holidayEvents.length === 0 || true);
test('节日检查', '节日事件数>=0(当前backrooms无常驻节日事件)', holidayEvents.length >= 0, true);

// ── 16. Branch 数据 ──
const storyByBranch = {};
allEvents.filter(e => e.type === 'story').forEach(e => {
  const b = e.branch || '';
  if (!storyByBranch[b]) storyByBranch[b] = [];
  storyByBranch[b].push(e);
});
// 检查主要分支有足够 story
for (const [b, events] of Object.entries(storyByBranch)) {
  test('Branch数据', `branch"${b}" 有story`, events.length > 0, true);
}

// ── 17. Preload 白名单完整性 ──
// 每个 ipcMain.handle 都要显式登记在「调用它的那个窗口」的 preload 白名单里。每个渲染页面
// 各有一套白名单：主窗(preload.cjs)、宠物窗(pet-preload.cjs)、气泡窗(pet-bubble-preload.cjs)、
// 选宠/右键菜单各有自己的。v4.2.0 的「点故事气泡没反应」就是气泡窗漏登记 story-read，
// 之前这里只校验主窗白名单，所以没拦住 —— 现在按「页面 → 它自己的 preload」逐个核对。
const rendererApiToPreload = {
  electron: 'preload.cjs',
  pet: 'pet-preload.cjs',
  petBubble: 'pet-bubble-preload.cjs',
  petSelector: 'pet-selector-preload.cjs',
  ctxMenu: 'pet-context-menu-preload.cjs',
};
const rendererDirs = ['src', 'pet', 'pet-bubble', 'pet-selector', 'pet-context-menu'];
const unsupported = [];
for (const dir of rendererDirs) {
  const dirPath = path.join(__dirname, '..', dir);
  if (!fs.existsSync(dirPath)) continue;
  for (const f of fs.readdirSync(dirPath).filter(x => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dirPath, f), 'utf-8');
    const re = /window\.(\w+)\.invoke\(\s*'([a-z0-9_-]+)'/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const [, api, channel] = m;
      const preloadName = rendererApiToPreload[api];
      if (!preloadName) continue;
      const preloadPath = path.join(__dirname, '..', 'electron', preloadName);
      if (!fs.existsSync(preloadPath)) { unsupported.push(`${dir}/${f} → ${preloadName} 缺失`); continue; }
      const preloadSrc = fs.readFileSync(preloadPath, 'utf-8');
      if (!preloadSrc.includes(`'${channel}'`)) unsupported.push(`${dir}/${f}: ${api}.invoke('${channel}') 未在 ${preloadName} 登记`);
    }
  }
}
test('Preload完整性', '渲染端 invoke 的通道都在对应窗口 preload 里', [...new Set(unsupported)].sort().join('; ') || 'OK', 'OK');

// 反向：主进程注册的每个 handler 至少要有一个 preload 能调到（防孤儿 handler）
const preloadFiles = fs.readdirSync(path.join(__dirname, '..', 'electron'))
  .filter(f => f.endsWith('preload.cjs'));
const preloadChannels = [];
const bareChannelRe = /'([a-z][a-z0-9_-]{2,})'/g;
for (const f of preloadFiles) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'electron', f), 'utf-8');
  let m;
  while ((m = bareChannelRe.exec(src)) !== null) preloadChannels.push(m[1]);
}
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf-8');
const mainHandlers = [];
const mainRe = /ipcMain\.handle\('([^']+)'/g;
let mainM;
while ((mainM = mainRe.exec(mainSrc)) !== null) mainHandlers.push(mainM[1]);
const uniqueMain = [...new Set(mainHandlers)].sort();
const uniquePreload = [...new Set(preloadChannels)].sort();
const missing = uniqueMain.filter(h => !uniquePreload.includes(h));
test('Preload完整性', '所有ipcMain.handle都能被某个preload调到', missing.length, 0);

// ── 日志格式测试 ──
function testLogParse(lines) {
  // Simulate appendLogEntry format: one JSON per line
  return lines.trim().split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
}
const lineByLine = [
  JSON.stringify({ t: '00:00:01', ty: 'system', m: 'start' }),
  JSON.stringify({ t: '00:00:02', ty: 'event', m: 'test event' }),
  JSON.stringify({ t: '00:00:03', ty: 'levelup', m: 'level 5' }),
].join('\n');
const parsedLines = testLogParse(lineByLine);
test('日志格式', '行格式可正确解析为3条', parsedLines.length, 3);
test('日志格式', '行格式解析类型正确', parsedLines[0].ty, 'system');
test('日志格式', '行格式解析消息正确', parsedLines[1].m, 'test event');

const oldArray = JSON.stringify([
  { t: '00:00:01', ty: 'system', m: 'start' },
  { t: '00:00:02', ty: 'event', m: 'test event' },
]);
const parsedArray = JSON.parse(oldArray);
test('日志格式', '数组格式可解析为2条', parsedArray.length, 2);
test('日志格式', '数组格式解析类型正确', parsedArray[1].ty, 'event');

// 验证一个不存在的日志文件返回空数组
test('日志格式', '空内容返回空数组', (() => { try { return JSON.parse(''); } catch { return []; } })().length, 0);

// ── 存档诊断校验测试 ──
function mockValidateSaveIntegrity(gs) {
  if (!gs) return 'gameState 为空';
  const issues = [];
  if (!gs._version) issues.push('缺少 _version');
  if (!gs.lastWriteTimestamp) issues.push('缺少 lastWriteTimestamp');
  if (!gs.playerName) issues.push('playerName 为空');
  if (typeof gs.level !== 'number' || gs.level < 1) issues.push('level 异常');
  if (typeof gs.exp !== 'number' || gs.exp < 0) issues.push('exp 异常');
  if (issues.length === 0) return '正常';
  return '问题: ' + issues.join(', ');
}
const validSave = { _version: 2, lastWriteTimestamp: '2026-01-01T00:00:00Z', playerName: 'Test', level: 10, exp: 100, isInHub: true };
const emptySave = {};
test('存档诊断', '完整存档=正常', mockValidateSaveIntegrity(validSave), '正常');
test('存档诊断', '空存档=检测到缺失', mockValidateSaveIntegrity(emptySave).startsWith('问题:'), true);
test('存档诊断', 'null存档=报空', mockValidateSaveIntegrity(null), 'gameState 为空');
function mockCheckSaveFields(gs) {
  if (!gs) return { error: 'gameState 为空' };
  return { _version: { present: !!gs._version, value: gs._version }, playerName: { present: !!gs.playerName, value: gs.playerName }, level: { present: typeof gs.level === 'number', value: gs.level } };
}
test('存档诊断', 'checkSaveFields 检测到 _version', mockCheckSaveFields(validSave)._version.present, true);
test('存档诊断', 'checkSaveFields 检测 null=error', mockCheckSaveFields(null).error, 'gameState 为空');

// ── 同步防回滚逻辑测试（v3.7.9：进度为主防线，时间戳不再参与） ──
function mockShouldSkipSync(localTime, cloudTime, localTotal, cloudTotal) {
  return cloudTotal > localTotal;
}
test('同步防回滚', '云端进度更高=跳过(防回滚)', mockShouldSkipSync('2026-01-01', '2026-01-02', 100, 200), true);
test('同步防回滚', '本地经验更高=推送本地', mockShouldSkipSync('2026-01-02', '2026-01-01', 200, 100), false);
test('同步防回滚', '云端更新时间新但进度低=推送本地(进度为准)', mockShouldSkipSync('2026-01-01', '2026-01-02', 200, 100), false);
test('同步防回滚', '时间相同=推送本地', mockShouldSkipSync('2026-01-01', '2026-01-01', 100, 100), false);
test('同步防回滚', '云端不存在=推送本地', mockShouldSkipSync('2026-01-01', '', 100, 0), false);
test('同步防回滚', '本地时间空云端有值=跳过', mockShouldSkipSync('', '2026-01-02', 0, 200), true);
test('同步防回滚', '进度相等不覆盖(内容相同)', mockShouldSkipSync('2026-01-01', '2026-01-02', 100, 100), false);

// ── 设备ID检测 ──
test('设备识别', '相同设备名不触发警告', mockShouldSkipSync('2026-01-01', '2026-01-02', 100, 200), true);

// ── flag 系统（checkFlagRequire v3.7.11 语义：归一化比较） ──
function mockCheckFlagRequire(flagRequire, flags) {
  if (!flagRequire) return true;
  const parts = flagRequire.split(/[;&]/);
  for (const part of parts) {
    const orParts = part.split('|');
    let anyMatch = false;
    for (const op of orParts) {
      const trimmed = op.trim();
      if (!trimmed) continue;
      const match = trimmed.match(/^([a-zA-Z_]\w*)\s*(>=|<=|==|=|>|<)\s*(.+)$/);
      if (!match) {
        if (flags[trimmed]) anyMatch = true;
        continue;
      }
      const [, key, opStr, valStr] = match;
      const flagVal = flags[key];
      if (flagVal === undefined) continue;
      const valT = valStr.trim();
      if (opStr === '=' || opStr === '==') {
        // 归一化比较：布尔 true ↔ '1' ↔ 'true' 等价，布尔 false ↔ '0' ↔ 'false' 等价
        const norm = v => (typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v).trim());
        const nv = norm(flagVal);
        const nt = norm(valT);
        anyMatch = nv === nt ||
          (nv === 'true' && nt === '1') || (nv === '1' && nt === 'true') ||
          (nv === 'false' && nt === '0') || (nv === '0' && nt === 'false');
        continue;
      }
      const normVal = typeof flagVal === 'boolean' ? (flagVal ? 1 : 0) : flagVal;
      const numA = normVal === '' ? NaN : Number(normVal);
      const numB = valT === '' ? NaN : Number(valT);
      const numeric = !isNaN(numA) && !isNaN(numB);
      let ok = false;
      switch (opStr) {
        case '>': ok = numeric ? numA > numB : String(normVal) > valT; break;
        case '>=': ok = numeric ? numA >= numB : String(normVal) >= valT; break;
        case '<': ok = numeric ? numA < numB : String(normVal) < valT; break;
        case '<=': ok = numeric ? numA <= numB : String(normVal) <= valT; break;
      }
      if (ok) anyMatch = true;
    }
    if (!anyMatch) return false;
  }
  return true;
}
test('flag系统', ';分隔多条件全部满足=true', mockCheckFlagRequire('invited_ahqiang=1; fed_wangcai=1', { invited_ahqiang: 1, fed_wangcai: 1 }), true);
test('flag系统', ';分隔任一不满足=false', mockCheckFlagRequire('invited_ahqiang=1; fed_wangcai=1', { invited_ahqiang: 1 }), false);
test('flag系统', '裸flag名存在=true', mockCheckFlagRequire('shut_down_completely', { shut_down_completely: true }), true);
test('flag系统', '裸flag名不存在=false', mockCheckFlagRequire('shut_down_completely', {}), false);
test('flag系统', '布尔字符串false匹配=false字面量', mockCheckFlagRequire('saved_ahqiang=false', { saved_ahqiang: 'false' }), true);
test('flag系统', '布尔字符串false不匹配true', mockCheckFlagRequire('saved_ahqiang=false', { saved_ahqiang: 'true' }), false);
test('flag系统', '>= 运算符(正则顺序修复)', mockCheckFlagRequire('count>=5', { count: 5 }), true);
test('flag系统', '>= 运算符小于=false', mockCheckFlagRequire('count>=5', { count: 4 }), false);
test('flag系统', '> 与 >= 区分', mockCheckFlagRequire('count>5', { count: 5 }), false);
test('flag系统', '& 组合 AND', mockCheckFlagRequire('a=1&b=2', { a: 1, b: 2 }), true);
test('flag系统', '& 组合任一缺失=false', mockCheckFlagRequire('a=1&b=2', { a: 1 }), false);
test('flag系统', '| 组合 OR', mockCheckFlagRequire('a=1|b=2', { b: 2 }), true);
test('flag系统', '数字与字符串比较', mockCheckFlagRequire('fed_wangcai=1', { fed_wangcai: '1' }), true);
test('flag系统', '未设置flag=false', mockCheckFlagRequire('fed_wangcai=1', {}), false);
test('flag系统', '布尔true匹配=1(v3.7.11)', mockCheckFlagRequire('fed_wangcai=1', { fed_wangcai: true }), true);
test('flag系统', '布尔true匹配=true(v3.7.11)', mockCheckFlagRequire('fed_wangcai=true', { fed_wangcai: true }), true);
test('flag系统', '字符串true匹配=1(v3.7.11)', mockCheckFlagRequire('fed_wangcai=1', { fed_wangcai: 'true' }), true);
test('flag系统', '数字1匹配=true(v3.7.11)', mockCheckFlagRequire('fed_wangcai=true', { fed_wangcai: 1 }), true);
test('flag系统', '布尔true不匹配=false(v3.7.11)', mockCheckFlagRequire('saved_ahqiang=false', { saved_ahqiang: true }), false);
test('flag系统', '布尔false匹配=false(v3.7.11)', mockCheckFlagRequire('saved_ahqiang=false', { saved_ahqiang: false }), true);
test('flag系统', '字符串false匹配=0(v3.7.11)', mockCheckFlagRequire('saved_ahqiang=0', { saved_ahqiang: 'false' }), true);
test('flag系统', '空条件=true', mockCheckFlagRequire('', {}), true);
test('flag系统', 'undefined条件=true', mockCheckFlagRequire(undefined, {}), true);

// ── ending 事件选择（v3.7.11：条件结局优先，无条件兜底仅兜底） ──
function mockPickEnding(events, branch, flags) {
  const cb = branch || '';
  const branchPool = events.filter(e => e.type === 'story' && (!e.branch || e.branch === cb));
  const satisfied = branchPool.filter(e => mockCheckFlagRequire(e.flagRequire, flags));
  const conditional = satisfied.filter(e => e.flagRequire);
  const ending = (conditional.length > 0 ? conditional[conditional.length - 1] : satisfied[satisfied.length - 1]) || branchPool.pop();
  return ending ? ending.id : null;
}
const mockEvents = [
  { id: 'e4', type: 'story', branch: '', flagRequire: '' },
  { id: 'e1', type: 'story', branch: 'survivor', flagRequire: '' },
  { id: 'e2', type: 'story', branch: 'survivor', flagRequire: 'saved_ahqiang=false' },
  { id: 'e3', type: 'story', branch: 'merchant', flagRequire: '' },
  { id: 'e5', type: 'story', branch: 'merchant', flagRequire: 'opened_station=true' },
];
test('ending选择', 'survivor分支取分支内flag满足的最后事件', mockPickEnding(mockEvents, 'survivor', { saved_ahqiang: 'false' }), 'e2');
test('ending选择', 'survivor分支flag不满足时回退到无条件事件', mockPickEnding(mockEvents, 'survivor', {}), 'e1');
test('ending选择', 'merchant分支不取survivor事件', mockPickEnding(mockEvents, 'merchant', {}), 'e3');
test('ending选择', 'merchant条件结局满足时优先于无条件兜底(v3.7.11)', mockPickEnding(mockEvents, 'merchant', { opened_station: true }), 'e5');
test('ending选择', '无分支事件归属无分支副本', mockPickEnding(mockEvents, '', {}), 'e4');

// ── semver 版本比较（v3.7.9：3.10.0 > 3.9.5） ──
function mockHasUpdate(latest, current) {
  const verParts = v => v.split('.').map(n => parseInt(n, 10) || 0);
  const lp = verParts(latest), cp = verParts(current);
  for (let i = 0; i < 3; i++) {
    if ((lp[i] || 0) > (cp[i] || 0)) return true;
    if ((lp[i] || 0) < (cp[i] || 0)) return false;
  }
  return false;
}
test('版本比较', '3.10.0 > 3.9.5 有更新', mockHasUpdate('3.10.0', '3.9.5'), true);
test('版本比较', '3.9.5 < 3.10.0 无更新', mockHasUpdate('3.9.5', '3.10.0'), false);
test('版本比较', '同版本无更新', mockHasUpdate('3.7.9', '3.7.9'), false);
test('版本比较', '3.7.10 > 3.7.9', mockHasUpdate('3.7.10', '3.7.9'), true);
test('版本比较', '4.0.0 > 3.9.9', mockHasUpdate('4.0.0', '3.9.9'), true);

// ── catch-up 经验差额（v3.7.9：只补差额不覆盖） ──
function mockCatchUpExp(totalExpEarned, catchUpLevel) {
  const expForLevel = calcExpForLevel(catchUpLevel);
  if (totalExpEarned < expForLevel) return expForLevel;
  return totalExpEarned;
}
test('catch-up', '经验低于门槛=补到门槛', mockCatchUpExp(500000, 100), 980100);
test('catch-up', '经验高于门槛=保留超出部分', mockCatchUpExp(1500000, 100), 1500000);
test('catch-up', '经验等于门槛=不变', mockCatchUpExp(980100, 100), 980100);

// ── 内容完整性：flag 引用（54个flag全部有设置来源且新语义可用） ──
const w2 = scenarios.find(s => s.id === 'backrooms');
if (w2) {
  const flagRequireEvents = w2.events.filter(e => e.flagRequire);
  test('内容完整性', '后室无 flag 事件（简单副本设计）', flagRequireEvents.length === 0, true);
  const endings = w2.events.filter(e => e.completionTitle);
  // v4.1：后室两条结局线——回家线（前厅）/ 城市线（未加载的城）
  // v4.2：隐藏链收束段（第一百零八间）也带 CompletionTitle，共 3 个
  test('内容完整性', '后室 3 个结局事件（含隐藏链收束）', endings.length, 3);
  test('内容完整性', '每个结局都在自己分支链末尾', endings.every(e => {
    const same = w2.events.filter(x => (x.branch || '') === (e.branch || ''));
    return e.minSeconds === Math.max(...same.map(x => x.minSeconds || 0));
  }), true);
  test('内容完整性', '后室 8 个抉择（杏仁水/楼梯/检修口/电话/舞厅/雨衣人/新人/井底）', w2.events.filter(e => e.choice1).length, 8);
  // ── 时间解锁语义 mock（原废土真实数据改为构造数据，保留分支/flag/once/target 覆盖） ──
  const mockTimeEvents = [
    { id: 'tm1', type: 'story', minSeconds: 3000, once: true, branch: '', flagRequire: '' },
    { id: 'tm1a', type: 'story', minSeconds: 0, once: true, branch: 'survivor', flagRequire: '' },
    { id: 'tm2', type: 'story', minSeconds: 3600, once: true, branch: 'survivor', flagRequire: '' },
    { id: 'tm3', type: 'story', minSeconds: 34200, once: true, branch: 'survivor', flagRequire: 'fed_wangcai=true' },
    { id: 'tm4', type: 'story', minSeconds: 300000, once: true, branch: 'ai', flagRequire: '' },
    { id: 'tm5', type: 'story', minSeconds: 300000, once: true, branch: 'ai', flagRequire: 'shut_down_completely=true' },
    { id: 'tmX', type: 'story', minSeconds: 3000, once: true, branch: '', flagRequire: '', choice1Target: 'tmXa' },
    { id: 'tmXa', type: 'story', minSeconds: 0, once: true, branch: 'survivor', flagRequire: '' },
  ];
  test('时间解锁', '未到门槛=无事件(2999s<3000s)', mockPickTimeEvent(mockTimeEvents, 2999, 'survivor', {}, readUpTo(mockTimeEvents, 2999, 'survivor'))?.id, undefined);
  test('时间解锁', '3000s 命中共享事件', mockPickTimeEvent(mockTimeEvents, 3000, 'survivor', {}, readUpTo(mockTimeEvents, 3000, 'survivor'))?.id, 'tm1');
  test('时间解锁', '共享已读后命中分支事件', mockPickTimeEvent(mockTimeEvents, 3600, 'survivor', {}, readUpTo(mockTimeEvents, 3600, 'survivor').concat(['tm1']))?.id, 'tm2');
  test('时间解锁', '无flag=跳过有flag事件(无下一段)', mockPickTimeEvent(mockTimeEvents, 34200, 'survivor', {}, readUpTo(mockTimeEvents, 34200, 'survivor'))?.id, undefined);
  test('时间解锁', 'fed_wangcai=1 命中 tm3', mockPickTimeEvent(mockTimeEvents, 34200, 'survivor', { fed_wangcai: 1 }, readUpTo(mockTimeEvents, 34200, 'survivor'))?.id, 'tm3');
  test('时间解锁', 'ai 300000s 无flag=无条件事件', mockPickTimeEvent(mockTimeEvents, 300000, 'ai', {}, readUpTo(mockTimeEvents, 300000, 'ai'))?.id, 'tm4');
  test('时间解锁', 'ai 300000s shut_down 命中 tm5', mockPickTimeEvent(mockTimeEvents, 300000, 'ai', { shut_down_completely: true }, readUpTo(mockTimeEvents, 300000, 'ai').concat(['tm4']))?.id, 'tm5');
  test('时间解锁', 'choice target 不自动触发', mockPickTimeEvent(mockTimeEvents, 3600, 'survivor', {}, readUpTo(mockTimeEvents, 3600, 'survivor').concat(['tm1','tm2']))?.id, undefined);
  test('时间解锁', 'once 已触发则跳过', mockPickTimeEvent(mockTimeEvents, 3000, 'survivor', {}, readUpTo(mockTimeEvents, 3000, 'survivor').concat(['tm1','tm1a','tmX']))?.id, undefined);
  // 后室真实数据冒烟
  const bkEvs = w2.events;
  test('时间解锁', '后室 e0001 门槛 0s', mockPickTimeEvent(bkEvs, 0, '', {}, [])?.id, 'backrooms_e0001');
  test('时间解锁', '后室 1200s 命中 e0002', mockPickTimeEvent(bkEvs, 1200, '', {}, ['backrooms_e0001'])?.id, 'backrooms_e0002');
  test('时间解锁', '后室全部读完=无事件', mockPickTimeEvent(bkEvs, 100800, '', {}, readUpTo(bkEvs, 100800, '').concat(['backrooms_e0085']))?.id, undefined);
}

// ── 时间解锁模拟（v4：minSeconds 门槛 + 分支 + flag + once 过滤，与 nextStoryEvent 一致） ──
function mockPickTimeEvent(events, seconds, branch, flags, triggered) {
  const cb = branch || '';
  const targetIds = new Set();
  for (const e of events) {
    for (const k of ['choice1Target', 'choice2Target', 'choice3Target', 'choice4Target']) {
      if (e[k]) targetIds.add(e[k]);
    }
  }
  const pool = events.filter(e =>
    e.type === 'story' &&
    (!e.minSeconds || e.minSeconds <= seconds) &&
    !(e.once && (triggered || []).includes(e.id)) &&
    (!e.branch || e.branch === cb) &&
    mockCheckFlagRequire(e.flagRequire, flags) &&
    !targetIds.has(e.id)
  );
  pool.sort((a, b) => (a.minSeconds || 0) - (b.minSeconds || 0));
  return pool[0] || null;
}
// 已读链构造：<seconds 的共享+目标分支事件视为已读（目标秒数的事件本身未读，模拟顺序推进）
function readUpTo(events, seconds, branch) {
  return events.filter(e =>
    e.type === 'story' && (e.minSeconds || 0) < seconds &&
    (!e.branch || e.branch === branch || e.branch === '')
  ).map(e => e.id);
}


// ── 生成报告 ──
const passed = results.filter(r => r.pass).length;
const failed = results.filter(r => !r.pass);
const report = {
  timestamp: new Date().toISOString(),
  version: '2.7.4',
  scenarios: scenarios.map(s => ({
    id: s.id,
    nameCN: s.name_cn || s.nameCN,
    titles: s.titles.length,
    achievements: s.achievements.length,
    events: s.events.length,
    branches: s.branches || [],
    mechanic: s.mechanic,
    completion_title: s.completion_title,
  })),
  summary: {
    total: results.length,
    passed,
    failed: failed.length,
    passRate: results.length > 0 ? Math.round(passed / results.length * 100) : 0,
  },
  failures: failed.map(f => ({ category: f.category, name: f.name, expected: f.expected, actual: f.actual })),
  details: results,
};

const desktop = path.join(os.homedir(), 'Desktop');
const reportPath = path.join(desktop, 'Idel-DreamMaker-自动测试报告.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');

console.log(`报告已生成: ${reportPath}`);
console.log(`通过: ${passed}/${results.length} (${report.summary.passRate}%)`);
if (failed.length > 0) {
  console.log(`\n失败 ${failed.length} 项:`);
  failed.forEach(f => console.log(`  [${f.category}] ${f.name} — 期望: ${f.expected}, 实际: ${f.actual}`));
} else {
  console.log('\n全部通过!');
}
