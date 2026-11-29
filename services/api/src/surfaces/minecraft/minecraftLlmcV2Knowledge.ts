import { MAP_LEGEND_V2_EN } from '../../contracts/minecraftMapLegendV2.js';
import { END_BOW_KNOWLEDGE, NETHER_BY_SECONDS, PREP_DESCENT_RULE_EN, PREP_RULES_WORDS, SAFETY_FIRST, SAFETY_FIRST_EN } from './minecraftLlmcPrepRules.js';
import { factsIn, hasKind, nearKinds } from './minecraftPlanFacts.js';
import type { PlanKind } from '@shannon/mind';
import { FOOD_ACQUISITION_KNOWLEDGE, HUNT_FOOD_KNOWLEDGE } from './minecraftFoodAcquisition.js';
import { MATERIAL_ACQUISITION_LINES } from './minecraftRequestKnowledge.js';
import { NIGHT_FIGHT_LINES, REQUEST_NIGHT_LINE, REQUEST_STEPS_LINES } from './minecraftRequestSteps.js';
import { REQUEST_PEOPLE_LINES } from './minecraftRequestPeople.js';
import { SLEEP_EXCEPT } from '../../contracts/minecraftSleepWords.js';
import { ATTACK_SECONDS_MAX, ENDERMAN_FIGHT_SECONDS_MAX, FIGHT_SECONDS_MAX } from '../../contracts/minecraftActLimits.js';
/**
 * mb-llmc v2 (改修案 2.1): the mode's instructions and knowledge, cut once more from `minecraftKnowledgeCore.ts` (own prompt):
 * - `V2_ALWAYS`: what every decision needs (how to decide, how to read the live state, the map, falls, enemies, the plan). With the header,
 *   the decision protocol and the reading (`anthropicFcaMinecraftSystem.ts`) it is the cached system text, aimed at three thousand tokens.
 * - `V2_STAGES`: the knowledge of a stage of the route (materials, the Nether, the blazes, the pearls and eyes, the End), which the code picks
 *   from the plan's current node, the dimension and what has happened (`stagesFor`) and puts after the cache's last mark, before the live state
 *   (`stageKnowledge`). The own-prompt text had all of them in the cached text (1.8k tokens) for every decision.
 * What each rule of `minecraftKnowledgeCore.ts` became is in `docs/minecraft-llmc-v2-2026-10.md`. A line is for what no code says or keeps:
 * the walk's rules are `around` and `route`, the stops of the map are the act preflight's. Change these words only between supervised runs.
 */
/**
 * The goal and the owner's yardstick (mb-llmc-cand 11, chapter 4 A): the numbers are `DRAGON_MILESTONES` (`minecraftLlmcRoad.ts`), one constant.
 * GPT's blind review of the prompt (2026-10-28, owner approved): the rules a decision follows (the order of priority, the preparation, the urgent answer, what
 * a reason does not skip) are here in the instructions; the live state and the results say facts and states only. A rule is said once: the number of acts is
 * `V2_DECIDE`'s and the limit of hands `mc_act`'s; the descent's requirement is `PREP_DESCENT_RULE`'s (also the first plan's, in Japanese; the always-on text carries `PREP_DESCENT_RULE_EN`).
 */
const GOAL = [
  '## Purpose and yardstick (目的と物差し)',
  `- The purpose is the task's goal. The owner's yardstick is speed: a dragon kill within 3 hours (ideally 1.5 hours). Aim to enter the Nether in about ${Math.round(NETHER_BY_SECONDS / 60)} minutes (preparation included), moving smoothly.`,
  '- Order of priority: avoid imminent danger → meet the preparation requirements (準備の決まり: before descending, before the gate; the End check may wait until behind the stronghold) → advance quickly to the goal (staying alive matters as much as speed: a death loses items and time, and costs more time than caution does). '
    + 'Never stop or complete early because of time. The yardstick is a guide, not something that decides a hand.',
].join('\n');

/** The descent's preparation as a rule for choosing the action (one place; the live state and the results say only the state of it). */
const PREP = PREP_DESCENT_RULE_EN;

const DECIDE = [
  '## How to decide (how to write hands: mc_act)',
  '- Every decision, read live and plan, then decide.',
  '- Stack the known follow-up in the same act, 2 to 3 hands (make then equip, kill then pick up, go then work): a one-hand act ends before the next decision does (median 4 s) and the body idles, a third of a run. Stack only when the next hand does not need the result. A run of the same hand: repeat, the count of done and mine, the seconds of go. Read the result again for a moving target or an unknown route. '
    + 'Replace an in-progress hand only on danger, failure or a change of goal. Write what you need later in the act\'s keep (it goes on the ledger). Keep what was promised; if you dip into it, write its number and the reason in why.',
  '- A why starts with the section tag (「[p1.2] 丸石でハーフブロック」). For a different section, write its number and the reason. Keep counts already observed apart from counts marked 「これから」 (still to come).',
  '- Write coordinates and dangers needed later in the plan or a why (the history keeps only each hand\'s line). When stopped, fix the premise that did not hold. Never issue the same hand unchanged. '
    + 'Changing only the coordinates, the direction or the limit may leave the same obstacle or missing permission.',
  '- When unsure, after the same stop twice, after a fall, or when live shows look: make an investigating decision with mc_view or mc_probe (same stop → history and path or sight; fell → column; enemy → around). '
    + 'If the investigation shows the cause, use it. Once the cause is known, write one line into the current section with plan_update\'s forbid (things not to do) or caution (things to watch out for) op (it appears in plan.rules).',
  '- A wait-only act only when nothing else can be done (waiting stops the plan: one run lost a quarter of its time); the why names what is awaited and the reason. Do not wait for the night: put one sleep hand in a work act (the body lies down at dusk). A furnace take may be sent early; do other work while it burns.',
  '- Do not re-dig with exposeOk a cell where a 「見られる」 stop occurred. Dig a different cell that cannot be seen (the side away from the enemy, rock below). Do not dig or walk in a direction that approaches the enemy\'s side. '
    + 'Do not chase a target when attack stopped twice with 「対象に届かない」 (wait for it to come with hold, or move away). Do not travel far or chase enemies while lacking food, a shield or golden armour.',
  '- Do not skip a section against a note you wrote yourself (plan.rules). Review the plan when the dimension changes.',
].join('\n');

/**
 * An urgent decision (GPT's review 2026-10-28: the rule was in the live state's 「answer」, a live that is data; it is here, the live state says only
 * that it is the short one).
 */
const URGENT = [
  '## Urgent decisions (「急ぎの時」)',
  '- In a decision where live\'s mode is 「急ぎの版」: think in 2 to 3 sentences, send one mc_act with at most 3 hands in total, and keep the why to 20 characters or fewer (「[急ぎ] …」). '
    + 'Move away, put a block between you and the enemy, eat: before any mining or crafting. If the footing says 「敵に押されると落ちる」, moving away from the gap comes first. '
    + 'The block goes against a melee enemy, not against a dragon\'s breath cloud (it lies on the floor and passes through walls; a ring did not stop it): the cloud line says the way out. '
    + 'If 「今いる所は … から見える」 appears, get out of sight before enclosing or eating. If an urgent line says 「詰めて斬れる」, its fight comes first.',
  // try1124b (the owner's test 11/24: 15 of 38 acts were replaced by the next decision before they arrived; in a replay the moves were 1 to 6 m in 14 of 15 answers).
  // Run of 11/26 (4th): the fixed urgent line said 「attack untilDead を先頭」 for a hoglin (40 health) with a wooden sword.
  '- Count a fight before attack untilDead: hits = enemy health / your sword\'s damage (wooden 3.4 measured), about 0.6 s a hit, and every enemy near you keeps hitting meanwhile.',
  '- A move away is one go or walk of 10 blocks or more: a move of 1 to 4 blocks leaves the enemy as near, and the next decision replaces it.',
  // Run of 11/26 (6th): struck by an enderman beside lava, set on fire, ate while burning (4.1 to 2.1 in the meal) and burned to death.
  '- 燃えている間は 1 秒に 1 減る。ネザーでは水で消せない。',
].join('\n');

/**
 * The dictionary of the live state (D3): every field the model may see, one line each: what it is, its units, what its absence means. Notion 09-1c 2-2
 * P1 (2026-10-24): an absent field is not an absent fact (a field is cut by relevance, unmeasured, unloaded, past its range, or left out of the urgent
 * state); the plan's done is a count of nodes, its next is the order, not what can be done now.
 */
const LIVE = [
  '## Dictionary of live\'s fields (facts made by code; they decide no hand)',
  '- A field that is absent is not necessarily absent in fact (it was cut as irrelevant, unmeasured, unloaded, out of range, or left out of the urgent version 「急ぎの版」). Probe or view only an unknown that bears on safety or success.',
  '- plan: done (sections and whole counted as done; not a completion rate), next (the next 3 planned sections; not necessarily doable now), blocked, rules (the forbid and caution lines of the current section and its parent; at most 8). '
    + 'The code marks a section done once observation satisfies its completion condition (doneWhen), so done does not mean it was completed just now.',
  '- urgent: the reason for urgency (an enemy is near; low health with an enemy present; the previous act stopped on a reflex or stopIf).',
  '- planNow: the current section as 「[p6.4] 題（済む条件: …／今: 未: 足りない物 数/要る数）＠座標（道: 親›子）」, i.e. [id] title (done when: … / now: unmet: missing item have/need) @coordinates (path: parent›child). 「今:」 is the condition read against the current observation. '
    + 'road, meter (dragon task only): road is the order of the top-level sections (✓ done, ◀ now, （止）stopped, （未・飛ばした）an open section before the current one); meter is the seconds since the start and 「あと」 (remaining) or 「遅れ」 (behind) for the next milestone (a preparation milestone comes with the current counts).',
  '- around: the 1-step cells in the 8 directions around the feet, the cell above the head and the cell below the feet (without digging or placing; up 1, down 3; a diagonal only when the corner columns are open), and the horizontal 6 cells beyond them (full coordinates). '
    + 'A place not written is solid rock (dig through it) or not on the map (unknown). 「掘る (x,y,z) 石の類（溶岩の隣: …）」 is a cell where lava flows in when it is opened.',
  '- route: the road to the current section\'s ＠coordinates (the nearest standing position reachable without digging, waypoints, k cells to dig). It does not consider enemies or health (a stand on the enemy\'s side is no retreat). If the destination is off the map, the road beyond is unknown. '
    + 'liquid, obsidian: the distance to water, lava and obsidian in order of nearness, whether it can be reached (up to 5 m), and the blocks between (obsidian only in the obsidian section; a cell next to both water and lava = opening it makes them meet).',
  '- investigation: the answers of the probe the head ran after a surprise. stops, jobs, events: the recent stops; outside jobs such as furnaces with the seconds left; what happened after the previous decision.',
  '- map: the map by layer (symbols in the legend below). landmarks: landmarks (one marked [overworld] is in another dimension; directions and up/down are from the current feet). scan: the body\'s scan (once, after a change such as a dimension change). '
    + 'lastResults: the previous results that are not in the history, once only (the 3×3×3 around a stopped hand, a view\'s map, a probe\'s continuation).',
  '- state: inside (the structure you are in), worn (armour durability 耐久 left/max), health (体力, 0–20; one heart = 2), fullness (満腹, 0–20), fullnessLostIn5min (the fullness points lost in the last 5 minutes; points regained by eating are not subtracted; absent when the record is short), saturation (hidden fullness), oxygen (息 n/20), minutes (minutes elapsed in the task). '
    + 'inventory: the items (name×count; the durability of a tool shows as 耐久left/max). 「ほか N 件は略」 = omitted ones (an omitted item may exist).',
  '- foodPoints: total (food points = the sum of the food items carried; separate from fullness) and items.',
  '- threats: one enemy per line (#id name distance (coordinates) direction・visibility). A line appears within 24 m (creeper and enderman 32 m, projectile kinds 48 m). '
    + 'Visibility: 見える（射線の中）= you can be shot there / 見えない・道はある = it will come around / 壁の向こうで届かない = not urgent / 飛び道具 = a kind that shoots from far away / 無い = unmeasured. '
    + 'The rest are 「ほか N 体」. near: non-hostile creatures and dropped items (within 16 m).',
  '- queue: the body\'s queue (▶ running, ・ waiting).',
].join('\n');

const MAP = [
  '## Map (backup) (地図)',
  '- 足=(x,y,z) is the feet cell; the head is y+1. North is up, west is left. Symbols are one character each:',
  // The body's legend (mb-llmc-cand 2), its symbol lines in English here; a test keeps the symbols of each line equal to the body's. Its title line (north up, row heads, column ticks) is said by the live map's own heading.
  ...MAP_LEGEND_V2_EN,
  '縦 (x,z) 上:/下: lines give the column above the feet (from the head cell up) and below (from the cell under the feet down) (「上: y=46〜51 .×6 / y=52 #」 = air for 6 levels, then stone above).',
].join('\n');

const FALLS = [
  '## Falls, water, lava, gaps (「落ちる・水・溶岩・空所」)',
  '- Never dig straight down with bare hands. Do not dig down while in water or directly above it. Do not dig or walk next to lava (L, l). Descend only a drop of n≤3; for 4 or more use vertical stairs or water at the landing point.',
  '- Cross a gap (a lava sea, a deep hole, a cliff) through a tunnel in rock one level below the edge, or on a bridge with walls placed at the feet and on both sides for every cell. Never use a 1-wide bridge without walls. '
    + 'While footing shows 「敵に押されると落ちる」, do not stand still, jump or stack at the edge.',
  '- Digging in water is very slow; the body first steadies its feet and stops a stream. Never repeat the same dig; re-plan from its note.',
].join('\n');

/** The coordinator, 2026-11-03 (leg 2's plan 5.10: the sea and the night on the 1.4 km walk, the phantoms for a body that has not slept). */
const LONG_WALK = '- 地上の長い歩き（1 km 超）は朝に出る（要塞が今の節なら適用しない）。ベッドで寝ると夜を飛ばせる。';
/** The coordinator's outside view of 11/4 (night-rules-external-20261104.md): the hour to stop starting, the night before the armour, the climb. */
const PREP_NIGHT_STOP = '- ベッドがあれば、11500 を過ぎて地上にいたら長い移動・探索を始めず、洞窟から離れた岩の中に 1×2 を掘って塞ぎ、12542 に寝る（敵は壁越しでも水平 8・上下 5 で寝させない）。'
  + 'sleep の手は起きたらベッドを拾い直す。鉄の兜・胸の前は夜に地上を歩かない。地上に着くのが 12500〜23500 になるなら岩の中で寝てから上る。';
/** Run qr7 (a cake, 65 moves): with no bed and no weapon the night's line may have been read as 「dig a hole and wait」, which does not bring the morning (a hypothesis, not confirmed). */
const NO_BED_NIGHT = '- ベッドが無い間は、岩の中で待っても朝は早く来ない（時間が過ぎるだけ）。穴に入るのは、石のツルハシがあり、地下で鉱石を掘る作業がある時に、塞いだ縦穴を下りる入口にする場合だけ（夜の促しの A と同じ。待つためではない）。'
  + 'それ以外の夜は、囲いか水辺・草原の近くでできる仕事（作業台での製作、牛や鶏の近くの作業）を進め、洞窟と遠出だけ朝にする（要塞が今の節なら遠出も朝にしない）。理由: 穴で待つのは時間が過ぎるだけで、実走では夜の穴に 13 回入り、掘れずに止まった。';
/**
 * With 12 eyes on the ground the stages are prep and stronghold at once, and prep's "walk long ways in the morning" and "stop starting at 11500"
 * went in with the stronghold's "go on through the night, no hole before dark" (the outside review of 11/10, Q1; end1109s14's detour to a village
 * to sleep, ~190 s, may be this). While the stronghold stage is on, its night line is the only one: these two are taken out of prep's text.
 */
const PREP_NIGHT_LINES: ReadonlySet<string> = new Set([LONG_WALK, PREP_NIGHT_STOP]);
const PREP_NIGHT_ELSEWHERE = '- 夜と長い道の動き方は、下のストロングホールドの段の行に従う（材料の段の「朝に出る」「11500 を過ぎたら始めない」はこの場面では使わない）。';
function stageText(id: StageId, ids: readonly StageId[], request = false): string {
  const stronghold = id === 'prep' && ids.includes('stronghold');
  if (id !== 'prep' || (!stronghold && !request)) return V2_STAGES[id];
  const all = V2_STAGES.prep.split('\n');
  // A request of one thing: its steps go first and its night replaces the whole game's (the whole game keeps both as they were).
  const lines = request ? [all[0]!, ...REQUEST_STEPS_LINES, ...REQUEST_PEOPLE_LINES, ...all.slice(1).map(line => line === NO_BED_NIGHT ? REQUEST_NIGHT_LINE : line)] : all;
  if (!stronghold) return lines.join('\n');
  const at = lines.findIndex(line => PREP_NIGHT_LINES.has(line));
  const kept = lines.filter(line => !PREP_NIGHT_LINES.has(line));
  kept.splice(at < 0 ? 1 : at, 0, PREP_NIGHT_ELSEWHERE);
  return kept.join('\n');
}

const DANGER = [
  '## Enemies and health (「敵と体力」)',
  '- The body\'s self-defence (the owner\'s decision): while at most 2 enemies target you within 4 m and at most 4 enemies are within 8 m, the body kills them before it is hit (accept, whatever the health; it does not flee even at health 8 or below), because failing to escape and being hit in the back costs more. '
    + 'It hits a creeper and then backs out of the blast range, and with a shield it raises it when the creeper starts to swell. Neutral mobs such as endermen and piglins are not engaged until they turn hostile (kill them only when there is a purpose such as pearls or gold: put them in accept and attack). '
    + 'Over those counts (3 or more within 4 m, 5 or more within 8 m) the body does not start a fight itself (at health 8 or below it flees), so you move away, enclose yourself or eat first.',
  // The death-avoiding rule is said here once for every stage (the stages' knowledge no longer repeats it).
  SAFETY_FIRST_EN,
  '- The body\'s reflexes (lava, drowning, falling, burning, explosions, projectiles, fleeing at health 8 or below, the meal when nearly dead) are done by the body, which returns what it did. What comes after that is yours.',
  '- For a risky act use stopIf: hostileWithin 8 to 12 at night, in caves and in the Nether (10 for creepers); hpBelow around 12 (lower than the current health) for an act that passes through a line of fire; hostileWithin for a wait-to-strike act. '
    + 'Put in accept only the enemies you decided to fight, and for an act that should stop on the other enemies use hostileWithin (what accept means: mc_act\'s 「止める・守る」). '
    // end1109f12b: a go with accept [wither_skeleton] dug through the wall to it; struck from 20 to 10 on the way, then lost the trade at 12. Run 4 (11/10): a go with accept [zombie] and no fighting hand, 4 hits, 10 health.
    + 'Never put a melee enemy in a go\'s accept (the go does not stop, walks beside the enemy and keeps digging through walls, and you are hit with no hand heading for the enemy). For an enemy that is hitting you, first attack target=#id untilDead (fight if you have a sword or axe).',
  '- At health 8 or below, do not fight when the enemies are over the counts, shoot from far away, or you are exposed at night. Instead: sprint away → enclose (the 4 sides around the feet and above the head) → eat → wait at fullness 18 or more (not inside a breath cloud: leave it first). Beds are for sleeping at night (a bed in the Nether or the End explodes: do not sleep there).',
  // 11/15c n: health 6.7 at fullness 17 with no food, the gate back 196 m off in recovery's food lead; she waited 1,600 s ("196 meters is too far"),
  // held by the far-travel rule above and by "wait to recover". Waiting brings nothing back below 18, so the far trip for food is the exception.
  '- Below fullness 18 (recovery appears) health does not come back and waiting brings nothing: eat before going down or fighting; with no food go now to recovery\'s food lead, far or through the gate back (allowed without food). '
    + 'Near an enemy eat 1 item first (1.6 s; a melee enemy hitting you within 4 m: attack first). Unrecovered, a fall or 2 to 3 arrows kill you.',
  '- A melee enemy (piglin, zombie, wither skeleton, drowned) within the self-defence counts is hit by the body: give it a sword or axe. When over the counts, not recovering, or at night: eat, or place 2 blocks between you. For a pillar use pillarUp 2, and for a wither skeleton 3 levels. Also check the headroom for a jump.',
].join('\n');

const PLAN = [
  '## Plan',
  '- The plan is yours (change the order, add, split, blocked and reason). Send plan_update only when something is done, stopped or changed. Keep the order (example: the iron sword is made before going to the Nether). '
    + 'When you skip or postpone a section, write the reason in reason.',
  '- When the body starts an item of another section, the current section may move to that section (to move it back: plan_update\'s current). It does not move while the current section is an unmet preparation section.',
  '- Fill a shortage before fights or moving deeper (completion conditions and how children close: the plan_update description). '
    + 'エンドの点検物の不足は、今の節が stronghold の間は奥への移動に数えない（道中で取れる分でよい）。',
  '- 今の節が要塞（stronghold）の間は、その手を先に出す。別の節の手は、同じ道の途中にある・危険や夜の囲い・今の節が止まっている、のどれかの時だけ（防具・食料・つるはしの欠けは、近くの材料で作れる分だけ発つ前に作ってよい）。どれかを why に書く'
    + '（理由: 別の節を先にした実走は、要塞へ 1m も近づかないまま時間が過ぎた）。',
].join('\n');

/** The text every decision reads (the knowledge part of the cached system text). */
export const V2_ALWAYS = [GOAL, PREP, DECIDE, URGENT, LIVE, MAP, FALLS, DANGER, PLAN].join('\n\n');

export type StageId = 'prep' | 'nether' | 'blaze' | 'pearl' | 'stronghold' | 'end';
export const STAGE_IDS: readonly StageId[] = ['prep', 'nether', 'blaze', 'pearl', 'stronghold', 'end'];
/** The knowledge of each stage, cut from the own prompt's 材料と手順 / ネザー・要塞・ブレイズ / パール・アイ・エンド. */
export const V2_STAGES: Readonly<Record<StageId, string>> = Object.freeze({
  prep: [
    '## 材料と手順',
    ...MATERIAL_ACQUISITION_LINES,
    LONG_WALK,
    '- ファントムは 3 夜寝ていないと夜に現れることがあり、空から急降下して襲う。',
    '- ベッドで寝ると、ファントムが現れるまでの不眠の数えが戻る。',
    `- 夜（オーバーワールド）は、sleep の手で寝て朝にする（体が持っているベッドを置き、朝に拾い直す。寝られずに離れると置いた分は持ち物から減ったままで、エンドの点検は 8 要るので、live の準備の不足行の「地図に出ているベッド」から拾い直す）（夜は敵が増え、ファントムも来る）。ネザー・エンドでは寝ない（爆発する）。${SLEEP_EXCEPT}。`,
    PREP_NIGHT_STOP,
    NO_BED_NIGHT,
    // run 5 (11/11) issue 3: a drop one block off a one-wide gap stopped the walk again and again. The body now digs 1-3 blocks of rock to it (only for a pickup that names the drop).
    '- pickup target=#id（か名前）は、落とし物の前の石・土・普通の鉱石 1〜3 マスを体が自分で掘って近づいて拾う（結果に「途中で…を掘った」）: dig→walk を前に並べない。止まりに「掘って近づこうとして止まった …」が付いたら、その理由（溶岩・水・頭上の砂利・敵・ツルハシ無し）を直す。target 無しの pickup は掘らない（mine は自分で岩を掘って取りに行く）。',
    '- バケツを作ったら最初の水源ですぐ汲む（run61 は空のまま地上を通り、地下で 6 分探した帰りに死んだ）。',
    '- 水の隣を掘る時、体は開けると体に流れてくる水だけ先に塞いでから掘る。waterOk は泳いで渡る許可で、水の隣を掘る許可ではない。',
    // 11/29: a long stretch of open water on a go's line is rowed across in a boat by the body (the server's boat MOD); short water and currents are sprint-swum.
    '- 海・大きな湖・川を渡る時も go（waterOk）でよい。行く先の線上に開けた水が 30m 以上続くと、体がボートを作って乗り、向こう岸で降りて残りを歩く（作るのに板 5 枚か原木 2 本、作業台を持っていなければ板 9 枚か原木 3 本。原木か板を少し持っておく。足りない時は泳ぐ）。短い水と流れる水は体がダッシュ泳ぎで抜ける。',
    // run62 (11/5): the pickup's walk went onto the magma floor of a ruined portal; two deaths and the diamond pickaxe were lost there.
    '- 壊れたポータルの周りはマグマの床が多い。拾いに歩く前に、足元とその先のマグマを丸石か土で覆う（途中の足場の安全は保証されない）。立っている段は掘らない。',
    '- 夜明けの森のスケルトンとゾンビは、木の下の日陰では燃え残る（朝でも森の中は安全ではない）。',
    '- 走査の「壊れたポータル」（荒廃したポータル）が近ければ序盤に寄る: 箱に金の防具・火打ち金・ファイヤーチャージ・黒曜石があることがある。'
      + '枠の黒曜石はダイヤのツルハシで掘れる（泣く黒曜石は枠にならない）。火打石は砂利を掘ると 1 個 10%（置いて掘り直せる）。火打ち金と矢の分がそろうまで砂利は捨てない。', END_BOW_KNOWLEDGE,
    '- waterOkは入水の許可で、呼吸できる道の保証ではない。地下水や天井下へ入る前に、column・地図で頭を空気へ出せる地点と戻る通路を確認し、移動・採掘・回収・戻りの時間を残りの息と比べる。'
      + '空気の地点や往復が不明なら入らず、乾いた通路の迂回か乾いた足場からの採掘を選ぶ。上が水や岩なら真上へのgoだけでは逃げられない。'
      + '水中で息が減ったら採掘や後続の手を止め、確認した空気へ戻る。浮上反射の開始は呼吸回復ではない。水中で地図の読取りや掘る探索を重ねる時間も息を使う。'
      + '退路をactの末尾に書いても、先の失敗・期限切れでは動かない。水中作業の失敗後は、待つ列を足さず単独の帰還へreplaceし、呼吸回復後に次を決める。',
    '- 掘る経路は地図・columnで通路と頭上の材質を調べ、今の道具で掘れる岩・鉱石・土砂を用途に合わせてcanDigに選ぶ。'
      + 'stoneの許可に鉱石は含まれない。cannot_digは具体的な材質と道具・重力・液体を確認して許可か経路を直し、短く進んで再観測する。秒数や向きだけ変えない。',
    '- 高所から下りる前は column で通過空間と着地の床・水を確かめる。つたの途中は着地ではない。階段・足場と実在する着地点へのgoを比べ、水に入るならwaterOk・許す落差maxDrop、葉等を通るならdigを指定。つたが切れた所から着地までの落差も数える。',
    FOOD_ACQUISITION_KNOWLEDGE,
    HUNT_FOOD_KNOWLEDGE,
    '- foodPreparation は加工の見込み。炉・作業台・燃料・設置場所と加工後の持ち物を観測で確かめる。',
    '- jobs は見込み。保留・再接続後は残り秒で待ち直さず furnace op=take で現物確認。焼き待ち・夜待ちの間は、焼き上がりに頼らない採取・作業台・食料と帰路を進める。jobs の各行は、かまどの場所・入れた物と出てくる物・あと何秒かで、待たずに別の act を足し、時間が来たら take の act を足す。',
    '- 作業台は置きっぱなしでよい。make は近くに作業台が無く持ってもいない時、板（原木があれば板にして）4 枚から作って置く（行に「作業台を置いた」と出る）。かまどは 10 m より遠くへ行く手の前に体が拾うことがある（行に「拾って持った」と出る。焼き途中・出来上がり待ちは残る）。',
    '- ベッドのある安全な囲いでは、射線・敵の到達・足場を確かめ、sleep 1 手（朝へ飛ぶ。wait で待たない）と調理・工作・近くの夜の狩り（食料源の選び方の条件）を比べる。ベッドが無い夜は朝待ちを選ばず、次の順番に従う。',
    // 1107c (11/7): with no bed the head waited 13 of its 19.6 minutes in a dirt pocket, 11 blocks above the iron shaft's depth. The owner: food first by day,
    // iron can be dug at night, and the bed matters most. 1107d (11/7): the line presupposed an enclosure; on a jungle top the dirt ring had no face
    // (nothing_to_set_against), the head waited 4 minutes in the open and a zombie killed it. One ordered rule now, the shelter first and anywhere.
    // (margin.descentKit / gated never reaches the head's input: read1107d3 found it in none of the 285 non-assistant entries, so it is not explained here.)
    '- ベッドが無い夜（暗くなる少し前から朝まで）の順番: '
      + '① 木・葉・柱の上なら、まず地面（土・石の上）へ下りる（葉や空気の隣には何も置けない）。'
      + '② その場で足元を 2 段掘って入り（vertical の shaft で toY を今の足の y−2）、頭の上に土か丸石を 1 個置いて塞ぐ。4 方に壁を建てるより速く、地面ならどこでも作れる囲い（③で地下へ掘り下る入口にするためで、石のツルハシが無い時や地下の作業が無い時は、ここで待たない）。'
      + '③ 石のツルハシがあれば、その底から facts の「鉄」の行の鉄鉱石へ vertical（stairs）で toY まで掘り下り、鉄・石炭を掘る（「鉄」の行が無ければ mc_probe kind=scan の鉄鉱石の行の座標へ）（地下の暗さは昼も夜も同じで、塞いだ縦穴なら夜でも危険は増えない。洞窟に抜けたら塞ぐ）。'
      + '満腹度 14・体力 16 以上なら食料 40 点の前でもよい。石のツルハシが無ければ、囲いの中で工作・調理をする。'
      + '④ 囲いの外で wait しない（外の待ちは敵に見つかる）。朝になったら地上へ戻り、食料とベッドの続きをする（ベッドが一番: 寝れば夜を飛ばせる）。',
    '- 死んだ後は最新の持ち物・着ている物・敵から計画を組み直す。危険な死亡地点へ裸で直行しない。まず安全な所で道具・食料・盾や防具を作り直す選択と回収を比べる。'
      + '済んだ道具取得の節は履歴であり、今使える道具ではない。回収するなら最新nearの対象と実際の高さ・道・敵を確かめ、現装備での回収と再調達を比べる。'
      + '移動が時間切れでも距離が縮まらない時、秒数を増す・goをwalkへ替えるだけでは道はできない。乾いた側から通路を整えるか、回収を打ち切り準備へ計画を組み直す。'
      + '対象が消えpickupでも見つからなければ、過去の個体を当てに再入水しない。最後に通過した地表は落とし物の位置とは限らない。落とし物の残り時間（最後の死の行）は、死んだ所の約 160m 以内にいる間だけ減り、離れている間は減らない。だから裸で急がず、装備を作り直してから戻れる。アイ・パール・ロッド・ダイヤのツルハシは作り直しに数十分かかる（ダイヤ探し・ネザー・エンダーマン狩りのやり直し）ので、残り時間があれば戻る値打ちが高い（死の行の「ほかN種」に隠れていることがある。死ぬ前の持ち物で判断する）。溶岩の中・虚空で死んだ時は物も燃える・消えるので当てにしない。',
    // Run 8 (11/13): skeletons shot from 4.4 to 13 m, out of the reflex's 4 m, for about 158 s; a run away kept her in their 15 m and out of
    // the fight's range (health 20 to 2.2 in one meeting). The skeletons' way is told with its reason; the other shooters keep their line.
    '- 骸骨（skeleton・stray・bogged）は 7.5〜15m の間を保って射つ: 13m より外では寄って来て、7.5m より内では下がる（下がる足は遅く、走れば追いつく）。'
      + '走って離れても 15m の中なら射たれ続け、4m の内へは自分から来ない（体の反射は 4m の内しか斬らない）。見えなくなると寄って来て、約 3 秒で狙いを忘れる。'
      + '剣と防具（鉄 3 部位か盾）・体力 10 以上で、撃ってくる骸骨が 1 体なら（urgent の行に「詰めて斬れる」と出る）、その場で fight target=#id range=16 seconds=15 で詰めて斬る（矢が来る時は体が盾を構える）。'
      + '2 体以上か、盾も防具も無い時は、ブロック 1 枚で射線を切って陰で待つ（寄って来れば 4m の内で体が斬る。来なければ狙いは外れた）。その後、近い方から fight。'
      + '走って離れるのは、体力 8 以下の時と骸骨が 3 体以上の時。倒したら元の作業へ戻る（次々来る夜の地上は、囲い・地下へ）。弓で撃ち返さない（矢はエンド用）。', ...NIGHT_FIGHT_LINES,
    '- ほかの射手（ブレイズ・ガスト・ピリジャーなど）に撃たれている間は、分かっている敵の向きと足場から射線を切る・離れる手を先に選ぶ。'
      + '同じsight・around・columnを何度も読む間も攻撃される。追加の読取りは逃げる手を決めるために必要な不明だけに絞り、工作・回収・食事は安全な位置で行う。'
      + 'ウィッチは例外: 薬（毒・負傷）は 10m 先まで投げ、走って離れる背中にも当たる（ある実走は 2.8m から逃げて 6 秒で体力 7→0）。'
      + '4m 内なら離れずに fight（target=#id・一番強い斧か剣）で打ち続ける（体力 26・石の斧で 3〜4 打ち）。体力が低くても近ければ打つ方が生き残る。10m より遠い時だけ、壁の陰へ入って見えなくする。',
    '- 食料が少ない時は、今見えている動物・作物・箱と、手持ちの調理見込みを先に使う。鶏しか見えなくても食料源であり、地下へ行けば補えるという根拠にはならない。'
      + '周りに無ければ食料探索の過去観測と比べ、地表の未探索方向を短い中継点で探す。到着後にscanかaroundで現在の個体を確かめてから狩る。'
      + '未確認のcow→pig→sheep等をfightに並べると、最初の対象なしで後ろも未実行になる。過去の個体は移動・消失していることがある。',
    '- 食料の所在と到達・加工を分ける。未知の場所の食料を当てに準備を省かない。省略を選ぶなら、今の携帯食料・防具・実在する補給先・戻り方を比べてprepの理由と計画に残す。'
      + '「探索に時間がかかった」「既に地下」「skippedを書いた」だけでは、食料や防具は補えない。箱は食料入りとは限らず、建物と周囲の敵を確かめる。射手のいる建物へ無防備で食料を取りに行かない。',
    '- 地下で食料を補えない時は、帰還の観測記録と以前の通過点から戻る道を比べ、pathやcolumnで短い区間ずつ確認する。'
      + '通過記録は逆向きの安全を保証しない。新しい穴を掘り続ける前に既存の階段・通路を調べる。水や鉱石の座標は地上の出口ではない。'
      + '魚は見えた個体と岸・水面の出入口を確かめて狙う。魚を探すためだけに地下から水の天井を開けない。',
    '- 地上へ上る時は、live の「下りた跡」を逆にたどる道と、新しく掘り上がる道を比べる（run61: 新しい水・岩の階段で 7 分かかり、上りの途中の洞窟 y44 で'
      + '日の出の約 3 分後にゾンビ 4 体に囲まれて死んだ）。上りで同じ所の止まりが 2 回続いたら、足の周りと頭の上を塞いでから道を組み直す。'
      + '地下・洞窟は朝でも暗く敵が湧く: 朝になったことを洞窟を通る理由にしない。',
    '- 補助の魚を取ると選んだ時だけ、岸から届くかsightで調べ、狙う個体を選んでfightへ追従と武器の持替えを任せる。attackを選ぶなら先に手の武器を確認する（食後は食べ物や空手のことがある）。動く魚の過去座標へgoしてから複数個体を攻撃する列にはしない。'
      + '潜るなら先に氷などの出入口を開け、水へ入れたことと戻る穴・息を確認する。goの水中の上下移動は、体の幅と高さが通る既知の静水の通路だけで、氷や壁を越えない。'
      + '1個体の結果後に持ち物と落ちた食料を確かめ、回収・加工・補給の成果で続行を決める。呼吸の反射後は水面への復帰を先にし、深い魚の追跡と届く別個体・地上の食料を比べる。',
    '- 準備の必須と目標は system の「準備の決まり」。ここは材料と手順の知識。食料の点（live の foodPoints.total。満腹 fullness とは別）は、ネザーの奥へ 100、エンドへ 330（焼き牛 16。最低 80）。ネザーの奥への 100 は最低で、'
      + 'ブレイズ戦はロッド 7 本で約 150 点食べる（湧き場は 60 点を切ると入れない。ネザーで足せるのは真紅の森のホグリンだけで、切れると要塞から取りに戻る）: ゲートの前に牛・豚・羊が数頭まとまって見えたら、その場で 200 点以上（焼き肉 10）まで狩って焼く。見えない時は、'
      + 'そのために探し回らず 100 で進む。かまどの燃料は石炭を先に取る（石炭 1 で 8 個。鉄 24 と肉なら石炭 4〜6）。原木・板は道具と作業台の分で燃やさない（run62: 燃やして、下で作業台が作れなかった）。鉄と一緒に肉も焼く。食べ物の当てが近ければ、取るのは数十秒〜2 分。',
    '- 石で鉄を掘る間は最初の延べ棒3個で鉄のツルハシを先に作る。棒・作業台を確認し、make の手持ち加工と不足一覧を使う。防具全量を待たない。',
    '- 以後は所持・作成済みを引いた残りをまとめて掘り焼く（鉄は総目安24〜36・石炭6）。生の鉄5以上は smelt furnaces=2〜3 に分け（1個10秒）、jobs の残秒で掘る・作る。',
    '- 木は、足の高さから幹に届く木か、走査の近い原木を選ぶ。崖の上・高い所の木へ土で登る手が 2 回止まったら、その木はやめて別の木へ。',
    '- 木が無い時: 地表の木（mc_probe kind=scan で原木の方角・mc_view mode=top で上から）→村の木の物（扉・柵・ベッド・作業台・板、takeOk）→難破船→廃坑（vertical の stairs で下りる）。',
    '- 村（landmarks の B 村・走査のベッド）は鉄より前に回る。1 周は約 2.5 分（以前の通し: ベッド 6＋パン 12 が 146 秒）。ベッド 1 個を羊で作ると 100 秒ほど、干し草 1 個＝パン 3。ベッド 8 個（竜戦の最低）に足りない間は回る。',
    '  取り方: 家の外 3〜4m に go X,Y,Z range=3 → dig ベッドの座標 takeOk（壁は体が壊す）→ pickup。箱は 3〜4m まで go してから chest X,Y,Z takeAll（chest は歩かない）。go の行き先を家の中のマスにしない・go に takeOk は付けない。鉄ゴーレムと村人は打たない。',
    PREP_RULES_WORDS,
    '- 鉄は facts の「鉄」の行・走査の鉄鉱石の行・地図の i の座標へ掘りに行く（全体では y=16 前後に多いが、座標の分かる鉄があれば y=16 まで下りなくてよい。埋まった近い鉄は遠くの空気に面した鉄より早い。鉄は地表〜y=70 の岩・谷・洞窟の壁にも出る。理由: 階段で 40 マス下りると約 8 分で 2 個、近い埋まった鉄へ go で掘り進むと約 13 秒で 3 個だった）。ダイヤは y=-58 前後（d、鉄のツルハシ）。水バケツは水源（w）に use bucket（流れ - からは汲めない）。体が乾いた床の立ち位置を探し、間に石が 1 枚なら開けて汲んで塞ぐ（塞ぐ dirt か cobblestone を 1 個持っておく）ので、石を自分で dig しない（水の壁を dig すると坑道が水没して出られなくなる）。',
    '- 調べた結果（mc_probe・mc_view・column）が、live の行・走査の行・計画の where・記憶と食い違ったら、結果を信じる。その判断のうちに plan_update で where か note を直し（場所が無いなら set で where を "" にして note に「ここには無かった」）、同じ場所を 2 回確かめない。'
    + '理由: 走査の行は spawn の時に 1 回読んだだけの物で、毎判断出続けるため、直さないと次の判断でまた古い行を信じて同じ場所へ戻る。「空気」「丸石」「該当 0」と出た場所には、その物は今無い。',
    '- 鉱石（鉄・石炭・ダイヤ・銅）は mine ブロック名 X,Y,Z の 1 マスだけ書く。つながった鉱脈は体が全部たどって拾う（count は要る個数。dig の並べ書きは遅く落とし物も落とす）。dig は岩・土・木だけ。',
    // Fix 11/13 (G4, M7, M2, P11): the stairs down to the ore, the diagonal, and the drop that lies in rock.
    '- 鉄・ダイヤへ stairs で下りる: 荷に丸石があるのが普通なので liquid=seal place=cobblestone で書く（stop は止まって判断し直す 1 回が、塞ぐ数秒より高い）。丸石が 20 個未満の時だけ liquid=stop。'
      + 'dig には gravel も入れる（火打石の元で、vertical は落ちた分を待って掘り直す）。cannot_dig で止まったら、同じ場所から canDig を足して続ける（別の場所へ go すると、そこまでの掘りが無駄になり、横の同じ岩にまた当たる）。',
    '- stairs は 1 段で向きへ 1 マス進む。目標へ下りるなら、目標から向きの反対へ（今の y−toY）マス離れた所まで go してから下りる（下り切った所が目標の真横になり、横へ掘り直さない）。真下は shaft。',
    '- mine の結果に「落ちた先 (x,y,z)・立てる所 (x,y,z)」が出たら、その立てる所へ go してから pickup（落とし物は岩の中へ落ちることがあり、立てる所から拾う方が、別の所から掘って寄るより早い）。'
      + '2 回拾えなければ、近くの別の鉱石の群れ（隣り合う数が多い方）を先に掘る。',
    '- 資源のマスと作業の立ち位置は別。距離や数より、通れる道・高低差・掘る/置く許可・視線と足場を比べる。'
      + '今届く操作に移動は不要。不明な経路は path、操作の届き方は sight、上下は column で確かめる。'
      + 'search_timeout 後は、観測した10m以内の立てる中継点か短い階段へ区切る（ただし「go の止まり」に「この go で N m 近づいた」と出ていれば道は有るので、区切らず同じ行き先を続ける）。遠い資源の高さだけ変えて繰り返さない。',
    '- 頭上の砂・砂利で止まったら、落下する列の外に床と頭の空間がある作業位置を取る。水の隣・流れる先・退路も先に確認する。'
      + 'そこから届く支えは横から dig し、不要な pillarUp を先に挟まない。届かない時だけ sight・column で作業高さを決める。'
      + '掘った後は落下と水流が落ち着くのを待ち、地形を読み直してから進む。支えを掘れたことと、通路ができたことは別。waterOk だけで水中を真上に登れるとは限らない。',
    '- 黒曜石は現在数と不足分を数え、到達できる溶岩源 L と既存の O を組み合わせて集める。同じ作業位置から続けて取れる源も比べる。多い溜まりでも道が未確認なら早いとは限らない。'
      + '注水して作るには水入りバケツ、掘るにはダイヤpick と作業位置が要る。見えている黒曜石（live の obsidian・liquid の行）を掘るだけなら水は要らない。横・上の溶岩と落ちる先の空気は体が石で埋めてから掘る（dig は持っている安い石で、obsidian の手は canPlace の石で。溶岩に接する O を at に挙げる時は canPlace に dirt・cobblestone を渡す。渡さないと obsidian の手は上に水をかけて掘り、水入りバケツも無いと lava_danger）。真下が溶岩の O は上に水をかけてから掘るので水入りバケツが要り、無ければ掘らない（liquid の行の「真下が溶岩」。dig はそのマスを飛ばし、全部なら drop_would_burn、obsidian の手は lava_danger）。水をかけるのは足が O より 1 段上（トンネルなど囲まれた所は 2 段上）に立てる時だけ。ネザーでは水が蒸発して使えず、真下が溶岩の O は掘らない。obsidian に対象・足場に使う物・採掘の上限を渡す。注水・待機・採掘・回収・水の汲み戻しはこの手が行う。'
      + '同じ高さでつながった源は 1 回の注水で面を固め、続けて掘る。'
      + '22 個なら源 22 マスを at に挙げ、count=22・seconds=300 で 1 手にできる（count 省略時は at の数、seconds は 5〜300・既定 90）。'
      + '手動で水を置くなら、先に乾いた作業位置・流れる先・源を回収できる視線を確かめる。水を置いてから流れに逆らう移動を前提にしない。'
      + '手で掘る時は足元・立っているマスからは離れたマスを開ける。'
      + '失敗後は実在庫と世界を読む。置いた水は持ち物の water_bucket ではない。源を汲み戻してから水バケツが必要な手を再開する。',
    '- obsidian の手は短い形で書ける（json で書き損ねる手がある）: obsidian X,Y,Z count=N maxDig=N（例: obsidian 12,31,-40 count=10 maxDig=30）。'
      + '体の行に「黒曜石 n 個が (x,y,z) に未回収」と出たら、次の手は pickup target を先にする（残したまま別の手へ進むと、拾う所へ戻る道が長くなる）。',
    '- ゲートは portal の手（枠の内側の左下と向き。黒曜石10・火打ち金（鉄1・火打石1）かファイヤーチャージ（荒廃したポータルの箱））が組んで点けて入る。',
    '- portal の at の 1 段下が枠の下の段。'
      + 'そこや内側が土・草・石の類・砂利・ネザーラック・玄武岩・魂の砂なら体が掘ってから置く。'
      + '泣く黒曜石もダイヤのツルハシがあれば掘る。村や人の物・液体では止まる。',
    '- 点火は火打ち金を先に使い、無ければファイヤーチャージ。'
      + '火打石を待つ間に enter:false で枠だけ先に組める（点ける物が無くても ok、行に「点火は未」）。',
    '- すでに点いたポータル（p ネザー・e エンド）の入り方: そのマスの中へ walk（range=0。足と頭がポータルのマスで、下は枠の黒曜石）して、約 4 秒立って待つ。着いた先が次元の変化。'
      + 'ポータルのマスには place できず、その上面は床ではない。',
    '- ネザーで作り直す: 真紅・歪んだ幹（素手で可）→板（1 で 4）→作業台（make が板から作って置く）・棒。丸石 3→ハーフブロック 6。盾は板 6・鉄 1 で offhand に equip。'
      + '金の防具は延べ棒 4（靴）〜5（兜）。',
  ].join('\n'),
  nether: [
    '## ネザーと要塞',
    '- ネザーの x・z はオーバーワールドの 1/8（ネザーの座標をオーバーワールドの go に使わない。オーバーワールドでは 8 倍）。帰りのゲートの座標を where に書く（帰りも p のマスの中へ walk して約 4 秒待つ）。y=31 より下は溶岩の海、マグマ（M）は燃える。',
    '- ピグリンは金の防具を 1 つ着るまで襲う（着るまでピグリンの群れ・砦の遺跡の 8m 内に長居しない）。金を掘る・箱を開けると怒る。',
    // Rig end1109f01 (c1): an unprovoked zombified piglin came 5 m near, the decision struck it, its group answered and she died without a hand.
    '- ゾンビピグリン（zombified_piglin）は中立: こちらが殴るまで襲わない。1 体を殴ると、近くのゾンビピグリン全部が怒って一斉に来る（1 体 20 の体力・金の剣で、数体に囲まれると鉄の防具でも数秒で死ぬ）。'
      + '中立（殴らなければ来ない）・地図の & は attack・accept しない（道の上なら回るか待つ）。体が怒りを知るのは最初に殴られた後なので、1 体でも殴った後・2 体以上がまっすぐ寄って来る時は threats に出る前でも怒っているとみる: 開けた所で戦わず 1 幅の通路か 2 段の柱へ退いて 1 体ずつ斬る。',
    '- 要塞（N）: 着いたら world.scan の「ネザーの区画」を見る。'
      + '432m 四方に要塞か砦のどちらか 1 つがあり、今の区画の x・z の範囲と、見えた他の区画が出る。',
    '- 区画が「要塞」ならその方へ進める。'
      + '「砦（この区画に要塞は無い）」なら隣の区画が候補で、境から 50m 以上入って mc_probe kind=scan radius=16 で読み直す（高い所から mc_view mode=top でも見る）。',
    '- 区画が「未確認」で読み込みが 9 割未満なら、待つか読めていない側へ 150m 進んで読み直せる（go は 1 手 90m 以内）。'
      + '向きに手がかりが無い時は、要塞の置き場に決まった向きは無いので、見通しが良く溶岩の湖や崖の少ない向きを 1 つ選ぶ。',
    // Rig end1109f10 (random world, the spawner some 830 m off; the old "10 m relay" line further down taught the hand-dig): west 90 m, then south, then west again, then south (33 min, no fortress); after a search_timeout
    // she dug by hand 1 cell a decision (about 10 m in 3 min); a group of plain skeletons (a soul sand valley) was read as the fortress's sign.
    '- 200m 内に要塞が無い時: 1 つの方角を決め、新しい区画の答え（要塞・砦）が scan に出るまでその方角を変えない（行き来すると同じ所を 2 度通る）。'
      + 'go は 1 手 60〜90m で出し続け、道探しが時間切れでも同じ方角の 20〜40m 先へ出し直す（1 マスずつ手で掘る判断を重ねると 3 分で 10m しか進まない）。'
      + 'ふつうの skeleton の群れはソウルサンドの谷のしるしで、要塞のしるしではない（要塞のしるしは nether_bricks・wither_skeleton・blaze）。',
    '- world.scan は描画の距離の 9 割まで最大 30 秒待つ。'
      + '足りなければ、着いてから 120 秒まで、読み込みが 20% 増えるごとに読み直す。',
    '- scan の「描画の距離の 39%」はまだ 9 割未満。'
      + '「読み込めた約 121m までに無い（この先はまだ読めていない）」は、その先の不在を言わない。'
      + '「この範囲に無い」は 9 割以上読めた時だけの表現。',
    '- 要塞やスポナー（S）の近くでは通路を歩かず、床より 1 段下の岩に 1 幅 2 高のトンネルを掘って進む（足と頭を dig→1 歩）。射線の中で立ち止まらない'
      + '（wait・食べる・作るは見えない所で）。',
    '- ガストの火の玉は体が打ち返す。溶岩の縁・橋の上で撃たれたら岩の側へ寄って受ける（押されて落ちるのが多い死に方）。ウィザースケルトンは近づかれる前に離れる。',
    '- ポータルの対は live の「控え」の行（ネザー側の座標 ↔ 向こう側の座標）。ネザーで死ぬと持ち物はそこに約 5 分残る（近くにいる間だけ減る）。'
      + 'リスポーンはベッドか最初の場所（オーバーワールド）。ゲートの前に use したベッドならそこで復活し、ゲートから 4 秒でネザーに戻れる。取りに戻るか装備を作り直すかは、最後の死の行の残り時間と比べて決める。死んだ所が溶岩・落下なら回収せず、作り直しと比べる（溶岩・落下の所へ裸で戻ると、荷を拾う前にまた死ぬ）。',
    // Fix 11/13 (N1, N6): the way back is the way come.
    // 1115b c1: a body that began in the Nether read the way back's first stop as a gate (d0375, d0472, d0498); the body says 「（ゲートから）」 only for a noted gate.
    '- ネザーから戻る時: 来た道の最初の点がゲートなのは「来た道（ゲートから）」と書いてある時だけ。「来た道」だけなら最初の点は始まった所で、ゲートではない（ゲートの座標は「控え」の行だけを信じる）。'
      + '「来た道（ゲートから）」は go の着地点を時刻順に並べた列で、戻りの go の着地点も入っている（往きの道だけではない）。使うのは、ゲートまでの距離が縮む向きの点だけ'
      + '（各点に「ゲートまで N m」が付いていれば、今のゲートまでの距離より N が小さい点。付いていなければ、「控え」の行のゲートの座標との距離を自分で比べる）。'
      + 'ゲートへの直の go も通れた実績がある（169m・116m を 1 手で進んだ）ので、直の go でも、止まった所から縮む向きの点へ重ねる go でもよい（どちらも canDig だけ、canPlace は付けない）。'
      + '往きは掘 0 で 3 m/s で通れた道で、足場が分かっている。go が no_floor で止まり、結果に「立てる最寄り (x,y,z)」が付いたら、行き先をその座標に寄せて出し直す。',
    '- sprint は書かない時、体が安全な所だけ走る（溶岩・火・マグマが 2 マス内に無く、隣に maxDrop を超える崖が無い所）。'
      + '走らせたくない時だけ sprint:false。sprint:true は常に走る指定で、3 マスの溝の走り跳びには sprint:true を書く。',
    '- ソウルサンドの上は歩幅が 4 割（時間 2.5 倍）。go の経路探索は、回り道が少し長いだけなら避けて回り、他に道が無ければ渡る。',
    '- 遠い go（要塞が見えるまでの道）は最初から canDig=[netherrack,basalt,blackstone]（要塞の床・壁へ入るなら nether_bricks も）・canPlace=[cobblestone,netherrack]'
      + '・seconds 100〜120 が目安。maxDig・maxPlace は省けば体が決める。'
      + 'maxPlace は置く数の上限で、実際に置く数は道が決める。上限が道の要る数より小さいと、道が残りを超えた所で体が limit_place で止まり、同じ所から出し直しになる'
      + '（足場が少ない所で limit_place・dead_end が続いた実走がある）。だから持ち数の合計（live の「置ける足場」の行）まで上げてよい。'
      + 'ただし空所・溶岩の上を渡る go は「持っている置ける物の数 − 32」まで（1 回の go で使い切ると、橋の途中で置く物 0 になって進めも戻れもしない）。'
      + '出る前に丸石か netherrack を 64 個以上持つと橋の材料になる。'
      + 'ネザーでは掘る経路の費用が 2.5 倍で、体は開けた所や丘の上を選びやすく、掘った netherrack の補充は当てにしにくい。',
    // Rig end1109f11 (random world): two far gos with maxPlace 60 and 80 laid all 128 cobblestone over a void, leaving her on a plank bridge with nothing to place.
    // Rig end1109f01 (c1): a go from 25 m short of the fortress to the spawner with canPlace laid 32 cobblestone as a bridge over a 17-deep gap
    // and she fell to health 10; the gap she fell into is where the zombified piglins were.
    '- go の canPlace は、空所（落差のある所）の上では壁の無い幅 1 の橋と柱を置いて渡る（壁を置くのは溶岩の上だけ）。'
      + 'だから要塞・スポナーの近く（要塞が見えてから、スポナーの足場まで）の go は canPlace を付けず、canDig だけで岩の中を通す。'
      + '岩の中に道が無い（no_path・search_timeout）なら、空所を渡らず、岩のある側へ回る中継点・トンネル（上の 1 段下の岩）・vertical up stairs で高さを合わせる。'
      + 'go の道に「幅 1 の橋」「敵に押されると落ちる」が出たら、その go は止めて岩の側へ戻る。',
    '- 中継点を重ねて進む道で、live の「この段の go」の行が「同じ中継点へ N 回戻った」と言う時は、戻りも同じ所での停止も行き先に近づいていない。行き先までの距離が縮んでいるなら続け、縮まないなら、同じ中継点へ go を出し直さず、別の向きの道（迂回・橋・掘り抜き）に変える。敵を斬って進む手は、倒せば道が開く時に選ぶ。',
    // end1109f13 (random world): a go with canPlace from the rim of a lava lake (the lava 4 below) stepped off while laying the first floor; she could not climb
    // the 4-high wall out of the lava and died in 5 s (the lava-escape reflex jumped in place).
    '- 溶岩の湖（縁の下に溶岩が見える空所）は渡らず回る: go に canPlace を付けず canDig だけで岸の岩の中を通すか、湖の無い方角を選ぶ'
      + '（縁で最初の床を置く間に溶岩へ落ちると、3 段以上の岸は登れず数秒で死ぬ）。',
    '- 溶岩を渡る go は先に回り道を探す。'
      + 'それでも溶岩の上に床を置く時は、体が両脇の床と足の高さの壁も置くので、place を 1 マスずつ出す必要は無い。'
      + '溶岩 1m につき最大 5 個使うため、maxPlace 40〜100 と材料に余裕が要る。',
    // end1108b S8b (Haiku): 40 cobblestone went into a bridge over the lava sea, she then dug the bridge's own blocks for more, they fell into
    // the lava, and she was left on a column one block wide until the request failed.
    '- 溶岩や空所の上の橋・柱にいる間は、自分が置いた床と両脇を掘らない（掘った物は下の溶岩へ落ちて拾えず、立つ所が減る）。'
      + '橋・登りの go を出す前に、live の「置ける足場」の行の合計を見て maxPlace と canPlace を決める（合計が maxPlace に足りないと、宙で止まる）。合計が 16 個を切ったら、橋の先へ進まず、来た道を陸（ネザーラックの地面）まで戻り、足場ではない壁や丘のネザーラックを掘って 64 個以上にしてから進み直す。'
      + '要塞が溶岩の海の向こうの高い所にある時は、海の上の長い橋より、陸の岩の中を要塞の高さへ上る階段（vertical up stairs）と岩の中のトンネルを先に比べる。',
    '- ポータルの手（enter）で入ると、その act は「次元が変わった…（手の途中）」と止まって返る（入れた印で、失敗ではない）。入った直後の 60 秒は、scan と landmarks で足元と溶岩を確かめてから動く。ゲートの中に立ち続けても移らない時は、着いた直後の冷却のことがある: wait や同じ walk を繰り返さず、体の結果文（「ポータルの外から入り直して…」）の通りに一度外へ出てから入り直す。'
      + 'ゲートの出口の高さは、地上の枠の高さとは限らない（出口が溶岩の岸のことがある）。着いたら、足元と溶岩を確かめる。',
    '- go は 1 手 90m 以内に分ける。limit_time は、同じ行き先をそのまま出し直せば着く。'
      + 'ただし search_timeout（道探しが終わらない）が続く所は、出し直しても同じ所で止まる: 同じ go を繰り返さず、同じ方角の 20〜40m 先の立てる所を行き先にして区切る（10m 未満に刻む・1 マスずつ手で掘ると、判断の回数ばかり増えて 1 分に数 m しか進まない）。'
      + 'ただし「go の止まり」に「この go で N m 近づいた（道が無いのではない）」と出た時は、上の区切りをせず同じ行き先のまま go を続ける（探しは止まった位置からやり直され、進める）。' + 
      '同じ所から同じ探しが 2 回時間切れになると、体も直線上 24m、次に 12m の中継点で区切る（1 回の go で 6 回まで）。'
      + '体の行に「体が中継点（n 回）でも進めなかった」と出たら、行き先を変える合図になる。'
      + 'limit_place は置く物の上限（置く所が maxPlace の残りを超える）なので、1 手を短くするか maxPlace を上げる。',
    // run62 (11/5): five deaths to wither skeletons, the body met three at once in the open.
    '- ウィザースケルトン（背が 2.4 マス。1 打ち 4〜8 と毒で、12 からは 2 打ちで死ぬ。体力 14 以上なら自分から斬り合う）は 2 マスの穴に入れず、柱は 3 段で届かない（2 段では届く）。2 体以上なら開けた通路で戦わず、2 段で塞ぐか 1×2 のトンネルへ下がる。'
      + '床1段下の1×2退避路も、入口・開口の射線、近敵の間合いと逃げ道は別に確認する。',
    '- ブレイズの湧き場（要塞）から出る前に体力を戻す（要塞の生き物を残して出ると、ウィザースケルトンとブレイズに囲まれて体力が短い間に尽きかねない）。足場の外へ出てからは、出口側へ短い go を重ねる。',
    '- 道のバイオームで危険が変わる: 玄武岩の三角州・荒地は静かで、真紅の森（crimson_forest）にはピグリンとホグリンが湧く。'
      + '金の防具を 1 つ着ていないとピグリンは敵になるので、真紅の森を避ける道を選ぶか、金のブーツを先に作る（金 4 がそろう時）。',
    // S8's lab of 11/5 (go 204f7aa): 144 m at 1.02 m/s, 249 m at 1.49 m/s; a hoglin took her from 20 to 7 near the warped forest.
    '- 速さの目安は 1 ブロック 0.7〜1.0 秒（岩をくぐる所は 1 秒前後。溶岩の岸では溶岩よけの反射が go を止めることがある）。溶岩上の壁付きの橋は、床だけの橋より材料を多く使う。',
    // Rig end1109f15: three hoglins in a crimson forest at the start; she fought one by this line's "先に倒す" and four hits took her from 20 to 0 in 70 s.
    // Run of 11/26 (4th): three or four hoglins killed her from 20 in about 13 s; the head's own urgent thought said 「南はホグリンに近い。西へ」 but the reflex held the body. A wooden sword measured 3.4 a hit (5 hits: 40→22.8).
    '- 開けた所を走るので、ホグリン（体力 40・近接が強い。1 撃 3.5〜5 前後）に寄られやすい。木の剣は 1 打撃 3.4（実測）なので 1 頭に約 12 打撃（約 7 秒）、石の剣でも約 8 打撃かかり、その間に何度も殴られる。'
      + '木か石の剣では何頭も相手にできない（ある実走: 4 撃で体力 20→0。3〜4 頭に囲まれて 20→0 の実走もある）。斬り合わない。見えたら止まって、ホグリンから離れる向きへ go の行き先を替える（行き先も中継点も、ホグリンのいる側に置かない）。寄られたら 2 段積んで上に立つ（届かない）。',
    '- go が止まったら、体の行の言う通りに直して同じ先へもう一度 go する: limit_dig・limit_place は上限を増やす（「maxDig を増やす」）、dead_end の「が nether_bricks で登れない」は'
      + '「canDig に足す」、no_blocks は行が名指しする物（「荷の netherrack×99 を canPlace に足す」）を足す、「置く物 cobblestone を N 個置いて使い切った」は置く物を足すか補う。'
      + 'low_floor と「置いたブロックが世界に現れない」の時は、同じ go をもう一度で進んだ。マグマの上で反射が体を握っている間（urgent の「反射の最中」）は、送った手は動かない'
      + '（run62: 送り直し続けて 2 分半焼かれた）: 反射が放すのを待ち、放したら足元を丸石か土で覆うか、マグマの無いマスへ 1 手で出る。火のマスは dig で消せる（unsafe の行が「火 (x,y,z) は dig で消せる」と言う）。',
    '- 要塞を探す: mc_probe kind=scan が「ネザー要塞」の向きを言う。近づいたら mc_probe kind=camp が湧き場と足場を言う。'
      // Rig end1109f06 (c6): she circled the fortress's near end for minutes and read it as the spawner; the spawner was 195 m on, past the loaded 128 m.
      + 'camp が読むのは読み込み済みの約 128m まで: 要塞に着いても「湧き場はありません」なら、そこは湧き場ではない。ネザーレンガの橋・壁が続く向きへ 100m 進んで camp を読み直す（要塞の端を湧き場と思ってうろついても湧かない）。',
    // Review of the run-8 fixes (11/13): this stage's words are read at the gate too; the spare stone pickaxes are an aim there, not a want.
    '- ツルハシ: 石のツルハシの予備はあれば持って入る（目標。無くても入る。ネザーでは黒石か丸石と棒で作れる。丸石 3・棒 2 で 1 本）。体は安い道具から使うので、石とネザーラックは石のツルハシで掘る。'
      + 'ダイヤのツルハシの耐久（持ち物の行）が 300 を切ったら、黒石か丸石と棒で石のツルハシを作って使う。',
    '- 道具が壊れて止まった時（行が「同じ種類以上の予備が荷に無い」と言う）は、作るか拾って持ってから同じ手をもう一度。鉄はネザーに無い。鉄のツルハシは 1 本が耐久 250 で、'
      + 'ネザーの岩を掘り続けると壊れる。予備が荷にあれば go は持ち替えて続ける作りだが、実機では未確認。',
    // end1109f19: go with accept [magma_cube] walked past one on a ledge; two hits (20→15.8) knocked her off the 6-drop edge, fell 25 and died at 40 s.
    '- マグマキューブ（ネザーの跳ねる立方体）も近接敵: 跳びついて 1 打ち 3〜6 と強いノックバック。体力が多くても、崖・橋・縁の近くで殴られると押されて落ちる（落下で死ぬ）。'
      + 'accept に入れて横を通らない。8m 内に来たら、足場に「敵に押されると落ちる」が無い開けた所（または壁を背にして）で attack target=#id untilDead（大は割れて小が出る: 小も斬り切る）、'
      + 'footing に「敵に押されると落ちる」がある間は、先に空所から 3 マス以上離れてから斬る。遠い（8m より先）なら hostileWithin 8 を付けて別の道。',
  ].join('\n'),
  blaze: [
    '## ブレイズ',
    '- ブレイズは shortage が空の後（前は戦わず射線の外へ離れ塞ぐ。ロッド 1 本以上で、残りが作れない盾だけの時は次の項の通り盾なしで続ける）。空で体力 14 以上、8m 内に 1 体だけ見えたら待たず attack target=#id（下の剣の項）',
    '- 湧き場へ入る手（足場へ着く go と最初の fight）は、体力 20・満腹度 18・持ち物の食料 60 点（焼き肉 3。退いて立て直す分）・盾 1 枚がそろうまで送られない（足りない物は返す行が言う）。食べて回復を待つ・盾を作る・食料を取るは自分で決める。戦いはロッド 1 本で約 21 点食べる。'
      + '60 点を切りそうで取りに出る時は、残りの本数の分を一度で持ち帰る。ロッドが 1 本入った後に盾が尽き、材料（板 6＋鉄 1）も持っていない時は、盾なしでも送られる（鉄はネザーでほぼ採れない。取りに戻るより遮蔽から 1 体ずつ斬る方が速い。この時は shortage の「盾」を待たない）。',
    '- 戦い方: mc_probe kind=camp は湧き場・足場と hideouts（遮蔽候補）を返す場合がある。hideouts は cells[0] 基準（なければ現足）で、今の足からの安全到達を保証しない。必要なら path で道と到着点を読み、go 後の実到着を確認する。'
      + '着いたら先に遮蔽へ go で入る。倒すのは剣で: 見えている 8m 内の 1 体へ attack target=#id（下の剣の項）を短い act で出し、終わったら遮蔽へ戻る。遮蔽が見つからない時だけ、camp の足場から出る。'
      + 'ブレイズに矢は使わない（矢は竜との戦いまで撃たない: エンドのクリスタルとドラゴン用に 12 本残す。下の弓の項）。高すぎる相手は降りるまで待ち、届く相手を斬る。'
      + '手に剣を持つ（attack が自分で持ち替える）。必ず stopIf hpBelow 16 を付け、1 回の act は短く（seconds 15 まで）。スポナーは壊さない。'
      + '体力の線を 16 にするのは、あなたの返事が 4〜20 秒かかり、その間に火の玉を数発受けるから（12 だと次の手が出る前に尽きる）。',
    '- 湧き場の足場にいる間は、全部の act に accept: ["blaze"] を付ける（dig で火を消す・go・eat・pickup・place だけの act にも）。fight・attack の手の間は体が自動で同じ扱いにするが、'
      + '戦いの手が無い act には accept が無く、燃えていて blaze に見られているだけで床の反射が体を取り、足元を掘って下がる（火を消す dig だけの act の間に足場の床を掘り、'
      + '足場が無くなって落ち、camp を見失うことがある）。1 段の穴は上に浮く blaze から隠れない。accept があれば、反射が体を取るのは体力が低くなった時だけ。'
      + '足場を失ったら、荷の丸石で go（canPlace=[cobblestone]）か place で床を戻す（go の no_blocks の行が荷の丸石を名指しする）。',
    '- 待つだけの手は倒せない: attack hold=true（動かず盾で待つ）は ある実走で 10〜20 秒を約 25 回出して 1 体。ブレイズは 2m 内まで来ないと寄らず、離れて火の玉を撃ち続ける（盾が削れるだけ）。'
      + 'fight は 1 回の act で体力が大きく減ることがある。体力が 12 を割ったら岩の陰で回復し、12 を割る前に退く。',
    '- 倒すと「落とし物 blaze_rod×1」が行の先頭に出る。拾うのは次の手（pickup、敵がいない時）。行に「湧き場 (x,y,z) まで Nm」「盾 −N（残り M）」「見送り N」が出る。'
      + '行に「落とし物は見えない」と出たら棒は出なかった。',
    // end1108h7b S7 (11/8): a rod 10 m off was asked for by radius, the nearest brick was taken instead, and four hands asked for arrows that were never drops.
    '- ロッドは pickup target=#N（行の id）で拾う: 体がその物まで歩いて拾う。id が分からない時は pickup target=blaze_rod（24m 内のロッドだけ）。target 無しの pickup は 6m 内の一番近い物（煉瓦など）を拾うだけ。'
      + '射った矢は拾えない（当たった矢は消え、外れて刺さった矢は落とし物ではない）。矢を拾う手は出さない。',
    // end1108h25-27 S7 (11/8): a rod fell behind the room's bricks 3 m up; pickup came back 「掘らない道が無い」 three times over 3 minutes, the go that
    // dug 3 bricks got there after the rod was gone. Across the four camps that made rods 20 of 52 kills dropped one, so each lost rod is about 2 more kills.
    '- pickup が「掘らない道が無い」「そこまで着けない」と返した棒へ、同じ pickup を出し直さない（何度出しても同じ答え: ある実走で 3 回・3 分、その間に棒は消えた）。'
      + '次の 1 手で、pickup target=blaze_rod に canDig=[nether_bricks,netherrack] maxDig 6 を付ける（煉瓦・ネザーラックは既定では掘らない。石・土は付けなくても体が掘る。accept ["blaze"]）。'
      + '棒が溶岩の上・足場の外の空所なら諦めて次の 1 体へ（棒 1 本は平均 2 体分）。',
    // end1108h27 S7 (11/8): attacks on blazes behind the room's bricks came back 届かない 7 times (5 s each and a decision between), twice on the same id.
    '- attack が「届かない: … 5秒近づけない」と返した相手へ、同じ id の attack を出し直さない（ブレイズは動くので、間の煉瓦を掘っても追いつけない。'
      + '体の行の「同じ所・同じ理由で2回目」は 3 回目も同じになる合図）。次は、live の行で見えていて 8m 内・足から 3m より上でない別の 1 体を斬るか、'
      + '見える 1 体がいなければ湧き場から 3m 以内の、壁があり上が覆われた野営マスへ go で入る。'
      + '壁越しで「対象に届かない」が 2 回続いた時は、同じ act の中に壁の 1 マスを開ける dig（at=[壁のマス] exposeOk=true・collect=false・accept ["blaze"]。exposeOk が無いと体は threat_exposed で掘らない）を先に入れ、続けて見えた 1 体への attack を出す（別の act に分けると、掘った間に相手が動く）。',
    // end1108g7 S7 (11/8): she waited 18 m off the spawner, where none came, and one blaze shot dead dropped its rod 18 m off, never picked.
    '- 湧くのはあなたが湧き場から 16m 内にいる間だけ（湧き場の 4 マス内に出る）。退く合図が無い間は湧き場から 16m 内にいる。8m 内に見えている 1 体は待たずにすぐ attack（体が追って斬る。待っても 3m までは来ない）。'
      + '見えている 1 体がいない時・8m より外の時は、湧き場から 3m 以内の壁があり上が覆われた野営マス（mc_probe kind=camp。camp の行に上の覆いが出ていればそのマスを選び、無ければ先に頭上へ place 1 手で屋根を作り、窓は湧き場側の壁に 1 マスだけ開ける）に入る: 新しいのはそのすぐ横に湧くので、見えたらすぐ斬る（S7 を通った回は湧き場から 1〜3m で 11〜17 体。5〜7m の床の縁は数体から撃たれる）。16m より遠くで待つと 1 体も来ない（attack・fight の行の「湧き場まで Nm」で確かめる）。',
    '- 棒は倒した場所に落ちる: 湧き場のそばで倒せば拾いやすく、溶岩の上や遠くで倒すと拾えない。斬るのは湧き場の近くを飛ぶ個体を先に。'
      + '倒した後、見えているブレイズが 1 体以下になってから pickup で拾う（拾わないと 7 本は数えられない）。',
    // The 11/29 morning run: two blazes down, she walked in behind the spawner for the rods, took 4 hits in one tick with 4 to 6 blazes and 2 to 4 zombified piglins around, then 20 s without a hand.
    '- スポナーの部屋の中へは入らない（屋根と窓のある野営マスは別。屋根の無い床・スポナーの奥側・すぐ横が「部屋の中」）。ここは湧く場所で、入ると 4〜6 体に一度に見られ、1 回の判断の間（4〜20 秒）に体力が尽きる（ある実走: 棒を拾いに奥へ入り、入ってすぐ 4 回当たって、その後 20 秒手が出ずに死んだ）。'
      + '斬るのは部屋の外の通路の角など、ブレイズが 1〜2 体ずつしか見えない所から。落ちた棒が部屋の奥なら、見えるブレイズが 1 体以下になるまで待ち、拾いに入る時もスポナーのすぐ横までは行かない。拾えない棒は諦めて次の 1 体へ。',
    '- 被弾が続いたら（1 回の判断の間に 2 回以上当たった・体力が 2 減った）、続けず先に部屋から離れる: 遮蔽の岩の角まで go で戻る。体の反射も、スポナーの近くで体力 14 を切ると自動で退く。'
      + 'その反射を邪魔しないよう、14 を切りそうな時に部屋の中へ向かう手や長い act は出さない。',
    '- ゾンビピグリン（部屋の近くをうろつく）は殴らない。ブレイズを斬る剣の薙ぎ払いが近くのゾンビピグリンに当たると、1 体を殴ったのと同じで群れ全体が怒って来る。'
      + 'ゾンビピグリンが 3m 内にいる間は剣を振らず、先に離れるか、ピグリンから離れた所のブレイズを選ぶ。',
    '- 待ち打ち: ブレイズは 10〜40 秒おきに湧き（あなたが 16m 内の間）、1 体で棒は 0〜1 本（平均 0.5）。7 本そろうのは 14 体で約 6 割・18 体で約 9 割・20 体で約 9.4 割: 時間・食料・盾は 20 体の分で見込む。'
      + '粉にするのは 7 本そろってから。',
    '- 盾は止めた火の玉 1 個で耐久が 6 減る（盾 1 枚 336）。6 体が撃つと盾 1 枚が約 25 秒で壊れる。体は防げない: 湧き場に長く立たない・撃つ体を減らす・盾の予備と火炎耐性を持つ。'
      + '7 本には 7 分前後と盾 2〜3 枚を見込み、傷が 12 を超えたら退く。',
    // S2's blaze labs raid4-5 and an outside view of 11/5: the retreat signs, the sortie at 18, and only a blaze seen and reachable as a target.
    '- 退く合図（どれか 1 つ）: 体力 8 以下・燃えていて体力 12 以下・溜めている個体が同時に 3 体以上・盾の耐久 30 以下・肉が残り 3 個以下。'
      + '当たったらスポナーから 17m 以上離れ、体力 20・満腹 18 以上まで戻してから行く。出るのは体力 18 以上になってから（12 で出るとすぐ退くことになる: 実験）。'
      + '退くのは戻るため: 盾が 30 以下で 2 枚目の材料（板 6＋鉄 1）が無い時も、体力を戻したら盾なしで、射手が 1 体だけ見える遮蔽から続ける（盾が無いことは止める理由にならない）。',
    '- 戦う相手は、live の行で「見える（射線の中）」の届く個体だけ。壁の向こう（「壁の向こうで届かない」・unreachable）や見えない個体を fight・attack の相手にしない'
      + '（振れないまま体力だけ減った: 実験）。追うのは 8m 内で、足から 3m より上に浮いていない個体。条件がそろわなければ、遮蔽で待つのは体力を戻す間だけ: 体力 18 以上なら湧き場から 3m 以内の壁のある野営マスへ go で入り、見えた 1 体を待たずに斬る（壁の陰の attack hold には来ない: ある実走で 51 回・10 分、振れたのは 0 回）。',
    '- 遮蔽（岩の角）から始め、遮蔽で終える: 打ちに出るのは 1 回の act で短く、体力 12 で角へ退く。戻ったら回復するか盾を選ぶ（盾の残りが 60 を切ったら 2 枚目＝板 6＋鉄 1 を作るか退く）。'
      + '盾は止めた火の玉 1 発で 6 減る。実測: 盾を構えたままでも打撃は通る。盾は 4〜5 分の射線で壊れる。体力は 20 秒で 10 以上減る場面がある。',
    // end1108h16 S7 (11/8): two chases (attack #id) killed in 0.7 and 2.7 s with no health lost; about 25 holds of 10 to 20 s killed 1.
    // The owner (11/8): the arrows are kept for the dragon, and blazes are killed by sword or axe, safely and one-sidedly.
    '- 剣（主の手）: 見えている 8m 内の 1 体へ attack target=#id seconds=15（stopIf hpBelow 16・accept ["blaze"]）。体が剣を持ち、そのブレイズへ歩いて 3m 内で振る（体力 20 を鉄の剣で 4 振り・約 2 秒、ダイヤなら 3 振り）。'
      + '実測（ある実走）: 追って斬った 2 回は 0.7 秒と 2.7 秒で倒し、傷 0。待つだけの hold は約 25 回で 1 体。'
      + '寄るのはブレイズが火の玉 3 発を撃ち終えた直後が安全（その後約 5 秒は撃たない。燃える体が光っている間は溜めていて、約 3 秒で撃つ）。'
      + '体は 5 秒近づけない時（高すぎる・壁）と、湧き場から 12m を超えた時に追うのをやめて返す（「追うのをやめた: スポナー … から Nm」）。その時は遮蔽へ戻り、体力 18 以上なら部屋の床の縁から次に見えた 1 体を追う（壁の陰で待っても来ない）。'
      + '倒したら pickup target=#N で棒を拾い、遮蔽へ戻る。',
    '- 立つ所: 湧き場から 16m 内（湧きは 16m 内の間だけ）で、射手が 1 体だけ見える岩の陰か、屋根と窓 1 つのある野営マス。屋根の無い床は、湧く範囲（湧き場の横 4 マス・上下 1）の外に限る（範囲の中は屋根と窓がある時だけ立つ）。'
      + '2 体以上の射手から見える所へは出ない: 3 体に 1〜3m で見られると火の玉と火で 5 秒に体力 14 減った。射手が 2 体以上見える時は、斬りに出るより先に岩の陰で 1 体だけ見える所へ動く。'
      + '斬る相手との間に自分で石を置かない（ある実走: 自分の置いた丸石が矢の道と追う道を何度も塞いだ）。',
    '- 弓と矢: ブレイズには使わない。竜との戦い（エンドのクリスタルと竜）まで撃たない（骸骨・クモ・エンダーマン・ホグリンなどにも使わず、剣で戦う）。'
      + '理由: 撃った矢は拾えず、矢は 12 本（檻なしの結晶 8 本に 1 射ずつ＋外した分）を道中で作って持つ分しか無く、ブレイズは矢では倒しきれない（矢 32 本で倒せたブレイズは 6 体だけ）。'
      + 'shoot の手は、竜との戦いの前には出さない。',
  ].join('\n'),
  pearl: [
    '## パールとアイ',
    '- パールの当て: ①歪んだ森（青い森）のエンダーマン ②ピグリンに金の延べ棒を渡す（当たりは約 2.1%、当たると 2〜4 個。金 15.6 個で平均 1 個、14 個には平均 220 個・9 割なら 380 個。ばらつきが大きい）'
      + '③夜のオーバーワールドのエンダーマン（歪んだ森より少ないが、森が見つからない時の道）。足りない数に対する手間（秒）で当てを並べて選ぶ。金が少なくても交換は金の分だけ取り、残りをエンダーマン（1 体で平均 0.4〜0.5 個。14 個に約 28 体: 平均の期待値）で補ってよい。通り道のエンダーマンも取る。',
    '- パールの道の行（足りない物にパールがある時。事実の並びで、選ぶのは頭。数字の期待値は書かない）: ①夜の地表のエンダーマン: 暗い所に出る。この実走の記録では昼の 15 分で 0 体だった（出るまで夜を待つ時間が要る）。'
      + '②要塞の箱: mc_probe kind=scan の chest で近い地下の箱を数えられる。箱の数も中身も、開けて見るまで分からない（パールが入っているとは限らない）。探索の危険はスポナー・溶岩・迷路。'
      + '③村の司祭との交換: 緑宝石 5 個が要る（持っていなければ交換できない）。④ネザーへ戻って歪んだ森で集める: 往復だけで 30 分以上かかる。',
    '- ネザーでロッドが 7 本そろいパールが足りない時の最初の 1 手は mc_probe kind=scan（歪んだ森の列の行と biomes の行を読む）。見えなければ見えていない向きへ 90m の go→走査をもう一度。ネザーに居たまま集め、アイがそろってから 1 回だけ現世へ戻る（黒曜石 12 もピグリンとの交換で出るので、それだけでは戻る理由にならない）。',
    '- 歪んだ森が見えない時: 走査（mc_probe kind=scan）で見えていない方向と、通っていないバイオームの方向へ、1 回 90m 以内の go で進み、着くたびに走査し直す。見えた谷や森の反対側を先にする。'
      + 'ネザーで森を探す移動と、ゲートへ戻る時間・夜までの待ち・地上の個体の少なさを比べ、足りない数を早く集められる当てを選ぶ。live の「パール n/14」の行（ネザーだけ）に、金の交換の見込みが出る。'
      + '地上で狩る時: 屋根の作りは同じ（夜の平らな所で fight target=enderman）。この狩りの夜は寝ない（寝ると夜が飛び、エンダーマンが出ない。「寝れば朝」「夜は sleep」の行はパールが揃うまで使わない）。地上の夜はゾンビ・スケルトン・クリーパーも来て屋根の下へ入れるので、盾・防具・食料を持ち、寄った敵は先に倒す。屋根には丸石を 11 個以上持つ（土の屋根はエンダーマンが持ち去る）。数は持ち物の ender_pearl で数える。目安: ネザーに森が無かった他の AI の前例で、地上の夜に約 1 時間で 12 個（この体の屋根の戦いは歪んだ森でしか試していない）。',
    // S6's reading of the 1.21.11 barter table (11/5), as averages only (the owner's decision: no seed's own sequence).
    '- 交換が得なのは、金 1 個にかかる秒（交換は 1 個約 7 秒・掘る時間も入れる）が、エンダーマン 1 体を倒す秒 × 0.128 より短い時（金 1 個はエンダーマン 0.128 体分）。'
      + '持っている金（箱・砦・余り）は、ピグリンが近ければ count=N で全部渡す。パールのために金を掘りに行かない: 金 1 個はパール約 0.07 個で、12 個に平均 190 個要り、掘って集める道にならない。'
      // end1109p06 replay: 3 of 7 went to dig gold once the roof fights had ended with 0 blows (the old "dig when a kill is slower than 2 min" line).
      + '屋根の戦いが打撃 0 で終わる時（怒った相手が足元より下にいる・近づかない）は、金ではなく屋根の場所を直す: 相手と同じ高さの地面へ下りて屋根を作る（階段で下りる・probe kind=roofsite）か、別の個体を fight target=enderman で呼ぶ。'
      // run 10 (11/14): angry #10427 6 below; the head went to its cell through the fungus cap, fell 4, 20→9.4 in 1.2 s, dead 7 s later, 0 blows.
      + '怒った相手のマス・真上・隣へは下りない（着く前に打たれ、屋根を作る間が無い）: 下りるなら相手から離れた地面で屋根を作ってから目を合わせる（10 回目: 怒った 2 体の居る菌の傘へ掘り下り、7 秒で死んだ）。'
      + '交換の副産物: 光の矢（金 1 で平均 0.77 本。矢 12 に数える）・糸・黒曜石（主目的にはしない）・泣く黒曜石（枠には使えない）。',
    '- ピグリンとの交換: use item=gold_ingot target=piglin count=N が金 N 個までの交換を行う（count は 1〜64、省略時 1）。'
      + '届く範囲の大人で怒っていない個体に、最大 3 体まで 1 個ずつ渡し、6 秒見終わるのを待って出た物を拾い、繰り返す。'
      + '先に金の防具を 1 つ着ける'
      + '（equip item=golden_boots。着けた後に読み戻し、違えば equip_failed）。code: not_adult（子ども）・piglin_hostile（怒っている）・out_of_reach・not_accepted・nothing_returned。',
    `- fight target=enderman は seconds 120〜${ENDERMAN_FIGHT_SECONDS_MAX}（名前 enderman の上限。#id で呼ぶと ${FIGHT_SECONDS_MAX}、attack は ${ATTACK_SECONDS_MAX}。これを超える手は act ごと断られる）で出す。倒すたびに見張りが延びるので、1 回の手で何体も倒せる（短く切ると、そのたびに屋根を作り直す）。`
      + '倒したら、同じ act の次の手に pickup を並べる（判断を待たない。パールは落とし物で、待つ間に消える時間が進む）。',
    '- エンダーマン（HP 40・背が 3 マス）: 目を合わせると怒る。準備なしに合わせない（look で足元）。弓は使わない（テレポートでよける）。'
      + 'fight target=enderman は体が屋根の穴を作って戦う: 平らな地面（ナイリウム・ネザーラック）で 3×3×2 の空きがある所に立って呼ぶ。'
      // run 10 (11/14): the fungus caps won on openness; about 4 minutes on them, 0 kills (the body's roofsite now says 足元 and （木の上）).
      + '巨大な菌の傘・幹の上（wart ブロック・シュルームライト）は見通しが良くても、地面のエンダーマンは登って来ず、そばに出る場所も少ないので待ちが長い（10 回目: 傘の上で約 4 分、撃破 0）。roofsite の「足元」と「（木の上）」で見分け、地面の候補を選ぶ。建築用ブロック 11 個（黒曜石以外、丸石・土・ネザーラック等）が要り、'
      + '不足は missing_item、くり抜きかぼちゃは pumpkin。場所が悪いと近い屋根候補へ移動を試し、無理なら no_site。穴の中から目（足の 2.55 上）を見て怒らせ、'
      + '屋根の縁で打つ（自然湧きラボ25分で34体・パール11個、HP損失/死亡0。装備・場所固定の局所実績で、頭の場所選びから14個取得・帰還は未確認）。怒った後は目を見ない。離れる時は live の away の隣へ。',
    '- 怒ったエンダーマンが 4m 内で打って来る時は、歩いて離れない・その場で食べない: テレポートで追い付き、背を向けた間と食べる 1.6 秒に打たれる'
      + '（ある実走: 体力 12 から「離れる」「食べて離れる」「食べる」を続け、怒った 2 体に 11 秒で倒された）。急ぎでも、打って来る #id を fight target=#id で打ち返す（剣・盾）か、'
      + '2 マスの高さの天井の下（自分の屋根の下）へ 1〜2 歩入る。食べるのは倒した後か天井の下で。',
    // Run of 11/26 (6th, d0048): the go was sent again without hostileWithin because an enderman that was not angry was thought not to be counted; it is counted, and the go passed 3 m from it.
    '- stopIf hostileWithin は怒っていないエンダーマンも数える（直前の go がそれで止まった）。外すと、すぐ脇を通っても止まらず、目が合うと怒って打たれる。エンダーマンは目が合うと怒る（距離だけでは決まらない）ので、外すより、live の「行き先の線の近く」の個体から離れた道へ変える。',
    '- stopIf は act の欄で、go など手の中には書かない（act ごと断られる）。条件は & でつながない: json は "stopIf":{"hostileWithin":8,"hpBelow":10}。',
    '- fight target=enderman と種類で呼ぶと、怒っている個体を先に、次に目が見える 8〜48m の個体（30m 以内を先）を選ぶ。穴の底に怒った個体が残っていると、それが選ばれて届かず、時間だけ過ぎる（live に「怒っているが来られない」と出ている個体）。',
    // Run of 11/26 (6th): fight #4 (onFail continue) then pickup; the fight did not reach and the pickup went down into the hole, health 20 to 2.7.
    '- 怒った個体が「足元より N 下」の穴に残っている時、その穴の落とし物は、先にその個体を倒すか離れてから拾う。fight の後ろに onFail continue で pickup を並べない（fight が届かないまま pickup が穴へ降り、その個体に打たれる。実走 11/26: 体力 20 から 2.7）。live の落とし物の行に「その 1m に怒った #id」と出ていたら、これに当たる。',
    '- 48m 内の全部が目を隠されている時は enderman_not_visible で、最寄りの個体と間の物が文に出る。'
      + 'その時は mc_probe kind=roofsite で、目の見える個体の多い屋根の場所を読み、そこへ go してから fight をもう一度呼ぶ（立った所で呼び続けると、見える個体が無いまま時間が過ぎる）。'
      + '壁や崖に囲まれた所から屋根の場所や開けた所へ出る go は、maxDig 40〜60・maxPlace 24〜30・canDig=[netherrack,basalt,blackstone]（足元の周りが丸石なら cobblestone も）で書く'
      + '（ある実走: 囲まれた窪みから maxDig 4〜8・canDig netherrack だけの go を続け、limit_dig 11 回・dead_end 3 回で約 20 分出られず、真珠 0。maxDig 60・maxPlace 30 の go 1 回で出て、その後の約 5 分で 4 個）。',
    '- 怒った個体が 15 秒近づかない時は enderman_did_not_arrive で、居場所が文に出る。'
      + 'そちら側に屋根を作り直すか、別の個体を選ぶ手がある。その個体は 5 分の間、近くまで来ない限り fight target=enderman の選びから外れ、近くに居ても次の項目を止める危険には数えない。',
    '- live の「〜 への fight が N 回続けて止まった」の行は、同じ相手に同じ呼び方を重ねた回数と時間・パールの増え方・近くの別の個体・金の交換の数を並べた事実。同じ個体は、自分の屋根と相手の位置（高さ・間の壁）が変わらない限り、呼び直しても届かないので、回数が増えてパールが増えない時は、屋根の場所・対象の個体・手（交換・屋根なしの戦い）のどれかを変える。位置が変わる手（別の地面へ go・別の個体）を挟んだ後なら、同じ個体へ戻ってよい。',
    '- 48m 内に 1 体もいない時の lost は、見えている遠くの個体を最大 3 体、id・距離・方角・マスで添える。'
      + 'その方角への go が、別の個体へ近づく手がかりになる。',
    // S5's rig of 11/5: 「make blaze_powder 6」 made the powder of 3 rods and the eyes stopped at missing; the counts are written out.
    '- アイは粉 1 + 真珠 1（ロッド 1 本で粉 2）。count は作る物の数: アイ 14 個なら craft item=blaze_powder count=14（ロッド 7 本を使う）→ '
      + 'craft item=ender_eye count=14（粉 14 + 真珠 14）。作業台は要らない（count=6 を 1 回で呼んで 2.0 秒）。粉が足りないと出たら、残りのロッドから粉を足す。',
    '- 枠に最初から入っているアイ P は、要塞に着くまで分からない（1 枠ごとに約 1 割: 平均 1.2、2 以上が約 3 割、4 以上は 3% ほど）。要るアイ＝12−P−手持ち＋予備（入力の準備の不足の行の数。投げる前は 13〜14）'
      + '（投げで割れるのは 5 回に 1 回）。P を知らずに作る数は 14（ロッド 7・パール 14）。ロッド 6 本で出ると P が 2 以上の時（約 3 割）しか足りず、足りない時はネザーへの往復を払う。'
      + 'ロッドを 1 本減らして得るのは数分で、往復の方が高いので、ロッドの集まりが極端に遅いなどの理由が無ければ 7 本取る。枠が見えたら、live の枠の行が足りない数・手持ちから作れる数・ネザーで取る分を出す。',
    '- ネザーを出るのはアイが 14 個そろってから（枠 12＋予備 2。要塞を探す投げは 5 回に 1 回割れ、割れた 1 個で枠に 1 個足りないと要塞の前でパール待ちになる。10〜12 で出ると枠で足りずに往復することが多い）。走査で範囲内に歪んだ森が無く、90m の go を 6 回重ねても出ない時にだけ、ネザーで探し続けるか、パールを地上で集める道へ進むかを選ぶ（live の数を比べる）。その時は別: ロッドが 7 本あれば出て、アイは地上で作る。',
    // end1108a S9 (11/8): with 12 eyes in the overworld her plan went back to the Nether for 2 more before throwing one.
    '- もうオーバーワールドにいて、アイを 10 個以上持っているなら、足すためにネザーへ戻らない（投げて落ちたアイは拾う）。先に投げてストロングホールドを探す。'
      + '2 投で交点が出て、割れなかったアイは落ちて拾える。12 個で足りる見込みは約 9 割だが、これは割れる分の予備を持たない時の数で、予備を足した 13〜14 個を持って向かうのが目安（準備の不足の行の数）。枠の部屋で空きを数え、足りない時だけ戻る。',
  ].join('\n'),
  stronghold: [
    '## ストロングホールド',
    // Fix 11/13 (G1, G2, G4 of the portal room): the room's order of work.
    '- 枠の部屋に入ったら、部屋の S（silverfish のスポナー）を dig at=そのマス で最初に 1 回壊す（壊さないと銀魚の反射で手が止まり、枠ごとに判断し直すことになる）。',
    '- 穴が部屋の天井・壁に出たら、go の結果の「枠の台の縁（立てる）」へ先に着き、そこから枠へ go canPlace=cobblestone で渡る（真上から落ちると、台の外の溶岩に着く）。',
    '- 枠は 1 つの act に [go to=枠の座標 range=3, use item=ender_eye at=枠の座標] を 6 枠分並べ、2 回で 12 枠にする。既に目のある枠は飛ばす（判断 1 回の間に体が 6 枠進む）。',
    // end1108g S9 (11/8): three sleeps failed on a slow server and the head waited out a 20-minute night in place (45-minute limit hit, 497 m short).
    // end1109 (h32b S9): one no_bed_spot, then 13 waits of 30 s on a perch in the air, 0 m/s for the last 7 minutes, 560 m short.
    // end1109s07 S9 (11/9): three minutes before dark she dug a hole, walled it and waited for night to sleep (~200 s still).
    '- 地上の長い道は夜も止まらずに進む（鉄の鎧か盾があれば戦える。無い時も敵が寄ったら fight か go で離れ、暗いうちの wait はしない。水の中の drowned だけは戦わない: 下の海の行）。sleep は暗くなって最初の 1 回だけ、その場で試す。'
      + '暗くなる前に穴・囲い・柱を作って夜を待たない。「夜まで約 3 分」でも go を続け、その act に sleep を 1 手積む（夜になり次第、体が次の手の前で寝る。s07 は夜の 3 分前に穴を掘って囲い、待って 約 200 秒止まった）。'
      // end1109s14 S9 (11/9): swimming at sea seven minutes before dark, she turned 120 m north to a village to sleep (~190 s with the waits).
      + '海・水の上で夕方や夜になっても、寝るために陸・村へ寄り道しない。交点への go（waterOk）を続け、陸の上で暗くなった時だけ sleep を 1 回（s14：夜の 7 分前に北の村へ 約 120m 寄り、待って寝て 約 190 秒）。'
      + 'sleep は夜でなくても積める（予約。夜まで 10 秒以内なら体が待って寝る）。wait で夜を待たず、go を続ける（s12：旧の not_night で返った時の例、wait 30・20・15 秒と sleep を繰り返して 約 130 秒）。'
      + '寝られなかったら（not_slept・enemy_near・no_bed_spot のどれでも）、朝を待たずにすぐ go で交点へ進む。wait で朝を待たない（ある実走: 宙の足場で 30 秒の wait を 13 回、最後の 7 分は 0 m/s。end1108g：寝られずに 20 分待った）。',
    // end1109 (h32b S9): a go laid a stair 16 high into the air; the head's stair down took one step, its plan then forbade going down without a floor
    // and digging its own blocks, and no way down was left. The body says the way down of a perch in the air (宙の足場) in its stop.
    '- 自分が積んだ柱・宙の階段の上で止まったら、体の返事の「宙の足場」の案で下りる: 真下の列が固ければ vertical down shape=shaft toY=地面の高さ（足元を掘って 1 段ずつ落ちる）。'
      + '柱の脇の出っ張りにいる時は、隣の柱の天辺へ移ってから shaft。宙では stairs down は 1 段しか組めない（次の段を置く面が無い）。'
      + '「橋・柱の上で自分の床を掘らない」は溶岩・深い空所の上の橋の話で、地面に立つ自分の柱を天辺から shaft で下りるのは別。'
      + '計画に「縦に下りない」と書く時も、柱の天辺からの shaft と地面の高さへの go は禁じない（止まった所から下りる道が無くなる）。',
    '- ストロングホールドへの道は地上とネザー経由の 2 つ。',
    // end1108b S9 (11/8): the intersection lay 1,375 m away across a sea; she took the sea for a wall (「海の上は渡れない」「橋で届く量ではない」),
    // tunnelled and bridged in 30 m legs at 0.5-0.8 m/s, and went for a gate, flint and gold instead. The same body swam the sea at about 3 m/s.
    '- 海・川・湖は泳いで渡れる。go に waterOk を付けると、体は水面を泳いで進む（速さは水の割合で変わる。海は 0.5〜1 m/s（7 回目の実測）で、歩きの 2〜2.5 m/s より遅いが、go の橋の数の上限で止まらない）。'
      + 'waterOk の無い go は水を避けて足場を置く道（橋）を探し、置く数の上限で止まる。海に橋を架けない・海の下を掘って進まない。walk は泳がない。',
    '- 交点が海の向こうにあることは、地上の道をやめる理由にならない。ゲート・火打ち金・金の防具がそろっていないなら、ネザー経由へ切り替えず、go waterOk で交点へ向かう。',
    // end1109s02 S9 (11/9): the first legs toward the sea went without waterOk (replay of the captured decision: 0/5 with waterOk);
    // the body bridged 64 cobblestone over the sea in two legs and later had nothing to climb with. With the reason inline: 6/6.
    '- 長い道は 1 手を長く出す: go の to は 200m 前後先（1 手 1,000m まで受け付ける）、waterOk（海が見えていなくても毎回。無いと水の上に橋を架けて丸石を使い切る）と canDig（dirt・gravel・sand）・canPlace（cobblestone）・maxDig 20・maxPlace 40 を付ける。'
      + '1 手ごとに判断の待ちが入るので、30m 刻みでは全体が 0.5〜0.8 m/s に落ちた（end1108b）。交点が出た後は、to に交点そのものを出してよい（体が 64m ずつ区切り、地表の高さを選ぶ）。'
      + '止まった後の出し直しも、行き先は交点のまま、seconds 120 で出す（ある実走は 1 手の行き先の中央値 55m・判断の待ちが全体の 33%）。',
    // end1108g S9 (11/8): with stone in canDig and maxDig raised to 150-200, the walk tunnelled through the hills at 0.35 m/s (2,369 cobblestone thrown away).
    // end1109s06 S9 (11/9): at a stone mountain wall after limit_dig, Haiku still put stone in canDig and raised maxDig (170 m in ~570 s). Replay of the captured
    // decision: stone 4/4 with the old line; 0/4 with the stop shapes named here and the go reason line scoped, 3/4 went round.
    '- 長い地上の道では canDig に stone を入れない（石の山・崖・村の石の塀に当たっても）。石を掘り抜くと 1m に 2〜4 マス掘り、0.35 m/s に落ちた（end1108g。s06 は山の 170m に 570 秒）。'
      + '掘らずに歩けば 2〜2.5 m/s なので、2 倍の回り道でも石を掘るより早い。'
      + 'limit_dig・search_timeout で止まった時、周りに「掘れば歩ける: 石の類」が並ぶ時、行き先を地表へ上げた y が今の足より 15 以上高い時は、canDig も maxDig も変えず、同じ go の行き先だけを交点の方位から 30〜45° 左か右へずらす（地図で低い側・歩ける側。外れた分は次の手で戻す）。'
      + 'to の y は地表の高さ（体は遠い地中の行き先を地表に上げる）。',
    '- 丸石は 64 あれば足りる（泳ぐ道は置かない）。掘った石・土で持ち物が埋まったら捨てる。夜は岸に上がってから囲うか寝る（水の上にベッドは置けない）。',
    // end1109s07 S9 (11/9): in deep water a drowned threw its trident from 6 m below; the head chose fight three times (0 swings: the body's fight
    // cannot swim to a target under water), stayed in one spot and was hit about 9 times in 40 s, and died 60 m short of the intersection.
    '- 水の中・水面で drowned（三叉槍を投げる）に撃たれたら fight しない。体の fight は水の中の相手へ泳いで近づけない（s07：fight 3 回とも振り 0・unreachable、同じ所で 40 秒に約 9 回撃たれて死んだ）。'
      + 'drowned は 10m より遠い相手には投げないので、すぐ go waterOk で同じ行き先（交点）へ泳ぎ続けて離れるか、近い陸へ上がる。陸に上がって寄ってきた drowned なら fight でよい。食べるのは離れてから。',
    '- ネザー経由（ゲートの近くでアイを投げ、精密な線の横へ 24〜32m 動いて 2 投目で交点を出す → ネザーに入り直す → 入った側のゲートの枠を回収 → (x/8, z/8) へ歩く → 2 つ目のゲートで出る）は距離が 1/8 になる。',
    '- ネザーの歩きが通らないことがある（出口が溶岩の岸で、search_timeout が続く）。',
    '- どちらの道にするかは、アイの交点が出た時に、ゲートから交点までの距離（地上で歩く長さ）を測って、頭が決める。',
    '- アイは 12 個以上まとめて作ってから投げる（粉 14 = craft item=blaze_powder count=14、アイ 14 = craft item=ender_eye count=14）。線の先へ進みながら 1 個ずつ作って投げても交点は出ない（S5 の隔離台: 820 秒で交点 0）。'
      + '交点は、投げた線の横へ動いて投げた 2 本目で出る（帳簿の「次の投げ位置」）。',
    '- ネザー経由で入った後は、掘る前にネザー側の座標を控え、1 つ目のゲートの向こう側の枠の黒曜石 10 をダイヤのツルハシで回収できる（1 個 9.4 秒、計約 94 秒）。',
    '- 回収した黒曜石 10 が 2 つ目のゲートの分になり、竜戦用の 12 は残る（戦い用 8 以上がエンドの入場条件）。',
    '- 枠を回収したゲートは帰りには使わない。',
    '- アイは use item=ender_eye（at 無し）で投げる。体が目玉の飛びを最大 10 秒追い、結果の eye に 向き（bearingDeg 0 北・90 東）・飛んだ距離・終わり方'
      + '（落ちた＝pickup で拾える／割れた）を返す。頭が帳簿に書き、live の「目玉の帳簿」に 交点・誤差の見積り・次に投げる場所の案 を出す。'
      + '精密な線では最初は最後の線の横へ 24〜32m が次の投げ位置の案で、交点が出ない時は帳簿の案が 200m などへ広がる。',
    '- 精密な線 2 本は交角 0.5° 以上なら交点の候補になり、狭い角ほど誤差の見積りが大きくなる（約 1,460m・0.9° では ±90m 前後）。',
    '- 最初の 3 つの要塞は原点 (0,0) から 1,280〜2,816m の輪の上にあり、アイは一番近い要塞へ飛ぶ。交点がこの輪から大きく外れたら向きや帳簿を疑う。',
    '- 交点が出たら、もう投げない（誤差が 128m 以内の時。広い間は下の通り）: 交点まで歩き、mc_probe kind=frames radius=128 で枠を探す（地表から地下の枠が見える）。アイは枠 12 にそのまま要り、投げると 5 回に 1 回は割れる。'
      + '誤差が 128m を超える間は、目 2 本の角度差が小さい（7 回目は 0.7° で ±175m）ので、交点の 300〜500m 手前ごとに 1 本投げ直して絞る（live の帳簿の「近づいたら…から投げ直す」の位置はその最後の 1 本。要塞が手前や奥へずれていても見つけられる。割れる分は目の余裕で見込む）。'
      + '誤差が 128m 以内になってからは、交点の 128m 内まで来ても枠が見えない時の 1 回だけ（沈めば要塞は真下）。'
      + '交点（24m 内）に着いても枠が見えない時も、そこから投げていなければ 1 回投げて向きを確かめる（同じ所からは投げ直さない）。'
      + '投げる前に先に mc_probe kind=frames を撃つ（0.3 秒・目を使わない・半径の外でも読み込まれた範囲の約 200m まで枠を拾う）。控えに枠が出ている時は、投げずに枠へ歩く。',
    '- 目玉が真下へ沈んだ（down）所、または 12m 足らずで止まった（arrived）所が要塞の入口。',
    '- ポータルの部屋は入口から 7〜72 ブロック離れていた（測った世界では）。',
    '- 落ちたアイは約 5 分、pickup で拾える（割れるのは 5 回に 1 回ほど）。',
    '- 枠の部屋のシルバーフィッシュのスポナー（S）は dig at=そのマス で壊せる（go の canDig と mine はスポナーを掘らない）。',
    '- 枠は 1 つごとに 10% で最初からアイが入っている（12 枠で平均 1.2 個）ので、枠の所で足りるかは手持ちの数で決まる（予備を持たずに向かった時の見込み: 12 個以上 100%・11 個 72%・10 個 34%・9 個 11%・8 個 3%）。投げたアイは 5 回に 1 回割れる。'
      + '必要数は live の準備の不足行の通り（枠が見つかるまでは枠 12＋予備、見つかってからは空き枠の数で予備は要らない）。足りない時は、「作れる分」（パール・粉・ロッドから作れる数）を見て、要塞へ向かう前に増やすか、この見込みで向かうかを決める（落ちたアイを拾う・粉とパールで craft）。'
      + 'パールの入手: エンダーマンは暗い所（夜の地上の平原・歪んだ森）に出て、倒して 0〜1 個。ピグリンとの交換は金インゴットが要り、1 回で出るのは約 2%（出れば 4〜8 個）。'
      + '現世の夜を待つ時間と、ネザー（歪んだ森）へ戻る往復の時間は、live の見込み秒数と夜までの時間で比べる材料にする（この実走の記録にエンダーマンは 0 体だった）。',
    '- 投げが割れて 10 個になった時の次の手（数。予備を持って向かえば、割れても 11 個以上で枠へ着く）。ここの 72%・34% は、枠がまだ見えず目入りの数が分からない時の確率: 枠が見えたら目入りの数で必要数が決まり、確率でなく足し引きの数になる（live の準備の不足行の「空き」「足りない」）。枠の所で、パールが 1 個あれば足して 11 個（72%）・2 個あれば 12 個（100%）。パールが 0 個なら、エンダーマン待ちは最初に止めてから 10 分を上限にし、出なければ 10 個（34%）のまま枠へ進む。開かない時は枠の目玉を拾う・パールを探す。11 個ある時は、パールのために夜を待たずその 11 個（72%）で進んでよい。ただしエンダーマンが見える・パールが手に入る時は逃さず、予備の分（不足行の必要数）まで取る。理由: 夜の平原で待つ分と、ネザーへの往復（10 分以上）は、72% を 100% にするのに見合わないことが多い。'
      + '夜が来ている最中で体力・防具が整い、エンダーマンが見えるなら寝ずに狩る（夜を待たないことと、来た夜を寝て飛ばさないことは別）。予備の分まで取る。',
    '- 枠の真上が海（水面）の時: go waterOk で枠の x,z の水面へ → 息を見て潜る → vertical down stairs 向き y=枠の y+1 liquid=seal で乾いた穴を作って下りる（seal が水を塞ぐので、水の中を掘り進まずに済む）。',
    '- 枠は mc_probe kind=frames（x z=探す中心、省くと足。radius=16〜128、既定 64）が、要塞のエンドポータルの枠を近い順に最大 12 個教える。入口で radius 128 を使う'
      + '（読み込みの外なら 16 ブロック刻みの輪の次に歩く点を返すので、歩いて着いたらもう一度）。感染した石レンガは要塞が近い印で、枠ではない。枠が見えたら live の印（Q）にも出る。',
    // S5's rig of 11/5 (S5b, from above the stronghold): 14 hands between vertical shaft and go on the way down; the body alone took 2 go hands.
    // end1109s04 S9: frames seen 77 m off and 53 m down; one go to the frame with maxDig=150 tunnelled on the slant (145 dug, 120 s limit, 175 s in all)
    // and ended in the wall 5 m from the frames. s03b, from nearly over them, went down in 41 dug and 30 s.
    // end1109s05b S9: the frames lay under an aquifer (340 sources in 7 blocks); the second go carried waterOk, swam into it and dug under water,
    // a vertical shaft could not seal it (no face), and she drowned under a 23-block ceiling at 1,255 s.
    '- 下り: 枠が見えたら、地表を枠の真上まで歩いてから真下へ掘る。1 つの act に 2 手で出す: '
      + '[go いちばん近い枠の x,今の足の高さ,z range=4 canDig=[dirt,sand,gravel]（stone を入れない。体が地表を歩く）, '
      + 'go その枠の座標 range=2 maxDig=150 canDig=[stone,dirt,gravel,stone_bricks ほか 12 種まで] canPlace=[cobblestone]（地下の水の溜まりの中を掘る go には waterOk を付けない。付けると水の中を掘り進んで溺れる）]。真上の近くにいても同じ 2 手で出す（着いていれば 1 手目はすぐ済む）'
      + '（vertical と go を行き来しない）。斜めに掘ると 1m 進むのに約 2 マス掘る（横 77m・下 53m を斜めに 145 マス・約 175 秒、真上からなら約 55 マス・約 40 秒）。'
      + '行き先は枠そのものにする（ずらした所に range を足すと壁の中・枠から 5m 先に着き、目が届かない）。止まったら、行の言う物を canDig に足して同じ go。水の隣で止まったら（行に「流れ込む」）、水から 5m 以上離れた乾いた所から '
      + 'vertical down stairs 枠へ向く向き y=枠の y+1 liquid=seal で下りる（水の中の掘りは 1 マス 6 秒・息は約 15 秒。真下の shaft は水の中だと塞ぐ面が無い）。真下を素手で掘らず、溶岩に注意。'
      + '石レンガの廊下に出たら歩く。ひび割れ・苔の石レンガに紛れた感染石を掘るとシルバーフィッシュが出る。図書室・牢屋・泉の部屋は寄らない。',
    '- 枠（Q）の部屋: 溶岩の溜まりの上の台に枠 12 か所（最初から入っている枠もある）。json なら 1 枠は [{do:go, to:枠の座標, range:3}, {do:use, item:ender_eye, at:[枠の座標]}]'
      + '（at は配列で 1 つ。並べ方は上の行）。1 枠 0.7〜2.0 秒で、はまった数 N/12 が毎回行に出て、最後の枠で「エンドポータルが開いた」と出る。足りないアイは live の「ポータルの枠」の行に出る。',
    '- 入る前に、近くで place した bed を use してリスポーン地点にしておく（昼でも設定できる）。エンドで死んでも、この近くで復活して戻れる（ベッドで寝るのはここまで。エンドの中のベッドは爆発する）。この 1 個は戦い用の 8 と別に数える（合計 9）。掘らずに置いたまま入る（掘って持つと地点が消え、死ぬと最初の場所へ戻る）。荷が 8 以下の時に置くと戦い用が減り、8 を割ると下の必須に欠ける。',
    '- 初めてエンドへ入る手（e のマスへ walk）の必須は、積める物 64・水入りバケツ・ベッド 8（荷の数。リスポーン用に置いた 1 個は入らない）・戦い用の黒曜石 8・食料 330 点（焼き牛 16。竜の戦いは 20 分ほど食べ続け、焼き牛 4 では途中で 0 になった）。',
    '- ベッド 8・戦い用の黒曜石 8 が欠けても、関所が最初に止めてから 10 分たてば、鉄以上の剣・積める物・水入りバケツ・食料 80 点で予備の手（止まり木の竜を剣。弓と矢があればクリスタルも）として入れる（集めるのはそこまで。ある分のベッドも使う）。集めるのは道中・要塞の後ろで取れる分だけ: 集めるために地上へ戻る往復・ベッド 1 個のための往復はしない。待つ 10 分も遅さなので、待つ分数と集める往復の分数を並べて選ぶ（待つのを前提にしない）。',
    '- 目標はベッド 10（戦い用 8＋リスポーン用 1＋予備 1）・戦い用の黒曜石 12・弓・矢 12（光の矢も含む。持てれば 16 まで）・鉄以上の剣で、予備の武器の不足だけでは入場は止まらない。',
    '- エンドで死んだ記録か、この課題でエンドに入った観測がある時の再入場は、積める物 20・食料 80 点が必須で、関所はベッドと黒曜石を求めない（落とした荷を拾いに戻る道を止めないため）。ただし虚空に落ちて死んだ時（最後の死の行の y が 0 より下で次元が the_end、または死因が fell out of the world）は荷も虚空で消えている: 手ぶらで入ると竜を打つ物が無く、エンドからは竜を倒すか死ぬまで出られない。鉄以上の剣（止まり木の竜を打つ手）を作り直し、近くで作れる分のベッド・弓と矢を足してから入る。',
    '- 開いたら中の e のマスへ walk（to=ポータルのマス、range=0）で入る。go ではなく walk（go は「ポータルは walk の的にして入る」と断る）。ポータルは溶岩の上のシートなので、'
      + '枠の輪（足が枠の上）から歩き込む。行に「エンドへ移った (100,49,0)」と出れば着いた。',
    '- エンドに入る前に、丸石か黒曜石を 3 個以上（できれば 64 以上）荷に持つ。着く足場（虚空の黒曜石 5×5）に竜の火の玉が落ちると、体の反射が足元へ 1 個積んで 1 段上がって避ける'
      + '（0.4 秒・被害 0、ラボ実測）。積む物が無いと雲で 4 秒ほどで死ぬ（台帳の cover_none:「足元に積めるブロックが無い。次: 黒曜石か丸石を手に入れる」）。',
  ].join('\n'),
  end: [
    '## エンド',
    // The lab's words are kept as they were (S1's measure); the section audit of 11/5 adds when to cross and where to.
    // e04b (11/9): the platform lay inside the island; 「虚空のことが多い」 made the model count an 89 m bridge and wait in the hole 30 min.
    '- 着くのは黒曜石の台（100,49,0）。台は世界ごとに、島の外の虚空に浮くことも、島の中に埋まることもある。'
      + '埋まっていれば周りと真上が端の石の閉じた穴で空が見えず、竜はあなたを撃てないので狙いの周回（phase 1）のまま降りない: 待たずに vertical（stairs）で上へ掘り上がり、地表から島の上を歩いて行く（地続きで橋は要らない）。'
      + '虚空なら足元に橋を置いて渡る（go の canPlace は足元の床だけで、壁は作らない。幅 1 の橋は押されると落ちるので、玉や敵が来る間は渡らない）。縁では sneak（歩いて落ちるのは防ぐが、押されるのは止めない）。落ちたら戻れない。'
      + '足場から島へは go to=島の上のマス canPlace=["cobblestone"] maxPlace=100 seconds=120（ラボで 30 ブロックを 30 秒・置 14・被害 0。竜は島の上に止めて測定）。',
    '- 渡るのは竜が遠い時（phase 2 で着陸へ向かう間など）。行き先は台から原点 (0,y,0) 側の主島の、観測済みの床と頭上の空間があるマス。',
    '- エンダーマンは目が合うと怒るため、足元か地平より下を見ると視線を避けられる。',
    '- エンダーマンの少ない足場なら、待つ間に目を合わせたり巻き込んで殴ったりする危険が減る。',
    '- 怒ったエンダーマンには、竜が遠い間に足元の水か内側の高さ 2 マスの天井の下へ入ると、攻撃を避ける足場になる。',
    '- 橋・島の縁・止まり木の窪みは、エンダーマンに押されると落下や竜の攻撃が重なる。',
    '- 島への橋（幅 1）の先端は、竜の玉が落ちる向きによっては、体の避けが「道なし」になる（実走）。先端で長居せず、玉が来る向きを見て渡り、足場の石を積める数（3 個以上）を持つ。',
    '- 息の雲が地面に残る間、go は雲の中を通る道を引かない。他に道が無いと「go 止まった dead_end: 道の先が竜の息の雲の中で、避けると道が無い（雲は約 30 秒で消える）」を返す。'
      + 'この文が出たら、雲が消える（観測の dragonBreath が空になる）まで高い足場で待つか、別の側から行く。雲を受けて反射が 1 段上がった後に同じ go をすぐ出し直すと、雲の中へ戻って傷を受ける。',
    '- 止まり木に竜が座っている間（phase 5〜7）に、表彰台から 5〜12m に立っていても被害は無かった（座った瞬間に頭の向く側の 5m だけ 3）。',
    '- 檻つきの結晶も壊す（竜の前に全部）。柱を登って格子ごしにそのまま殴る（格子は掘らない）ので、登る柱の上に居る間の危険（火の玉・息の雲・落下）は下の行の通り。',
    '- 鉄格子の檻つきのクリスタルの柱を登る時は、水の入ったバケツ（鉄 3）を hotbar（最初の 9 スロット）に持つ。体の落下止めは、エンドで手か hotbar に水バケツがあり、真下に固い床がある時に、落ちる途中で床へ水を置いて着水する（防具は落下を減らさない）。'
      + '測った範囲: 実走で水を置いて被害 0 だった最大は総落差 25m（実走 3 回、25・17・13m、すべて被害 0。最高点から地面までで、水は地面の約 4m 手前で置く）。ラボは垂直 10・25・90m を各 1 回、体力 20 での着水・回収を確認した（回数は各 1 回）。40m はラボの範囲内で、実走では未経験。'
      + 'pack の水バケツは落ちる間に出せないので、先に equip で手か hotbar へ出す。未確認: 虚空・未読地形・横の押し・敵との接触・火の玉や息の雲の最中。'
      + '水で止められなかった時（水を置けない・外れ。実績は実走・ラボとも 0 回）は、20 ブロックで被害 17、それ以上で死ぬ（ラボ。防具は落下を減らさない）。'
      + '計画的に降りる手は 3 つで、費用は live の「高所:」の行が並べる: (a) go に maxDrop を付けて飛び降りる（水バケツで着水。約 3 秒）、(b) vertical で掘って降りる（段数×1 段の秒数。黒曜石はダイヤのつるはしの使用 1 段 1 回）、(c) 待つ（その場で受けた被害の実績）。'
      + '飛び降りを最後の手とも、避ける手とも決めつけず、費用と今の危険（竜の位置・火の玉・息の雲・体力）で選ぶ。go の目録の maxDrop に「11 以上はエンドだけ」の書きが無く 10 までなら体は旧版で、飛び降りは使えない（(b)(c) だけ）。11 以上は体が条件を判定し、水バケツ・体力 18 以上・竜の火の玉や息の雲が届いていない、のどれかが欠けると降りずに欠けた条件を返す。'
      + '落ちないことを第一に、足元と両脇を積める物で囲い、柱の上に居る時間を短くする。囲いは落下と近接の敵への手で、息の雲は床に広がって壁を越えて当たるので囲っても防げない（19 回目の記録: 足元の四方を丸石で囲った中で雲を受け、体力 18 から 0）。雲の中では囲わず、雲の外へ go する。竜が周回している間の囲いも同じで、19 回目は同じ所に約 22 秒立ち止まり、囲いを置いた後の約 10〜13 秒を囲いの中で過ごして死亡した（19 回目の記録）。火の玉の雲は足元にも出る。',
    '- 柱の上は歩いて離れる道が無い。ラボ: 幅 1・30 ブロックの柱の上に、積める物も水バケツも持たずに居た体は 144 秒で死んだ（玉が 8 つ線を通り、最後の雲が柱の上に載って 1 秒ごとに 6 を 3 回）。'
      + 'ブロック 12 個と水バケツを持つ体は、玉を 3 つ落とされても 3 回積んで上がり（96→99）被害 0、2 × 153 秒の待ちも被害 0（積む度に 1 個減る）。'
      + '登る時は、積める物を 3 個以上残し、柱の上に居る時間を短くする（地面の約 2 倍、玉が来る）。島の地面でじっと立つ体は 2 × 150 秒で被害 0 だった。'
      + '柱と足場はエンドストーンか丸石で積み、黒曜石では積まない。下りる時は柱を掘るので、ダイヤのツルハシでもエンドストーンは 1 個約 0.6 秒、黒曜石は約 9.4 秒かかる'
      + '（実走: 黒曜石の柱の上で材料の黒曜石を掘り、黒曜石の柱を掘って下りて、柱の上に約 13 分居た）。黒曜石はベッドの手の台と爆風よけにだけ使い、足りない材料は地上のエンドストーンを掘って足す。'
      + '積む途中でエンドストーンと丸石が尽きたら、黒曜石で続けずにいったん柱を下り（エンドストーンの柱は速く掘れる）、地上でエンドストーンを 10 個以上掘ってから登り直す。',
    // The End's high, cut-off footholds (a bridge in the air or a pillar's top with the blocks gone): why not to dig, wait or cross on, and how to come down.
    '- 宙の橋・足場（柱の天辺、自分で置いた橋の先）の上で、自分が置いた床と足元の横（隣の黒曜石・柱の天辺を含む）を掘らない。掘った物は下の虚空か遠い地面へ落ちて拾えず、来た道も切れる'
      + '（実走: 材料の丸石を橋から掘って 4 個取り、掘った物は拾えず、来た橋が短くなって戻れなくなった）。材料が足りない時の材料は、地面に降りて end_stone を掘って作る。',
    '- 宙の足場・柱の天辺（自然の黒曜石の広い天辺を含む）で、歩いて降りる道が無い時は、待たずに降りる手を選ぶ。足場の行が出ない広い天辺でも、live の「高所:」の行が地面までの段数と 3 つの手の費用を出す: 足の真下の列が固い（柱の天辺）なら vertical down shaft（掘りながら降りる。足元が黒曜石で、ダイヤのつるはしの残りが段数に足りない時は使えない）、'
      + '水バケツが手か hotbar にあれば go に maxDrop を付けた飛び降り、真下が空気（橋・出っ張り）なら、空気の上の shaft は掘る物が無く落ちるだけなので、先に隣の固い列（柱の天辺。live の around の「歩ける」「床あり」）へ歩いて移ってから shaft。来た橋が短く竜が遠い時だけ、その橋を go で戻る'
      + '（戻る間は幅 1 の橋の上で竜に押される。降りられるなら降りる側）。live の足場の行の「落差 N」は、真下 N の所に固い地面があるという意味（「下は地面 y=…」がその高さ）。'
      + '虚空とは限らないので、落差の数字を「着地点が無い」と読まない。N が 4 以上なら落ちると傷になり、約 N−3 の被害で、防具は減らさない（20 を超えると体力 20 でも即死。水バケツで着水できた時だけ減る）。'
      + '水バケツを pack に持っていたら、先に equip で hotbar・手へ出す（自動の落下止めは手・hotbar の水だけを使う）。'
      + '待つ手は、敵に押されると落ちる足場・火の玉と息の雲が来る天辺では、live の「高所:」の行の受けた被害の実績と比べて選ぶ（実走: 黒曜石の天辺で約 13 分待つ手を重ね、息の雲の中で立ち止まったまま体力 20→0。雲の外へ歩いて出る道は無かった）。',
    '- 待つ手（wait・probe など動かない手）を走らせたまま、次の手を積まず text だけで返事を終えない。足場が危ない間は、待つ手をやめて降りる手を出すか、待つ手の後ろに降りる手を積む。',
    '- go の to は立つマス（足の高さ。床のブロックの 1 つ上）。島の上の行き先は、live の足場の行の「下は地面 y=…」や地図から読む「足元の地表の高さ」にする（床のブロックの高さを書くと足が床に埋まって dead_end になる）。'
      + 'end_stone を掘って進む道（地中の y）は遅い（1 個約 0.6 秒で、36m に約 3 分かかった）ので、歩ける地表の道を取る。'
      + '例外は、結晶の柱の根へ canDig=["end_stone"] で寄る時だけ。',
    '- 宙の足場から降りる・渡る手の書き方: vertical は canDig（掘ってよい物。降りるだけでも要る）と liquid が要る。'
      + '例: vertical dir=down shape=shaft toY=地面の高さ canDig=end_stone,cobblestone liquid=stop（liquid は stop・seal・seal_water。エンドでは stop）。'
      + 'どれかが欠けると act 全体が送られず、どの手も動かない。前の act が「送られていない」と live の先頭に出たら、足りない所だけ直して同じ手を出し直す（別の手に変えると、降りる手は動かないまま）。',
    '- live の「竜」「エンドクリスタル」「竜の息の雲」「火の玉」「止まり木」の行は体の観測そのもの。体が決めないのは、どこに立つか・いつ振るか・いつ逃げるか'
      + '（床の逃げ以外）・どのクリスタルを先に壊すか・ベッドを使うか。',
    '- 順番: 先にクリスタルを檻つきも含めて全部壊し（0 本）、その後で止まり木の竜をベッドで倒す。理由: 結晶が 1 本でも残ると、竜は 10 tick に 1 点（毎秒 2 点）回復する。本数に比例しないので、10 本でも 1 本でも同じ速さで、ベッド 1 座りの傷（最大 121）は次の座りまでに戻る（着陸の間隔 23〜48 秒で 46〜96 点）。'
      + '（実走: 結晶 10 本が残る中、ベッド 1 回で 200→173 にした竜が、飛び立って約 13 秒で 200 に戻った。ベッドは 8 個しか無いので、結晶が残る間は使わない）。結晶が減ると竜が早く座るのは補助で、残り数で順番を変えない。',
    '- 倒し方: 本命はベッドで倒す（結晶が 0 本になってから）。頭は座標を組まず、竜を倒す段に入ったら、json {"do":"bed_reserve"} の 1 手で体へ予約して任せる（使うベッドの数は count で 1〜10、予約を続ける秒数は seconds で 10〜150。書かなければ 5 個、120 秒。予約している間は同じ act が最大 seconds 秒続き、結果は最後に 1 回返る。反射で体が動いても、この予約だけの命令なら、反射が終わった後にその場で見張りを再開する（反射が続く・残りが 8 秒に満たない時は捨てられ、理由の文が返る）。取り消すのは、その act の命令の取り消し。反射で体が空いている間なら {"do":"bed_reserve","on":false} でもよい）。'
      + '予約のあと、体が竜の降りてくる窓（止まり木へ降りてくる残りの時間）を自分で見張り、窓が開いたら、撃つ時に立つマスへ歩く・遮蔽の黒曜石を置く・ベッドを置いて撃つ・離れる、までを続けて行う。頭の返事は待たない。'
      + '結果は予約の act の最後に返る。それまで体は予約に使われているので、頭は他の手を足さずに待つ。返った文の「撃った（何回起爆したか）」と「見送った（理由）」を読んで次を決める。「爆発を確かめられなかった」ならベッドは使われたかもしれないので持ち物を見て決め、「ベッドは 1 個も爆発しなかった」なら持ち物は減っていない。竜がまだ生きていてベッドがあれば、予約を出し直す。'
      + '理由: 21 回目は、竜が降りるまで残り約 5 秒の窓を見つけてから、頭が撃つ手を返すまでに 11 秒かかった。その手が立つ場所へ歩く途中で、体は降りてきた竜の首に打たれて落ち、死んだ。頭の返事は 4〜11 秒かかるので、数秒で閉じる窓の手は体に任せる。'
      + 'bedsite の返事に「新設黒曜石 6/12」のような分数が出ても、黒曜石が足りないという意味ではない。意味は「12 個持っている中の 6 個を新しく置く」で、置く数が持っている数以下なら足りている。footing が空なのは、足場の施工が要らないという意味。'
      + '体が予約を断った時だけ、次の旧の手（頭が座標を組む bed_burst）で行う。旧の手: 竜が降りてくる途中（live の竜の行が phase 2）にベッドを持っていれば、live に「ベッド連爆の機会」の行が出る。降りるのを待たず、いま先に mc_probe kind=bedsite target=#竜id を読む（待ち場にいるままでよい。bedsite は降りてくる途中（phase 2）の間しか読めず、降りてくる途中は標本で 14〜49 秒続いた。降りてからでは読めない）。ready なら '
      + '1 つの act に go（返った stand、つまり撃つ時に立つマスへ range=0.5）→ place（返った footing と screen、つまり足場と遮蔽の黒曜石のマス）→ bed_burst（count=5 seconds=50）→ 退避の go を並べる（go の range が大きいと stand の手前で止まり、体は stand から 1m を超えると landing_layout_unobserved で断る。これは「bedsite を読めていない」でなく「立つ所が遠い」の意味で、読み直さず go をやり直す。降りてくる途中（phase 2）で ready を読んだ降りなら、着陸の途中（phase 3） でも bed_burst は呼べる。bedsite は降りてくる途中（phase 2）の間だけ候補を返す。座ってからは current_phase2_required で、読み直しても無駄）。この 1 回の bed_burst は着地の後も座った竜へ撃ち続け、座りの被害の累積が 50 を超えて竜が飛び立てば自分で終わる（seconds は 50: 呼んだ後の降りる途中（phase 2）の残り＋着地 7〜10 秒＋座りの数秒）。座ってから新しく呼ぶことはできない。立つ場所は 2 つ: 待ち場は止まり木から 10〜14m（8m より近いと着地の前の息の雲で死んだ。probe を読む場所で、読むのに待つ必要は無い）、起爆に立つのは bedsite の stand（18 回目は止まり木から約 1.6m）。stand に着いた体は起爆の前に、息の雲・火の玉・竜の息（頭の先）・竜の頭と首・足元の火・黒曜石か岩盤でない足場・翼の下を毎回確かめ、危なければ起爆せず断る（landing_hazard・landing_fire_or_unloaded_neighbour・landing_footing_not_durable・landing_stand_in_dragon。翼の下は着陸中なら撃たずに待つ）。断られたら待ち場へ戻って次の降りを待つ。'
      + '次に、竜が座っていてベッドを持つ間は、live に「ベッドの手」の行が出る（座りの手動のベッド。place と use を自分で組むのは、この行がある時と連爆に間に合わなかった時だけ。bed_burst が座りへ撃ち続けている間は足さない）: 立つ所・先に置くブロック（黒曜石。無ければ行の言う代わり）・ベッドの足のマスと枕・見込みを体が測った候補なので、'
      + 'その行の go → place → place（ベッド）→ use を 1 つの act に並べて、そのまま行う（マスを自分で選び直さない）。use の後も同じ行が出ていれば、退かずにすぐもう 1 個使う（1 個ずつでは次の座りまでに回復で戻りやすい）。座っているのに行が無い時（ベッドが無い・置けるマスが無い）は、「窪みの足場」の行に剣の手が付いていれば、それで竜を打つ。飛んでいる間は待ち場で次の座りを待つ。'
      + '竜が飛んでいる間も live に「待ち場の候補（次の座りを待つ所…）」の行が出る（結晶が 1 本でも残る間は待たず、結晶を壊しに行く）。止まり木から 20m より遠い時と 8m より近い時（窪み・泉の上）は、その候補へ go して座りを待つ'
      + '（止まり木の上で待った体は、着地の前の息の雲が窪みに落ちて歩いて出る道が無く、体力 20→0 を約 5 秒で死んだ。実走）'
      + '（1 回の座りは約 27 秒、座ってから 60m 歩くと約 14 秒かかり、ベッドの手に間に合わない。台の 2 本は 60〜75m 先で待ち、座りを逃した）。',
    '- 結晶の残りの数え方: live の「残り N/10」は、壊れたと体が見ていない台座の数で、「まだ見ていない台座」はそこに結晶が立っているか壊れているかをまだ読んでいない。'
      + '「いま見えている結晶は 0 本」と出ていれば、登る柱も殴る的も今は無い（実走 17 回目: 2 本とも壊れていたが数えは 2 のまま、10 分、壊れた柱の根へ戻って待った）。台座の座標が行にあるので、島の地表の高さ（y=62〜66 付近。y=49 は到着の台の高さで縦穴の底）で近づけば、体が数え直す（距離は視距離次第で 16〜48m）。結晶があれば list に出て、無ければ残りが減り、0 になれば結晶の節は終わる。'
      + '確かめていない台座が残る間は、そこに結晶が立っていれば竜は毎秒 2 回復するので、ベッドの手は台座を全部確かめてから。',
    '- 弓か矢が無い時のクリスタル（実走で 1 本通った形）: 檻なしの低い柱の脇を vertical pillar up（canPlace）で登り、柱の上端より 1〜2 段下で止めて、attack target="end_crystal"（柱の黒曜石が爆発を遮る）。'
      + 'out_of_reach なら 1 段上げる、blast_unsafe なら間に 1 個置くか 1 段下げる。'
      + '壊したらすぐ vertical down で地面へ降りる。柱の上に残る時間は全部、玉と落下の危険になる。'
      + '（この登り始めの条件は、弓が無くて柱を登る時だけ。弓と矢があれば、竜が飛んでいても座っていても待たずに撃つ）'
      + '登り始めるのは、live の「竜」の行が止まり木に座っている時か、周回（phase 0）の途中で竜が自分から 30m 以上離れている時。周回の竜は柱の輪の近くを回るので 30〜60m にいることが多く、その間は柱の根で登る準備をして、30m 以上ならすぐ登る（実走: 周回の竜が 26〜56m の間「離れるまで待つ」で約 250 秒地面に居て、結晶は 1 本も減らなかった）。'
      + '「狙いを定めて火の玉（phase 1）」の間は竜があなたへ向かって飛んで来るので、距離が遠くても登らない。息の雲の中には居ない。'
      + 'phase 1 が終わるのは、竜が火の玉を 1 発撃った時だけ（時間切れも距離切れも無く、phase 1 のままでは止まり木へ降りない）。撃つ条件（バニラのソース）は、竜から 64m 未満・間にブロックが無く見通せる状態が累計 5 tick 以上・竜の向きが自分の方へ 10 度未満で、見通しが切れると数えは減る。向きが合うまで撃たれない事もある（実走 17 回目は phase 1 が 641 秒続き、その間 y=49 の縦穴で待っていた）。'
      + '20 秒たっても続くなら、火の玉の条件（見通し）がそろっていない。縦穴・壁の中・天井の下は間にブロックがあり見通しが通らない。phase 1 の竜は自分の高さ近くまで降りて来て、体に当たると大きく飛ばされる（上の 11/9 の実走。竜が遠い間も、体当たりは竜が通る瞬間に起きる）。'
      + '柱の上に居る間に竜が phase 1 になるか 30m 以内に来たら、結晶の前でもすぐ vertical down shaft で降りる（dig・walk の繰り返しは 1 段ずつ止まる）。結晶は竜から遠い側の柱から壊す'
      + '（実走: 竜が phase 1 で 49m 先の時に結晶の脇を登り始め、11m まで来た竜の体に当たって約 30 ブロック打ち上げられ、約 130 ブロック飛ばされて島の外の奈落へ落ちた）。'
      + '柱の材料は島の地面のエンドストーンを掘って、登る前にそろえる（柱の高さ＋3 個。ダイヤのツルハシでエンドストーン 1 個約 0.6 秒、黒曜石は約 9.4 秒）。'
      + '柱の上で自分の柱や結晶の柱の黒曜石を掘って材料にしない（実走: 結晶を 1 本壊した後、柱の上で黒曜石を約 13 分掘り続けて降りず、食料が尽き、火の玉と反射の跳ねで約 13 マス落ちて死んだ）。'
      + '1 本ごとに 降りる → 地面でエンドストーンを掘る → 次の低い柱へ歩く、を繰り返す。',
    '- 結晶を全部壊した後は、止まり木の竜を窪みの足場から剣で打つ形も使える（ベッドが尽きた時。結晶が残る間の剣は回復で戻るので使わない）。',
    '- 壊す順: 檻なしを矢か柱で先に（矢は檻なし用に取っておく。檻の格子に矢は当たる）、次に檻つきを柱を登って格子ごしにそのまま殴る。竜の体力が低くても結晶が残れば回復は続くので、結晶を先に 0 本にする。',
    '- ゲームの規則: 竜の頭への爆発の被害は'
      + ' 枕の中心から竜の頭の足元までの距離で決まる（0m で 71、1m で 61、2m で 51、3m で 43。壁などで爆発が遮られると、その割合だけ減る）。同じ竜への 2 発目は、前の当たりから 10 tick（0.5 秒）'
      + 'たたないと差分しか入らない。止まり木の間（phase 5〜7）の被害の累計が 50 を超えると、その一撃まで全部入って飛び立つ（1 回の座りで最大約 121）が、着地の途中（phase 3）にはこの上限が無い。'
      + 'クリスタルが残る間は、最寄りの 1 本から竜が 10 tick ごとに 1（+2 体力/秒）回復する。止まり木の竜を頭の下の窓（約 2.5 秒）で剣で打つ形は通らなかった（隔離ラボで撃破 0）。',
    '- 窪みの剣は、結晶が残る竜の体力 50 以下の仕上げにも使える形（頭の下の短い窓で打つ形とは別）。',
    '- 窪みの足場で倒した形（隔離ラボは結晶なしで 4 回中 4 回・死亡 0）: ①竜の向き（dragon.yaw）の横 10〜14m の開けた足場で、'
      + '竜から見える所に待つ（着地 phase 3 の約 3 秒後に決める）。②dragon.phase が 6（座って探す）になったら、live の窪みの足場（basin）の先頭へ go（range 0.5・seconds 12）。'
      + '③剣を持つ attack target=ender_dragon seconds=30 onFail="continue" の直後に、その座りの向きの横 10〜14m の待ち場への go を同じ act に並べられる。',
    '- attack は perch_over で止まり、onFail="continue" なら頭の次の判断を待たず後ろの go が動く。竜が飛び立った後に着くと attack は seconds いっぱい窪みで待つ（not_perched）: 途中で飛び立ったら replace で待ち場へ go。',
    '- 離陸の翼で窪みに残ると約 20 ブロック打ち上げられて落下死し、ポータルの近くの水は立ち位置を乱す。',
    '- 飛んでくる竜（体当たり phase 8・周回 phase 0・狙い phase 1）の体当たりと翼（バニラ 1.21.11 のソースを読んだ事実）: 体当たりが始まるのは止まり木で見回している間（phase 6）だけ。'
      + '止まり木から 20m 以内かつ高さ 10m 以内に人が居ない状態が 5 秒続き、150m 以内に人が居ると、飛び立つ瞬間のその人の位置を固定の目標に、秒速約 23m でまっすぐ向かい、目標を約 10m 通り過ぎて周回へ戻る（20m 以内に居れば息の攻撃になり、体当たりは来ない）。'
      + '翼は、竜の足元の 2m 下から 4m 上、翼の中心（竜の左右 4.5m）から水平 6m 以内の者を毎 tick 押す（水平は 4÷竜の中心からの距離 ブロック/tick、上向きは箱に居る tick ごとに +0.2 を足す）ので、箱に長く居るほど高く上がる。頭と首は 1 マス内に触れると被害 10。'
      + '竜の足元より 3.8m 以上低い所、4m 以上高い所、竜の進路の線から水平に 11〜13.5m 以上離れた所は、翼の箱の外。'
      + '実績（記録）: 止まり木から 20m より外（22.5m・38.4m）に居た 19 回目と 20 回目は、足元が体の 2〜3m 上を飛んで来た竜に押された。19 回目は y67 から y81.7 まで約 15m 上がって落下 12.0、20 回目は y65 から y103.9 まで上がって落下で死亡した。'
      + '待ち場の候補（止まり木から 10〜14m）は 20m 以内なので、体当たりの条件に入らない。体は飛んで来る竜の進路から横へ歩いて離れる反射を持つが、竜は秒速約 23m なので、見えてから着くまでの時間は短い。',
    '- クリスタル: shoot target="#id"（13〜64m、弓を 21 tick 引く。檻なしは 1 発で壊れた）。too_close・too_far は距離を変える。line_blocked は矢の道の固い物で、'
      + '檻の鉄格子は塞ぐ。文に塞ぐ所の座標が出るので、その格子だけ dig で取ってから撃つ（格子 2 つを消して 17.8m から 1 発で壊れた）。'
      + 'attack target="end_crystal" は 3m 以内の 1 撃で、爆発の見込みが体力に足りないと blast_unsafe（数字つき）。爆発圏は 12m: live の行の「壊すと爆発（体力 −N の見込み）」を見る。',
    '- 竜の頭: attack target="ender_dragon"（#id でも）は止まり木の間だけ頭の部位を打つ。歩かない（立ち位置は go）。待ちは剣 13 tick。止まりの code: not_perched・'
      + 'out_of_reach・perch_over（飛び立った）・time_up・target_lost。倒すと ok で「倒した」。live の行の「頭の箱まで N m（剣が届く）」は、サーバーが受ける届き'
      + '（目から頭の箱まで約 6m）より手前の 5m で体が振る印。止まり木の竜に shoot は効かない（perched_immune。これは竜へ撃つ矢の話で、結晶へ撃つ矢は竜がどこにいても当たる）。飛んでいる竜への shoot target="ender_dragon" は胴に当たり、傷は 1/4＋1（矢 1 本で約 3）で、結晶が残る間は +2 体力/秒で戻る。矢は結晶に使い、竜へ撃つのは、結晶を全部壊し終えた後の仕上げ（竜の体力が残り少ない時）だけ。'
      + 'fight は竜に使わない（普通の敵として追ってしまう）。'
      + 'attack ender_dragon は今の手持ちで打ち、体は剣を持ち直さない。壁抜けや水バケツを使った後に手が別の物のことがあるので、打つ前に equip で剣（か斧）を手に持つ。',
    '- クリスタルの撃てる位置: live に、矢の道が通る撃てる位置（13〜64m、最大 3）と、同じ位置から撃てる組が出る。そこへ go して shoot target="#id"。'
      + '檻つきは caged と blockedBy が出て、檻を取った後に撃てる位置も出る。',
    '- 檻つきの結晶の壊し方: 柱の脇へ walk → vertical pillar up（canDig ["none"]・canPlace）で足の高さが結晶と同じになるまで → attack target="end_crystal"（格子ごしにそのまま。格子の壁が爆風を遮るので損は 0〜1。dig はしない: 掘って覆わずに殴ると 7 回中 7 回死んだ）→ すぐ降りる（go の maxDrop か vertical down shaft）。'
      + '測った範囲: 柱を登って殴るのは檻なしで 2.5〜6.5 分（13 回目）、飛び降りは 16 回目に通った、格子ごしの殴りは隔離ラボで 8/8（1 本約 30 秒）・実走ではまだ。殴りが blast_unsafe で断られた時だけ、dig at=[格子 2 マス] collect=false → place block=obsidian で同じ 2 マスを覆い直してから attack。登る前に、その柱の上で降りる手（縦穴の段数・つるはしの残り・水バケツで着水する飛び降り）の費用を live の「高所:」の行で確かめる。',
    '- 止まり木の間は live に、窓の外で待つ位置 stage・頭の下 strike・離陸の後に退く位置 retreat と、窓まで何秒か（窓は約 2.5 秒）が出る。stage から strike までが短いほど窓に間に合う。'
      + '隔離ラボ 8 回では、待機位置が遠い（体の反対側で 40m 歩く）と止まり木 1 回の中に着けないことが多かった: 降りる前に竜の頭の向き（止まり木の向き）を見て、体を頭の側に置く。窓の外で頭の近くに入ると、床の反射が（息・玉の予告で）切る。',
    '- 数（隔離ラボ、剣の場合）: 頭への剣 1 回 7、首・翼・胴は 2.75。止まり木の間に与えた被害が最大体力の 1/4（50）を超えると竜は飛び立つ（バニラの規則）ので、1 回の降下で削れるのは約 50。'
      + '竜の体力 200 には 4 回以上の降下が要る（ベッドは着地の途中なら上限が無いので、この数に縛られない）。',
    '- 息の雲（紫の粒子）は半径 7m 以上として避け、雲の中で立ち止まらない。体の床の逃げは水平だけで、息の雲・火の玉・止まり木の竜の体から離れる。縁の外へ押されると落ちる: 縁から離れて戦う。'
      + '止まり木の周期（隔離ラボで測った）: 着陸の約 10 秒後に 見回し 1.2 秒（phase 6）→ 吠え 2.0 秒（phase 7）→ 息 10 秒（phase 5、雲は頭の 2.5m 先に息の間ずっと）'
      + '→ 見回し → 吠え → 息 → 飛び立ち（phase 4）。1 回の止まりは約 27 秒で、打てる窓は見回しと吠えの前半（約 2.5 秒）、1 回の止まりに 2 つ。息の間は頭の 7m 以内に入らない。',
    '- bedsite の ready と、モデル頭位置・遮蔽から式で求める被害は予測。実HP変化・同一actでの退避・撃破は別に確認する。',
    '- 竜が自然に着陸している途中（phase 3）の実走では、1 回の爆発で竜の体力が 200 から約 180.8 に減った（約 19 の減り）。この試行全体で自分の体力が一番低かったのは 8 だが、爆発だけのせいかは分かっていない。',
    '- この実走では、同じ降りの間の連続 2 発、同じ act での退避、竜を倒すところまでは確かめていない。以前の「約 38 の減り」は別の条件で隔離して測った値で、19 と 38 の差の理由は分かっていない。',
    '- ベッド: use at=[ベッドのマス]（竜への傷になるのは、竜の頭の箱が枕から 3m 以内の時だけ。16 回目の実走では use の 4 回中 3 回が頭の箱の 25〜45m 先で爆発して傷 0 だった）（ネザー・エンドだけ。寝ずに右クリックで爆発。エンドで使うのは、結果の文の「自分への被害」の見込みが 4 以下の時だけ: 虚空の縁では落下止めが効かず、傷が命取り）。結果の文に 爆発した・自分まで届いた・失った体力・竜の頭の箱まで・竜の体力の前後 が出る。'
      + '自分への被害が体力に足りないと blast_unsafe で断る。体は自分では使わない。隔離ラボ: 竜の頭の箱の 1.5 ブロック先（爆発の中心から 3m）に置いて使うと竜が約 38 減った（剣 5〜6 回分）。'
      + '自分は黒曜石の壁の後ろ（4.4m）で −0.2、壁なしの 5m で −16（文の「見込み」とは ±0.4）。竜の頭が回っている間（見回しの最初の約 5 秒）は置いたベッドが消える: 頭が止まってから置く。',
    '- エンドの食料（仮説。実測はこれから）: 竜の段で受けた傷 100〜150 の回復に、焼いた肉（cooked_beef など）12〜16 個の見込み。持ち込みは焼きステーキ 16 個を見込む。'
      + '24 本の記録で体が自分で食べたのは 12 回だけだった（待つ間の満腹度が 18〜19 で、体の食事反射が動かなかったため）。体の食事反射は、体力が満タンでなく満腹度が 20 未満で、'
      + '8m 内に敵対がおらず、竜の危険・飛ぶ火の玉（40m 内）が無い時に、焼いた食べ物を食べる（生肉・腐った肉は対象外）。act eat（item: cooked_beef）は今までどおり使える。',
    '- 島の中心 (0,y,0) から 40m 超へ押された時は、中心側の待ち場へ戻ると縁との距離を取れる。',
    '- エンドで死んだらリスポーンはベッドか最初の場所で、戻るのは開いたポータルから（座標は live の控え）。',
    '- 荷は戻れば拾える見込み（未確認）。虚空に落ちて死んだ時（最後の死の行の y が 0 より下で次元が the_end）は荷も落ちて消えるので、拾える物は無い（戻る前に剣を作り直す）。',
    '- 死んで戻っても、壊したクリスタルは戻らない見込み（未確認）。竜の体力は、結晶が残っていれば周回中に回復する（上の順番の行）。',
    '- 討伐の確認は体の記録（boss.verified）。体がこの竜に被害を与え、その後 60 秒以内に同じ竜が死に、同じ接続・同じタスクの時だけ true。再接続すると unknown のまま。'
      + '倒したと思っても自分で完了にせず、確認を待つ。',
  ].join('\n'),
});

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Rec : null;
const text = (value: unknown): string => Array.isArray(value) ? value.map(text).join(' ') : typeof value === 'string' ? value : '';

/**
 * The stages the decision needs, from the live state alone: the kinds of the plan's current node and the next ones (the body's `planFacts`, chapter 7: never
 * the words of `planNow` or the plan's next lines), the dimension, the structure she is in, what she carries, and what is near (a blaze, a spawner, a
 * fortress). Always at least one: the dimension's. A live state without `planFacts` picks no stage by a node.
 */
export function stagesFor(live: Rec): StageId[] {
  const body = rec(live.body) ?? {}, state = rec(body.state) ?? {};
  const dimension = String(state.dimension ?? '');
  const where = { kinds: nearKinds(factsIn(body)), inside: String(state.inside ?? ''), inventory: text(body.inventory),
    near: `${text(body.landmarks)} ${text(body.scan)} ${text(body.threats)}`, shortage: text(body.shortage) };
  const found = STAGE_IDS.filter(id => STAGE_WHEN[id](dimension, where));
  return found.length ? found : [dimension === 'the_nether' ? 'nether' : 'prep'];
}
interface Where { kinds: readonly PlanKind[]; inside: string; inventory: string; near: string; shortage: string }
const kindsOf = (...kinds: PlanKind[]): ReadonlySet<PlanKind> => new Set(kinds);
/** The kinds of node each stage's knowledge goes with (chapter 7, table 12). */
const STAGE_KINDS: Readonly<Record<StageId, ReadonlySet<PlanKind>>> = {
  prep: kindsOf('wood', 'stone_tools', 'food', 'bed', 'village', 'prep_descent', 'iron', 'iron_armor', 'diamond', 'obsidian', 'portal', 'chest'),
  nether: kindsOf('nether', 'fortress', 'portal'),
  blaze: kindsOf('blaze'),
  pearl: kindsOf('pearl'),
  stronghold: kindsOf('stronghold'),
  end: kindsOf('end', 'dragon'),
};
/** When each stage is needed: the dimension, the kinds of the plan's nodes, the structure she is in, what she carries and what is near. */
const STAGE_WHEN: Readonly<Record<StageId, (dimension: string, where: Where) => boolean>> = {
  prep: (dimension, where) => dimension === 'overworld' || hasKind(where.kinds, STAGE_KINDS.prep),
  nether: (dimension, where) => dimension === 'the_nether' || hasKind(where.kinds, STAGE_KINDS.nether) || /要塞|砦/u.test(where.inside),
  blaze: (_dimension, where) => hasKind(where.kinds, STAGE_KINDS.blaze) || /blaze|ブレイズ/u.test(where.near),
  // The pearl was short at a node of another kind (the stronghold's) and the road to it was in no text she read; a lack that names the pearl brings it in, whatever the node.
  pearl: (_dimension, where) => hasKind(where.kinds, STAGE_KINDS.pearl) || /ender_pearl/u.test(where.inventory) || /enderman/u.test(where.near) || /パール|ender_pearl/u.test(where.shortage),
  stronghold: (_dimension, where) => hasKind(where.kinds, STAGE_KINDS.stronghold) || /ストロングホールド|エンドポータル/u.test(`${where.inside} ${where.near}`)
    || /ender_eye/u.test(where.inventory),
  end: (dimension, where) => dimension === 'the_end' || hasKind(where.kinds, STAGE_KINDS.end),
};

/**
 * The knowledge of the stage(s) a plan node of this kind is in (the dimension's own when no stage holds the kind), for the plan made again. The death-avoiding
 * rule (`SAFETY_FIRST`) is in the decision's instructions once and no longer in each stage; the plan made again has no such instructions, so it is added here once.
 */
export function stageTextsForKind(kind: PlanKind, dimension: string): string {
  const ids = STAGE_IDS.filter(id => STAGE_KINDS[id].has(kind));
  const own: StageId = dimension === 'the_nether' ? 'nether' : dimension === 'the_end' ? 'end' : 'prep';
  return [...(ids.length ? ids : [own]).map(id => V2_STAGES[id]), `## 死の扱い（どの場面でも）\n${SAFETY_FIRST}`].join('\n\n');
}

/** The message before the live state: the stages' knowledge, headed by which stages (null when there is no live body to pick from). */
export function stageKnowledge(live: Rec): string | null {
  if (!rec(live.body)) return null;
  const ids = stagesFor(live);
  const request = factsIn(rec(live.body))?.request === true;
  return `（この場面の知識: ${ids.join('・')}）\n${ids.map(id => stageText(id, ids, request)).join('\n\n')}`;
}
