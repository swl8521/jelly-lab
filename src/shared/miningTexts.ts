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
  /** What follows a bare number in the balance, where the language wants one. */
  pieces: string;
  gatheredSoFar(count: number): string;

  /** "분석 슬롯 (Lv.5)": the level reads as part of the name, not a line above it. */
  levelTitle(title: string, level: number): string;
  shortfall(missing: number): string;


  mapButton: string;
  regionsBadge(count: number): string;
  rankingButton: string;
  rankBadge(country: string, rank: number): string;
  noCountry: string;
  collectionButton: string;

  effects: string;
  sound(on: boolean): string;
  vibration(on: boolean): string;
  music(on: boolean): string;
  language: string;

  locating: string;
  regionUnlock(have: number, cost: number): string;
  /** The compass, and the four points written on its dial. */
  compass: string;
  compassPoints: { north: string; east: string; south: string; west: string };

  /**
   * The Moon's creatures: what each kind is called in the game, what the real
   * crawler is called, and what it actually does.
   *
   * The two are kept apart on purpose. The reading a player opens says plainly
   * which lines are measured - when the robot last called, how often it has -
   * and which are the game's own invention, which is everything about energy
   * and sleep.
   */
  creature: {
    title: string;
    none: string;
    count(alive: number): string;
    listPlace(coords: string): string;
    /** The notice when one is born, while it is still news. */
    hatched(name: string): string;
    born: string;
    signal: string;
    requests: string;
    level: string;
    energy: string;
    stage: string;
    place: string;
    intro(name: string): string;
    note: string;
    verified: string;
    claimed: string;
    unknown: string;
    close: string;
    watch: string;
    ago(millis: number): string;
    names: Record<string, string>;
    crawlers: Record<string, string>;
    about: Record<string, string>;
    stages: Record<string, string>;
  };

  /**
   * The Moon's ecosystem board: what is living now, and what has happened.
   *
   * The same line the reading draws: the counts and the history are measured,
   * the energy and the sleep are the game's own.
   */
  ecosystem: {
    eyebrow: string;
    title: string;
    close: string;
    open: string;
    alive: string;
    awake: string;
    asleep: string;
    visited: string;
    requests: string;
    kinds: string;
    kindLine(now: number, ever: number): string;
    history: string;
    historyNone: string;
    note: string;
    born(name: string): string;
    grew(name: string, level: number): string;
    woke(name: string): string;
  };

  /**
   * The analysis lab: the queue a mined rock goes into, and what it cost to
   * make that queue shorter.
   *
   * The wording keeps the two halves apart, as the creature reading does:
   * what the lab **found** is measured, and the waiting is the game.
   */
  lab: {
    eyebrow: string;
    title: string;
    close: string;
    open: string;
    button: string;
    badge(held: number, done: number): string;
    slots: string;
    slotsOf(busy: number, all: number): string;
    /** The queue, including the nothing-waiting case: the slots idle for a reason. */
    waiting(count: number): string;
    held(count: number, most: number): string;
    queued(count: number): string;
    empty: string;
    full: string;
    left(time: string): string;
    sample: string;
    results: string;
    noResults: string;
    collect: string;
    collectAll(count: number): string;
    found(kind: string, grade: string): string;
    upgrades: string;
    slotsUpgrade: string;
    speedUpgrade: string;
    slotsNow(count: number): string;
    speedNow(percent: number): string;
    most: string;
    offline: string;
    note: string;
  };

  /**
   * The explorer code: the words for a record that is not in this browser.
   *
   * Plain about what it is and what losing it costs, because there is no
   * other way back - no address is asked for and none is kept.
   */
  explorer: {
    eyebrow: string;
    title: string;
    close: string;
    open: string;
    badge(has: boolean): string;
    about: string;
    holds(rocks: number, kinds: number, samples: number): string;
    yours: string;
    none: string;
    issue: string;
    issued: string;
    warning: string;
    copy: string;
    copied: string;
    again: string;
    againNote: string;
    againAsk: string;
    restore: string;
    restoreNote: string;
    restoreLabel: string;
    restoreAction: string;
    restoreAsk(rocks: number, kinds: number, samples: number): string;
    restoreYes: string;
    restoreNo: string;
    restored: string;
    failed: string;
    offline: string;
  };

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
  tabMine: string;
  tabMore: string;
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

  itemCost(cost: number): string;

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
  plainRocks: "일반",
  pieces: "개",
  gatheredSoFar: count => `지금까지 ${ko(count)}개 수집`,

  levelTitle: (title, level) => `${title} (Lv.${level})`,
  shortfall: missing => `${ko(missing)}개 더 모으면 열려요`,


  mapButton: "달 지도",
  regionsBadge: count => `${ko(count)}구역`,
  rankingButton: "국가 랭킹",
  rankBadge: (country, rank) => `${country} ${rank > 0 ? `${rank}위` : "-"}`,
  noCountry: "국가 미정",
  collectionButton: "수집품",

  effects: "채집 효과 설정",
  sound: on => `소리 ${on ? "켜짐" : "꺼짐"}`,
  vibration: on => `진동 ${on ? "켜짐" : "꺼짐"}`,
  music: on => `음악 ${on ? "켜짐" : "꺼짐"}`,
  language: "언어",

  locating: "위치 확인 중",
  regionUnlock: (have, cost) => `지역 이름 해금 ${have}/${cost}`,
  compass: "나침반 — 위쪽이 보고 있는 방향",
  compassPoints: { north: "북", east: "동", south: "남", west: "서" },

  creature: {
    title: "달 생명체",
    none: "아직 달에 생명체가 없어요. 인터넷 로봇이 이 사이트를 찾아오면 태어납니다.",
    count: alive => `${alive}마리`,
    listPlace: coords => coords,
    hatched: name => `${name}이(가) 태어났어요`,
    born: "최초 발견",
    signal: "마지막 인터넷 접근",
    requests: "누적 요청",
    level: "성장 레벨",
    energy: "생체 에너지",
    stage: "활동 상태",
    place: "달 표면 좌표",
    intro: name => `이 생명체는 ${name}이 이 웹사이트를 방문하면서 태어났습니다.`,
    note: "마지막 인터넷 접근 시간과 요청 수는 실제 기록이고, 생체 에너지와 활동 상태는 연출입니다.",
    verified: "확인된 크롤러",
    claimed: "자칭 — 확인할 수단이 없어요",
    unknown: "정체불명",
    close: "닫기",
    watch: "관측",
    ago: millis => {
      const seconds = Math.max(0, Math.round(millis / 1000));
      if (seconds < 60) return "방금";
      if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`;
      if (seconds < 86400) return `${Math.floor(seconds / 3600)}시간 전`;
      return `${Math.floor(seconds / 86400)}일 전`;
    },
    names: {
      googlebot: "구글의 정찰자",
      bingbot: "빙의 기록자",
      gptbot: "AI 지식 수집체",
      claudebot: "AI 탐구 생명체",
      other: "정체불명의 생명체",
    },
    crawlers: {
      googlebot: "구글 검색 로봇",
      bingbot: "빙 검색 로봇",
      gptbot: "OpenAI의 GPTBot",
      claudebot: "Anthropic의 ClaudeBot",
      other: "이름을 밝히지 않은 로봇",
    },
    about: {
      googlebot: "구글의 검색 로봇은 인터넷을 돌아다니며 검색에 필요한 정보를 모읍니다.",
      bingbot: "마이크로소프트 빙의 검색 로봇입니다. 검색 결과에 쓸 페이지를 읽어 갑니다.",
      gptbot: "OpenAI가 AI 학습에 쓸 글을 모으는 로봇입니다. robots.txt로 막을 수 있습니다.",
      claudebot: "Anthropic이 AI 학습에 쓸 글을 모으는 로봇입니다. robots.txt로 막을 수 있습니다.",
      other: "검색·수집·점검 등 알 수 없는 목적으로 돌아다니는 로봇입니다. 이름만으로는 누구인지 알 수 없어요.",
    },
    stages: {
      lively: "활발한 활동",
      calm: "일반 활동",
      slow: "활동 둔화",
      asleep: "휴면",
      fossil: "화석",
      gone: "소멸",
    },
  },

  lab: {
    eyebrow: "표본 분석",
    title: "분석 연구소",
    close: "닫기",
    open: "연구소",
    button: "분석 연구소",
    badge: (held, done) => done > 0 ? `결과 ${ko(done)}개` : `분석 중 ${ko(held)}개`,
    slots: "분석 슬롯",
    slotsOf: (busy, all) => `분석 중 ${ko(busy)} / ${ko(all)}`,
    waiting: count => count > 0 ? `대기 ${ko(count)}` : "대기 없음",
    held: (count, most) => `보관 ${ko(count)} / ${ko(most)}`,
    queued: count => `대기 ${ko(count)}개`,
    empty: "분석할 표본이 없어요. 돌멩이를 캐면 여기로 들어옵니다.",
    full: "보관함이 가득 찼어요. 결과를 수령하면 자리가 납니다.",
    left: time => `${time} 남음`,
    sample: "미확인 표본",
    results: "분석 결과",
    noResults: "아직 끝난 분석이 없어요.",
    collect: "수령",
    collectAll: count => `${ko(count)}개 일괄 수령`,
    found: (kind, grade) => `${grade} ${kind}`,
    upgrades: "연구소 증설",
    slotsUpgrade: "분석 슬롯 +",
    speedUpgrade: "분석 시간 단축",
    slotsNow: count => `지금 ${ko(count)}칸`,
    speedNow: percent => `지금 ${percent}%`,
    most: "최대",
    offline: "서버에 닿지 않아 분석 상황을 읽지 못했어요. 분석은 서버에서 계속 진행됩니다.",
    note: "분석은 서버에서 진행되므로 창을 닫아도 계속됩니다. 등급은 분석이 끝나야 알 수 있어요.",
  },

  explorer: {
    eyebrow: "개인 기록",
    title: "탐사자 코드",
    close: "닫기",
    open: "탐사자 코드",
    badge: has => has ? "발급됨" : "미발급",
    about: "돌멩이와 도감, 분석 연구소의 표본은 이 서버에 기록 한 줄로 남습니다. 탐사자 코드는 그 한 줄의 이름이에요. 다른 브라우저나 다른 기기에서 코드를 넣으면 같은 기록을 이어서 씁니다.",
    holds: (rocks, kinds, samples) => `돌멩이 ${ko(rocks)}개 · 도감 ${ko(kinds)}종 · 표본 ${ko(samples)}개`,
    yours: "이 기록의 코드",
    none: "아직 코드를 받지 않았어요. 받기 전까지는 이 브라우저의 쿠키가 지워지면 기록을 찾을 길이 없습니다.",
    issue: "코드 받기",
    issued: "코드는 지금 이 화면에만 나옵니다. 서버에는 코드 자체가 아니라 그 지문만 남기 때문에, 창을 닫으면 다시 보여드릴 수 없어요.",
    warning: "이 코드를 잃으면 기록을 되찾을 방법이 없습니다. 이메일도 비밀번호도 받지 않기 때문입니다.",
    copy: "복사",
    copied: "복사했어요",
    again: "코드 다시 받기",
    againNote: "코드를 남이 봤다면 다시 받으세요. 새 코드가 나오고 옛 코드는 그 자리에서 쓸 수 없게 됩니다.",
    againAsk: "옛 코드는 즉시 못 쓰게 됩니다. 다시 받을까요?",
    restore: "기록 복원",
    restoreNote: "받아 둔 코드를 넣으면 이 브라우저가 그 기록을 씁니다. 코드 하나를 폰과 PC에서 함께 써도 됩니다 — 대신 보관함도 하나를 같이 씁니다.",
    restoreLabel: "탐사자 코드",
    restoreAction: "복원",
    restoreAsk: (rocks, kinds, samples) => `이 브라우저의 기록(돌멩이 ${ko(rocks)}개 · 도감 ${ko(kinds)}종 · 표본 ${ko(samples)}개)을 두고 코드의 기록으로 갈아탑니다. 합치지 않습니다. 계속할까요?`,
    restoreYes: "복원",
    restoreNo: "그만두기",
    restored: "기록을 불러왔어요.",
    failed: "그 코드로는 기록을 찾지 못했어요. 적어 둔 것과 한 글자씩 맞춰 보세요.",
    offline: "서버에 닿지 않아요. 잠시 뒤에 다시 시도해 주세요.",
  },

  ecosystem: {
    eyebrow: "달 생태계",
    title: "현황판",
    close: "닫기",
    open: "생태계",
    alive: "살아 있는 생명체",
    awake: "깨어 있음",
    asleep: "잠듦",
    visited: "지금까지 다녀간 수",
    requests: "누적 요청",
    kinds: "종류별",
    kindLine: (now, ever) => `지금 ${now}마리 · 누적 ${ever}마리`,
    history: "최근에 일어난 일",
    historyNone: "아직 기록할 일이 없어요. 로봇이 찾아오면 여기에 남습니다.",
    note: "다녀간 수와 요청 수는 실제 기록이고, 잠들고 깨는 것은 마지막 접근 시각으로 정한 연출입니다.",
    born: name => `${name}이(가) 태어났어요`,
    grew: (name, level) => `${name}이(가) 레벨 ${level}이 되었어요`,
    woke: name => `${name}이(가) 깨어났어요`,
  },

  claimFailed: "희귀 획득에 실패하였습니다",
  offline: "서버와 연결이 끊겼어요. 다시 이어질 때까지 희귀 이상 표본은 획득되지 않아요.",
  pilesLabel: "출현한 희귀 무더기",
  pile: "희귀 무더기",
  remaining: left => `${left} 남음`,
  pileAppeared: "희귀 돌멩이 무더기 출현",

  helpDesktop: ["돌멩이 3번 클릭 · 채집", "빈 땅 드래그 · 이동", "우클릭 드래그 · 회전", "휠 · 확대 / 축소"],
  helpMobile: ["돌멩이 3번 터치 · 채집", "한 손가락 드래그 · 이동", "두 손가락 드래그 · 회전", "핀치 · 확대 / 축소"],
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
  catalogLifetime: count => `총 채집 ${ko(count)}개`,
  catalogFound: (found, all) => `발견한 표본 ${found} / ${all}`,
  catalogProgressLabel: "도감 완성도",
  catalogNote: "재료와 표본을 한곳에서 확인해요. 아래 개수는 누적 발견 기록이며, 재료를 사용해도 유지돼요.",
  catalogFooter: "희귀 이상 표본은 등급만큼 돌멩이를 더 줍니다(희귀 10 · 영웅 50 · 전설 400개). 외형과 배치는 실제 분포를 재현한 것이 아닌 게임 표현입니다.",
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
  setsNote: "한 등급의 네 종류를 모두 발견하면 영구 보상이 열립니다.",
  setReward: rarity => ({
    일반: "분석 슬롯 +1칸",
    희귀: "희귀 이상 돌멩이 보상 +10%",
    영웅: "분석 시간 10% 단축",
    전설: "분석 시간 10% 추가 단축",
  } as Record<string, string>)[rarity] ?? "",
  setWhole: "열림",
  setLeft: missing => `${ko(missing)}종 남음`,
  tabMine: "채집·분석",
  tabMore: "정보·설정",
  regionCount: count => `${ko(count)}개`,

  countryEyebrow: "달의 자원은 국가끼리 경쟁합니다",
  countryAsk: "어느 국가로 채굴할까요?",
  countryChange: "국가 변경",
  countryAskNote: "나중에 바꿀 수 있어요.",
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

  itemCost: cost => `돌멩이 ${ko(cost)}개`,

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
  plainRocks: "Plain",
  pieces: "",
  gatheredSoFar: count => `${en(count)} gathered so far`,

  levelTitle: (title, level) => `${title} (Lv.${level})`,
  shortfall: missing => `${en(missing)} more to unlock`,


  mapButton: "Moon map",
  regionsBadge: count => many(count, "region"),
  rankingButton: "Country ranking",
  rankBadge: (country, rank) => `${country} ${rank > 0 ? `#${rank}` : "-"}`,
  noCountry: "No country yet",
  collectionButton: "Collection",

  effects: "Mining feedback",
  sound: on => `Sound ${on ? "on" : "off"}`,
  vibration: on => `Vibration ${on ? "on" : "off"}`,
  music: on => `Music ${on ? "on" : "off"}`,
  language: "Language",

  locating: "Finding you…",
  regionUnlock: (have, cost) => `Region name ${have}/${cost}`,
  compass: "Compass — up the screen is the way you face",
  compassPoints: { north: "N", east: "E", south: "S", west: "W" },

  creature: {
    title: "Moon creatures",
    none: "Nothing is living on the Moon yet. A creature is born when an internet robot reads this site.",
    count: alive => `${alive} alive`,
    listPlace: coords => coords,
    hatched: name => `${name} has been born`,
    born: "First found",
    signal: "Last reached from the internet",
    requests: "Requests in all",
    level: "Level",
    energy: "Living energy",
    stage: "Activity",
    place: "Where on the Moon",
    intro: name => `This creature was born when ${name} read this website.`,
    note: "The last visit and the number of requests are measured. The energy and the activity are the game's own.",
    verified: "Confirmed crawler",
    claimed: "Claimed — there is no way to check it",
    unknown: "Unidentified",
    close: "Close",
    watch: "Observe",
    ago: millis => {
      const seconds = Math.max(0, Math.round(millis / 1000));
      if (seconds < 60) return "just now";
      if (seconds < 3600) {
        const minutes = Math.floor(seconds / 60);
        return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
      }
      if (seconds < 86400) {
        const hours = Math.floor(seconds / 3600);
        return `${hours} hour${hours === 1 ? "" : "s"} ago`;
      }
      const days = Math.floor(seconds / 86400);
      return `${days} day${days === 1 ? "" : "s"} ago`;
    },
    names: {
      googlebot: "Google's scout",
      bingbot: "Bing's recorder",
      gptbot: "AI knowledge gatherer",
      claudebot: "AI seeker",
      other: "Unidentified creature",
    },
    crawlers: {
      googlebot: "Google's search robot",
      bingbot: "Bing's search robot",
      gptbot: "OpenAI's GPTBot",
      claudebot: "Anthropic's ClaudeBot",
      other: "A robot that did not say who it is",
    },
    about: {
      googlebot: "Google's search robot walks the internet gathering what a search needs.",
      bingbot: "Microsoft Bing's search robot. It reads pages for its search results.",
      gptbot: "OpenAI's robot, gathering text for AI training. It can be turned away in robots.txt.",
      claudebot: "Anthropic's robot, gathering text for AI training. It can be turned away in robots.txt.",
      other: "A robot going about for reasons of its own - searching, collecting, checking. Its name alone does not say whose it is.",
    },
    stages: {
      lively: "Lively",
      calm: "About its business",
      slow: "Slowing down",
      asleep: "Dormant",
      fossil: "A fossil",
      gone: "Gone",
    },
  },

  lab: {
    eyebrow: "Sample analysis",
    title: "Analysis lab",
    close: "Close",
    open: "Lab",
    button: "Analysis lab",
    badge: (held, done) => done > 0 ? `${en(done)} ready` : `${en(held)} in analysis`,
    slots: "Analysis slots",
    slotsOf: (busy, all) => `${en(busy)} / ${en(all)} running`,
    waiting: count => count > 0 ? `${en(count)} waiting` : "None waiting",
    held: (count, most) => `Stored ${en(count)} / ${en(most)}`,
    queued: count => `${en(count)} waiting`,
    empty: "Nothing to analyse. Mine a rock and it arrives here.",
    full: "The store is full. Collect some results to make room.",
    left: time => `${time} left`,
    sample: "Unidentified sample",
    results: "Results",
    noResults: "No analysis has finished yet.",
    collect: "Collect",
    collectAll: count => `Collect all ${en(count)}`,
    found: (kind, grade) => `${grade} ${kind}`,
    upgrades: "Lab upgrades",
    slotsUpgrade: "One more slot",
    speedUpgrade: "Shorter analysis",
    slotsNow: count => `${en(count)} now`,
    speedNow: percent => `${percent}% now`,
    most: "Max",
    offline: "The lab could not be reached. The analysis keeps running on the server.",
    note: "The analysis runs on the server, so it carries on with the page shut. A grade is known only once it is done.",
  },

  explorer: {
    eyebrow: "Your record",
    title: "Explorer code",
    close: "Close",
    open: "Explorer code",
    badge: has => has ? "Issued" : "Not issued",
    about: "Your rocks, your catalog and the samples in the lab are one row on this server. An explorer code is that row's name: type it into another browser or another device and you carry on with the same record.",
    holds: (rocks, kinds, samples) => `${en(rocks)} rocks · ${en(kinds)} kinds · ${en(samples)} samples`,
    yours: "This record's code",
    none: "No code yet. Until there is one, losing this browser's cookie loses the record with it.",
    issued: "The code is on this screen and nowhere else. The server keeps only a fingerprint of it, not the code, so it cannot be shown to you again.",
    issue: "Get a code",
    warning: "Lose this code and the record cannot be recovered. No email and no password are ever asked for.",
    copy: "Copy",
    copied: "Copied",
    again: "Issue a new code",
    againNote: "If somebody has seen your code, take a new one. The new code works at once and the old one stops working at once.",
    againAsk: "The old code stops working immediately. Issue a new one?",
    restore: "Restore a record",
    restoreNote: "Type a code you have kept and this browser takes up that record. One code may be used on a phone and a desktop at once - they then share one store of samples.",
    restoreLabel: "Explorer code",
    restoreAction: "Restore",
    restoreAsk: (rocks, kinds, samples) => `This browser's record (${en(rocks)} rocks · ${en(kinds)} kinds · ${en(samples)} samples) is left behind for the code's record. They are not merged. Carry on?`,
    restoreYes: "Restore",
    restoreNo: "Cancel",
    restored: "The record is here.",
    failed: "No record was found for that code. Check it letter by letter against what you wrote down.",
    offline: "The server could not be reached. Try again in a moment.",
  },

  ecosystem: {
    eyebrow: "Moon ecosystem",
    title: "Board",
    close: "Close",
    open: "Ecosystem",
    alive: "Living now",
    awake: "Awake",
    asleep: "Asleep",
    visited: "Have ever lived here",
    requests: "Requests in all",
    kinds: "By kind",
    kindLine: (now, ever) => `${now} now · ${ever} in all`,
    history: "What has happened lately",
    historyNone: "Nothing has happened yet. It will show here when a robot calls.",
    note: "The counts and the requests are measured. Falling asleep and waking are the game's own, read off the last visit.",
    born: name => `${name} was born`,
    grew: (name, level) => `${name} reached level ${level}`,
    woke: name => `${name} woke up`,
  },

  claimFailed: "That rare specimen went to somebody else",
  offline: "The server is out of reach. Rare and above cannot be claimed until it answers again.",
  pilesLabel: "Rare piles standing now",
  pile: "Rare pile",
  remaining: left => `${left} left`,
  pileAppeared: "A pile of rare rocks has appeared",

  helpDesktop: ["Click a rock 3× · mine", "Drag bare ground · move", "Right-drag · turn", "Wheel · zoom"],
  helpMobile: ["Tap a rock 3× · mine", "One finger · move", "Two fingers · turn", "Pinch · zoom"],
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
  catalogLifetime: count => `${en(count)} gathered in all`,
  catalogFound: (found, all) => `Specimens found ${found} / ${all}`,
  catalogProgressLabel: "Collection progress",
  catalogNote: "Materials and specimens in one place. The counts below are what you have ever found, and spending materials does not lower them.",
  catalogFooter: "A prized specimen pays extra rocks for its grade: 10 for rare, 50 for hero, 400 for legendary. The shapes and the scattering are play, not a reproduction of the real distribution.",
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
  setsNote: "Find all four kinds of a grade to open a reward for good.",
  setReward: rarity => ({
    Common: "+1 analysis slot",
    Rare: "+10% rocks from every prized find",
    Hero: "Analyses 10% shorter",
    Legendary: "Analyses 10% shorter again",
  } as Record<string, string>)[rarity] ?? "",
  setWhole: "Open",
  setLeft: missing => `${en(missing)} to go`,
  tabMine: "Mining",
  tabMore: "More",
  regionCount: count => en(count),

  countryEyebrow: "The Moon's rare rocks are a contest between countries",
  countryAsk: "Which country do you mine for?",
  countryChange: "Change country",
  countryAskNote: "You can change it later.",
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

  itemCost: cost => `${many(cost, "rock")}`,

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
