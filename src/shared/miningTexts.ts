import type { Lang } from "./language";

/**
 * Everything the mining page says, in both languages.
 *
 * One bundle a language, both of the same shape, so a phrase that is added to
 * one and forgotten in the other does not compile. Numbers are formatted
 * inside the bundle because the two languages group and count differently -
 * `1,234개` against `1,234 rocks`.
 */
export interface MiningTexts {
  canvas: string;
  openPanel: string;
  closePanel: string;
  rocksBadge(count: number): string;
  title: string;
  intro: [string, string];
  plainRocks: string;
  shards: string;
  /** What follows a bare number in the balance, where the language wants one. */
  pieces: string;
  gatheredSoFar(count: number): string;

  holdTitle: string;
  holdFirst: string;
  holdLevel(level: number, most: number, seconds: number): string;
  holdTop(seconds: number): string;
  holdShorten(cost: number, seconds: number): string;
  holdBuy(cost: number): string;
  holdReady: string;
  holdFirstHint: string;

  areaTitle: string;
  areaFirst: string;
  areaLevel(level: number, most: number, limit: number): string;
  areaTop(limit: number): string;
  areaRaise(cost: number, limit: number): string;
  areaBuy(cost: number): string;
  areaReady: string;
  areaFirstHint: string;

  shortfall(missing: number): string;
  shardShortfall(missing: number): string;

  sweepTitle: string;
  sweepTag(cost: number, radius: number): string;
  sweepGo: string;

  mapButton: string;
  regionsBadge(count: number): string;
  rankingButton: string;
  rankBadge(country: string, rank: number): string;
  noCountry: string;
  collectionButton: string;

  effects: string;
  sound(on: boolean): string;
  vibration(on: boolean): string;
  language: string;

  locating: string;
  regionUnlock(have: number, cost: number): string;
  nearbyRocks(count: number): string;

  claimFailed: string;
  offline: string;
  pilesLabel: string;
  pile: string;
  remaining(left: string): string;
  pileAppeared: string;

  helpDesktop: [string, string, string, string];
  helpMobile: [string, string, string, string];
  preparing: string;
  gain(count: number): string;
  firstFind(what: string): string;

  storageError: string;
  reliefError: string;
  sceneError: string;

  catalogEyebrow: string;
  catalogTitle: string;
  catalogClose: string;
  catalogMaterials(count: number): string;
  catalogShards(count: number): string;
  catalogLifetime(count: number): string;
  catalogFound(found: number, all: number): string;
  catalogProgressLabel: string;
  catalogNote: string;
  catalogFooter: string;
  undiscovered: string;
  heldCount(count: number): string;
  notFoundYet: string;

  mapEyebrow: string;
  mapTitle: string;
  mapClose: string;
  mapGlobe: string;
  mapFailed: string;
  mapRelief: string;
  mapWorked(count: number, all: number): string;
  mapNamed(count: number): string;
  mapNote(cost: number): string;
  mapEmpty: string;
  mapNearest(percent: number): string;
  setsTitle: string;
  setsNote: string;
  setReward(rarity: string): string;
  setWhole: string;
  setLeft(missing: number): string;
  detectorAlways: string;
  detectorCount(rare: number, hero: number, legendary: number): string;
  detectorNone: string;
  mapPull: string;
  flagMark: string;
  itemsReady(count: number): string;
  mapFlags(count: number, most: number): string;
  mapFlagsNote(cost: number): string;
  mapTravel: string;
  mapTravelShort(missing: number): string;
  mapNoFlags: string;
  mapHere: string;
  regionCount(count: number): string;

  countryEyebrow: string;
  countryAsk: string;
  countryChange: string;
  countryAskNote: string;
  countryChangeNote(country: string): string;
  countrySearch: string;
  countryList: string;
  countryEmpty: string;
  countryFailed: string;
  countryClose: string;

  boardEyebrow: string;
  boardTitle: string;
  boardClose: string;
  myCountry: string;
  myRank: string;
  rankOf(rank: number): string;
  boardStalled: string;
  boardEmpty: string;
  miners(count: number): string;
  players(count: number): string;
  points(count: number): string;
  boardNote(rare: number, hero: number, legendary: number): string;
  changeCountry: string;

  season(date: string): string;
  seasonLeft(days: number, hours: number, minutes: number): string;
  seasonNote: string;
  wins(count: number): string;
  lastSeason(date: string): string;
  lastSeasonEmpty: string;
  seasonWinner(country: string, score: number): string;

  itemsTitle: string;
  itemsNote: string;
  itemCost(cost: number): string;
  detector: string;
  detectorAbout: string;
  ticket: string;
  ticketAbout: string;
  boost: string;
  boostAbout: string;
  refill: string;
  refillAbout: string;
  flag: string;
  flagAbout: string;
  itemLeft(text: string): string;
  flagHere: string;
  flagCount(count: number, most: number): string;
  nothingToRefill: string;

  legendaryFound(what: string): string;
  legendaryScore(points: number): string;
  recentFinds: string;
  noFinds: string;
  ago(minutes: number): string;
}

const ko = (value: number) => value.toLocaleString("ko-KR");
const en = (value: number) => value.toLocaleString("en-US");
/** `1 rock` but `2 rocks`, without a plural rule engine. */
const many = (count: number, one: string, more = `${one}s`) => `${en(count)} ${count === 1 ? one : more}`;

const KO: MiningTexts = {
  canvas: "마우스로 탐색하는 달 채집 화면",
  openPanel: "채집 패널 열기",
  closePanel: "패널 접기",
  rocksBadge: count => `돌멩이 ${ko(count)}개`,
  title: "달의 작은 수집가",
  intro: ["마음 가는 곳을 둘러보고,", "발견한 돌멩이를 모아 보세요."],
  plainRocks: "일반 돌멩이",
  shards: "표본 조각",
  pieces: "개",
  gatheredSoFar: count => `지금까지 ${ko(count)}개 수집`,

  holdTitle: "연속 채집",
  holdFirst: "첫 번째 도구",
  holdLevel: (level, most, seconds) => `Lv.${level} / ${most} · ${seconds}초`,
  holdTop: seconds => `최고 단계 · ${seconds}초`,
  holdShorten: (cost, seconds) => `돌멩이 ${ko(cost)}개로 ${seconds}초로 단축`,
  holdBuy: cost => `돌멩이 ${ko(cost)}개로 업그레이드`,
  holdReady: "바로 올릴 수 있어요.",
  holdFirstHint: "준비됐어요. 연속 채집을 시작해 보세요.",

  areaTitle: "범위 채집",
  areaFirst: "한 번에 더 넓게",
  areaLevel: (level, most, limit) => `Lv.${level} / ${most} · 최대 ${limit}개`,
  areaTop: limit => `최고 단계 · 최대 ${limit}개`,
  areaRaise: (cost, limit) => `돌멩이 ${ko(cost)}개로 최대 ${limit}개`,
  areaBuy: cost => `돌멩이 ${ko(cost)}개로 업그레이드`,
  areaReady: "바로 올릴 수 있어요.",
  areaFirstHint: "범위 채집을 해금할 수 있어요.",

  shortfall: missing => `${ko(missing)}개 더 모으면 열려요`,
  shardShortfall: missing => `조각 ${ko(missing)}개 더 모으면 열려요`,

  sweepTitle: "광역 수집",
  sweepTag: (cost, radius) => `조각 ${ko(cost)}개 · 반경 ${radius}단위`,
  sweepGo: "화면 가운데를 한 번에 수집",

  mapButton: "달 지도",
  regionsBadge: count => `${ko(count)}구역`,
  rankingButton: "국가 랭킹",
  rankBadge: (country, rank) => `${country} ${rank > 0 ? `${rank}위` : "-"}`,
  noCountry: "국가 미정",
  collectionButton: "수집품",

  effects: "채집 효과 설정",
  sound: on => `소리 ${on ? "켜짐" : "꺼짐"}`,
  vibration: on => `진동 ${on ? "켜짐" : "꺼짐"}`,
  language: "언어",

  locating: "위치 확인 중",
  regionUnlock: (have, cost) => `지역 이름 해금 ${have}/${cost}`,
  nearbyRocks: count => `주변 돌멩이 ${ko(count)}개`,

  claimFailed: "희귀 획득에 실패하였습니다",
  offline: "서버와 연결이 끊겼어요. 다시 이어질 때까지 희귀 이상 표본은 획득되지 않아요.",
  pilesLabel: "출현한 희귀 무더기",
  pile: "희귀 무더기",
  remaining: left => `${left} 남음`,
  pileAppeared: "희귀 돌멩이 무더기 출현",

  helpDesktop: ["돌멩이 5번 클릭 · 채집", "빈 땅 드래그 · 이동", "우클릭 드래그 · 회전", "휠 · 확대 / 축소"],
  helpMobile: ["돌멩이 5번 터치 · 채집", "한 손가락 드래그 · 이동", "두 손가락 드래그 · 회전", "핀치 · 확대 / 축소"],
  preparing: "달 표면을 준비하고 있어요…",
  gain: count => `표본 +${ko(count)}`,
  firstFind: what => `첫 발견 · ${what}`,

  storageError: "저장 공간을 사용할 수 없어 이번 수집은 새로고침 후 유지되지 않을 수 있어요.",
  reliefError: "지형 높이를 불러오지 못했어요. 새로고침해 다시 시도해 주세요.",
  sceneError: "3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.",

  catalogEyebrow: "달에서 발견한 작은 이야기",
  catalogTitle: "수집품",
  catalogClose: "수집품 닫기",
  catalogMaterials: count => `사용 가능한 일반 돌멩이 ${ko(count)}개`,
  catalogShards: count => `표본 조각 ${ko(count)}개`,
  catalogLifetime: count => `총 채집 ${ko(count)}개`,
  catalogFound: (found, all) => `발견한 표본 ${found} / ${all}`,
  catalogProgressLabel: "도감 완성도",
  catalogNote: "재료와 표본을 한곳에서 확인해요. 아래 개수는 누적 발견 기록이며, 재료를 사용해도 유지돼요.",
  catalogFooter: "일반 표본은 업그레이드 재료가 되고, 희귀 이상 표본은 광역 수집에 쓰는 조각이 돼요. 외형과 배치는 실제 분포를 재현한 것이 아닌 게임 표현입니다.",
  undiscovered: "미발견 표본",
  heldCount: count => `누적 ${ko(count)}개`,
  notFoundYet: "아직 발견하지 못했어요",

  mapEyebrow: "내가 지나온 자리",
  mapTitle: "달 지도",
  mapClose: "달 지도 닫기",
  mapGlobe: "채집한 구역이 밝게 칠해진 달",
  mapFailed: "지도를 그리지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.",
  mapRelief: "지형을 불러오는 중이라 매끈한 공으로 보여요.",
  mapWorked: (count, all) => `밟아 본 구역 ${ko(count)} / ${ko(all)}`,
  mapNamed: count => `이름 연 구역 ${ko(count)}`,
  mapNote: cost => `구역마다 돌 ${cost}개를 캐면 이름이 열려요. 많이 캔 자리일수록 밝게 빛납니다.`,
  mapEmpty: "아직 이름을 연 구역이 없어요.",
  mapNearest: percent => `가장 가까운 구역이 ${percent}% 왔어요.`,
  setsTitle: "등급 완성 보상",
  setsNote: "한 등급의 네 종류를 모두 발견하면 영구 보상이 열립니다. 조각으로 바꿔도 발견 기록은 남습니다.",
  setReward: rarity => ({
    일반: "한 번에 캐는 돌 +1개",
    희귀: "희귀 이상 1개당 조각 +1",
    영웅: "누르는 시간 10% 단축",
    전설: "탐지기 상시 적용",
  } as Record<string, string>)[rarity] ?? "",
  setWhole: "열림",
  setLeft: missing => `${ko(missing)}종 남음`,
  detectorAlways: "도감 전설 완성 보상으로 상시 켜져 있어요.",
  detectorCount: (rare, hero, legendary) =>
    `이 구역에 희귀 ${ko(rare)} · 영웅 ${ko(hero)} · 전설 ${ko(legendary)}`,
  detectorNone: "이 구역에 희귀 이상이 남아 있지 않아요.",
  mapPull: "뽑기",
  flagMark: "깃발",
  itemsReady: count => `쓸 수 있는 소모품 ${ko(count)}가지`,
  mapFlags: (count, most) => `세운 깃발 ${count} / ${most}`,
  mapFlagsNote: cost => `깃발은 채집 화면에 깃대로 서 있습니다. 아래 목록의 이동을 누르면 그 구역으로 가고, 한 번에 돌 ${cost}개가 듭니다.`,
  mapTravel: "이동",
  mapTravelShort: missing => `돌 ${ko(missing)} 부족`,
  mapNoFlags: "아직 세운 깃발이 없어요. 채집 패널의 소모품에서 세울 수 있습니다.",
  mapHere: "여기",
  regionCount: count => `${ko(count)}개`,

  countryEyebrow: "달의 자원은 국가끼리 경쟁합니다",
  countryAsk: "어느 국가로 채굴할까요?",
  countryChange: "국가 변경",
  countryAskNote: "희귀 이상 표본을 캘 때마다 고른 국가의 점수가 올라갑니다. 나중에 바꿀 수 있어요.",
  countryChangeNote: country => `지금은 ${country}입니다. 바꿔도 이미 올린 점수는 그 국가에 남습니다.`,
  countrySearch: "국가 검색 (한국어 · English · KR)",
  countryList: "국가 목록",
  countryEmpty: "찾는 국가가 없어요.",
  countryFailed: "서버에 전하지 못했어요. 잠시 뒤 다시 골라 주세요.",
  countryClose: "국가 선택 닫기",

  boardEyebrow: "희귀 이상 표본으로 겨룹니다",
  boardTitle: "국가 랭킹",
  boardClose: "국가 랭킹 닫기",
  myCountry: "내 국가",
  myRank: "순위",
  rankOf: rank => (rank > 0 ? `${rank}위` : "-"),
  boardStalled: "서버와 연결이 끊겨 순위가 멈춰 있어요.",
  boardEmpty: "아직 아무도 점수를 올리지 않았어요.",
  miners: count => `지금 ${ko(count)}명`,
  players: count => `참가 ${ko(count)}명`,
  points: count => `${ko(count)}점`,
  boardNote: (rare, hero, legendary) =>
    `희귀 ${rare}점 · 영웅 ${hero}점 · 전설 ${legendary}점. 먼저 캔 사람의 국가에만 들어갑니다.`,
  changeCountry: "국가 변경",

  season: date => `${date} 주`,
  seasonLeft: (days, hours, minutes) =>
    days > 0 ? `${days}일 ${hours}시간 남음` : hours > 0 ? `${hours}시간 ${minutes}분 남음` : `${minutes}분 남음`,
  seasonNote: "점수는 매주 월요일 0시(KST)에 0으로 돌아갑니다. 우승 횟수는 남습니다.",
  wins: count => `우승 ${ko(count)}회`,
  lastSeason: date => `지난 시즌 · ${date} 주`,
  lastSeasonEmpty: "아직 끝난 시즌이 없어요.",
  seasonWinner: (country, score) => `${country} ${ko(score)}점`,

  itemsTitle: "소모품",
  itemsNote: "업그레이드를 다 올린 뒤에도 일반 돌을 쓸 수 있는 곳이에요.",
  itemCost: cost => `돌멩이 ${ko(cost)}개`,
  detector: "탐지기",
  detectorAbout: "3분 동안 화면의 희귀 이상 돌이 환하게 빛나요.",
  ticket: "광역 수집 1회권",
  ticketAbout: "조각 대신 돌멩이로 광역 수집을 한 번 써요.",
  boost: "채집 가속",
  boostAbout: "5분 동안 누르는 시간이 절반이 돼요.",
  refill: "지역 재생",
  refillAbout: "이 구역에서 캔 일반 돌이 지금 다시 서요(희귀 이상은 그대로).",
  flag: "구역 깃발",
  flagAbout: "이 구역에 깃발을 세워 달 지도에 남겨요.",
  itemLeft: text => `${text} 남음`,
  flagHere: "이미 깃발이 있어요",
  flagCount: (count, most) => `깃발 ${ko(count)} / ${ko(most)}`,
  nothingToRefill: "다시 세울 돌이 없어요",

  legendaryFound: what => `전설 발견 · ${what}`,
  legendaryScore: points => `국가에 ${ko(points)}점`,
  recentFinds: "최근 전설 발견",
  noFinds: "아직 전설이 나온 적 없어요.",
  ago: minutes => minutes < 1 ? "방금"
    : minutes < 60 ? `${ko(minutes)}분 전`
    : minutes < 24 * 60 ? `${ko(Math.floor(minutes / 60))}시간 전`
    : `${ko(Math.floor(minutes / (24 * 60)))}일 전`,
};

const EN: MiningTexts = {
  canvas: "The lunar mining view, explored with the mouse",
  openPanel: "Open the mining panel",
  closePanel: "Fold the panel",
  rocksBadge: count => many(count, "rock"),
  title: "The Moon's Little Collector",
  intro: ["Wander wherever you please,", "and gather the rocks you find."],
  plainRocks: "Plain rocks",
  shards: "Specimen shards",
  pieces: "",
  gatheredSoFar: count => `${en(count)} gathered so far`,

  holdTitle: "Hold mining",
  holdFirst: "Your first tool",
  holdLevel: (level, most, seconds) => `Lv.${level} / ${most} · ${seconds}s`,
  holdTop: seconds => `Top level · ${seconds}s`,
  holdShorten: (cost, seconds) => `${many(cost, "rock")} to cut it to ${seconds}s`,
  holdBuy: cost => `Upgrade for ${many(cost, "rock")}`,
  holdReady: "You can raise it right now.",
  holdFirstHint: "Ready. Try holding on a rock.",

  areaTitle: "Area mining",
  areaFirst: "Wider in one press",
  areaLevel: (level, most, limit) => `Lv.${level} / ${most} · up to ${limit}`,
  areaTop: limit => `Top level · up to ${limit}`,
  areaRaise: (cost, limit) => `${many(cost, "rock")} for up to ${limit}`,
  areaBuy: cost => `Upgrade for ${many(cost, "rock")}`,
  areaReady: "You can raise it right now.",
  areaFirstHint: "Area mining is ready to unlock.",

  shortfall: missing => `${en(missing)} more to unlock`,
  shardShortfall: missing => `${many(missing, "shard")} more to unlock`,

  sweepTitle: "Wide sweep",
  sweepTag: (cost, radius) => `${many(cost, "shard")} · radius ${radius}`,
  sweepGo: "Sweep the middle of the screen",

  mapButton: "Moon map",
  regionsBadge: count => many(count, "region"),
  rankingButton: "Country ranking",
  rankBadge: (country, rank) => `${country} ${rank > 0 ? `#${rank}` : "-"}`,
  noCountry: "No country yet",
  collectionButton: "Collection",

  effects: "Mining feedback",
  sound: on => `Sound ${on ? "on" : "off"}`,
  vibration: on => `Vibration ${on ? "on" : "off"}`,
  language: "Language",

  locating: "Finding you…",
  regionUnlock: (have, cost) => `Region name ${have}/${cost}`,
  nearbyRocks: count => `${many(count, "rock")} nearby`,

  claimFailed: "That rare specimen went to somebody else",
  offline: "The server is out of reach. Rare and above cannot be claimed until it answers again.",
  pilesLabel: "Rare piles standing now",
  pile: "Rare pile",
  remaining: left => `${left} left`,
  pileAppeared: "A pile of rare rocks has appeared",

  helpDesktop: ["Click a rock 5× · mine", "Drag bare ground · move", "Right-drag · turn", "Wheel · zoom"],
  helpMobile: ["Tap a rock 5× · mine", "One finger · move", "Two fingers · turn", "Pinch · zoom"],
  preparing: "Laying out the lunar surface…",
  gain: count => `Specimens +${en(count)}`,
  firstFind: what => `First find · ${what}`,

  storageError: "Storage is unavailable, so this session may not survive a refresh.",
  reliefError: "The terrain heights could not be loaded. Refresh and try again.",
  sceneError: "The 3D view could not start. Check your browser's hardware acceleration.",

  catalogEyebrow: "Small stories found on the Moon",
  catalogTitle: "Collection",
  catalogClose: "Close the collection",
  catalogMaterials: count => `${many(count, "plain rock")} to spend`,
  catalogShards: count => `${many(count, "shard")}`,
  catalogLifetime: count => `${en(count)} gathered in all`,
  catalogFound: (found, all) => `Specimens found ${found} / ${all}`,
  catalogProgressLabel: "Collection progress",
  catalogNote: "Materials and specimens in one place. The counts below are what you have ever found, and spending materials does not lower them.",
  catalogFooter: "Common specimens are upgrade material; rare and above become the shards a wide sweep spends. The shapes and the scattering are play, not a reproduction of the real distribution.",
  undiscovered: "Not yet found",
  heldCount: count => `${en(count)} in all`,
  notFoundYet: "You have not found this one yet",

  mapEyebrow: "The ground you have walked",
  mapTitle: "Moon map",
  mapClose: "Close the moon map",
  mapGlobe: "The Moon, with mined regions painted bright",
  mapFailed: "The map could not be drawn. Check your browser's hardware acceleration.",
  mapRelief: "The terrain is still loading, so the ball looks smooth.",
  mapWorked: (count, all) => `Regions walked ${en(count)} / ${en(all)}`,
  mapNamed: count => `Regions named ${en(count)}`,
  mapNote: cost => `Mine ${cost} rocks in a region to open its name. The more you take, the brighter it glows.`,
  mapEmpty: "No region has opened its name yet.",
  mapNearest: percent => `The nearest region is ${percent}% of the way there.`,
  setsTitle: "Grade set rewards",
  setsNote: "Find all four kinds of a grade to open a reward for good. Turning a specimen into shards keeps the record.",
  setReward: rarity => ({
    Common: "+1 rock to a press",
    Rare: "+1 shard from every prized rock",
    Hero: "Presses 10% shorter",
    Legendary: "Detector always lit",
  } as Record<string, string>)[rarity] ?? "",
  setWhole: "Open",
  setLeft: missing => `${en(missing)} to go`,
  detectorAlways: "Always lit, from the whole legendary row.",
  detectorCount: (rare, hero, legendary) =>
    `Here: ${en(rare)} rare · ${en(hero)} hero · ${en(legendary)} legendary`,
  detectorNone: "Nothing prized is left standing here.",
  mapPull: "Pull",
  flagMark: "Flag",
  itemsReady: count => `${en(count)} item${count === 1 ? "" : "s"} you can buy`,
  mapFlags: (count, most) => `Flags planted ${count} / ${most}`,
  mapFlagsNote: cost => `A flag stands as a pole where you mine. Travel from the list below to stand there again, for ${cost} rocks a jump.`,
  mapTravel: "Travel",
  mapTravelShort: missing => `${en(missing)} rocks short`,
  mapNoFlags: "No flag planted yet. You can plant one from the items in the mining panel.",
  mapHere: "Here",
  regionCount: count => en(count),

  countryEyebrow: "The Moon's rare rocks are a contest between countries",
  countryAsk: "Which country do you mine for?",
  countryChange: "Change country",
  countryAskNote: "Every rare specimen you claim scores for the country you pick. You can change it later.",
  countryChangeNote: country => `You mine for ${country}. Changing it leaves the points you have earned where they are.`,
  countrySearch: "Search countries (English · 한국어 · KR)",
  countryList: "Countries",
  countryEmpty: "No country matches that.",
  countryFailed: "The server did not take it. Please pick again in a moment.",
  countryClose: "Close the country picker",

  boardEyebrow: "Scored on rare specimens and above",
  boardTitle: "Country ranking",
  boardClose: "Close the ranking",
  myCountry: "My country",
  myRank: "Rank",
  rankOf: rank => (rank > 0 ? `#${rank}` : "-"),
  boardStalled: "The server is out of reach, so the ranking is standing still.",
  boardEmpty: "Nobody has scored yet.",
  miners: count => `${en(count)} mining now`,
  players: count => `${many(count, "player")}`,
  points: count => `${en(count)} pts`,
  boardNote: (rare, hero, legendary) =>
    `Rare ${rare} · Hero ${hero} · Legendary ${legendary} points, to whoever gets there first.`,
  changeCountry: "Change country",

  season: date => `Week of ${date}`,
  seasonLeft: (days, hours, minutes) =>
    days > 0 ? `${days}d ${hours}h left` : hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`,
  seasonNote: "Scores go back to zero every Monday at 00:00 KST. Win counts stay.",
  wins: count => (count === 1 ? "1 win" : `${en(count)} wins`),
  lastSeason: date => `Last season · week of ${date}`,
  lastSeasonEmpty: "No season has finished yet.",
  seasonWinner: (country, score) => `${country} ${en(score)} pts`,

  itemsTitle: "Items",
  itemsNote: "Where plain rocks go once both ladders are bought.",
  itemCost: cost => `${many(cost, "rock")}`,
  detector: "Detector",
  detectorAbout: "Rare rocks and above blaze for three minutes.",
  ticket: "Sweep ticket",
  ticketAbout: "One wide sweep, paid in rocks instead of shards.",
  boost: "Mining boost",
  boostAbout: "A press takes half as long, for five minutes.",
  refill: "Region refill",
  refillAbout: "The plain rocks you took here stand up again (rare ones stay gone).",
  flag: "Region flag",
  flagAbout: "Plant a flag here and it stays on the moon map.",
  itemLeft: text => `${text} left`,
  flagHere: "Already flagged",
  flagCount: (count, most) => `Flags ${en(count)} / ${en(most)}`,
  nothingToRefill: "Nothing to stand up",

  legendaryFound: what => `Legendary find · ${what}`,
  legendaryScore: points => `${en(points)} points to your country`,
  recentFinds: "Recent legendary finds",
  noFinds: "No legendary rock has been found yet.",
  ago: minutes => minutes < 1 ? "just now"
    : minutes < 60 ? `${en(minutes)}m ago`
    : minutes < 24 * 60 ? `${en(Math.floor(minutes / 60))}h ago`
    : `${en(Math.floor(minutes / (24 * 60)))}d ago`,
};

/** What the page says, in the language it is speaking. */
export function miningTexts(lang: Lang): MiningTexts {
  return lang === "en" ? EN : KO;
}
