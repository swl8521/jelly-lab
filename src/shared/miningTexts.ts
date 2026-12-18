import { botTypeOf, numberOf } from "./creatures";
import type { Lang } from "./language";
import type { SkyBody } from "../engine/MoonSky";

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
  /** What the panel is, for a reader who cannot see it. */
  title: string;
  intro: [string, string];

  mapButton: string;
  skyNames: Readonly<Record<SkyBody, string>>;
  marsOrbit: {
    open: string;
    title: string;
    back: string;
    loading: string;
    error: string;
    controls: string;
    flight: string;
    landing: string;
    surface: string;
    terrainError: string;
    surfaceControls: string;
  };
  observationTime: {
    label: string;
    live: string;
    previousDay: string;
    previousDayLabel: string;
    nextDay: string;
    nextDayLabel: string;
    now: string;
    nowLabel: string;
  };
  /** The heading over the sound switches, now that only music is left. */
  effects: string;
  music(on: boolean): string;
  language: string;

  locating: string;
  /** How many stones have ever been placed, in the panel's last line. */
  stonesPlaced(count: number): string;
  /**
   * Putting a stone down where you stand: the one thing a person may do.
   *
   * Three to a visit and no more (`MOST_PLACED`), so the words count down
   * rather than inviting another. Nothing is scored and nothing is
   * collected - the stone stands there until something comes for it.
   */
  stone: {
    put: string;
    /** `2개 남았어요` - how many this visit may still put down. */
    left(count: number): string;
    spent: string;
    /** `MoonStone 1428을(를) 놓았어요` - said once, where you put it. */
    placed(stone: string): string;
    nobody: string;
    failed: string;
  };
  /** The compass, and the four points written on its dial. */
  compass: string;
  compassPoints: { north: string; east: string; south: string; west: string };

  /**
   * The Moon's creatures: what each kind is called in the game, what the real
   * crawler is called, and what it actually does.
   *
   * The two are kept apart on purpose. The reading a player opens says plainly
   * which lines are measured - when the robot last called, how often it has -
   * and which are the game's own invention, which is the level and the stage
   * of life.
   */
  creature: {
    none: string;
    count(alive: number): string;
    /** The notice when one is born, while it is still news. */
    hatched(name: string): string;
    born: string;
    signal: string;
    requests: string;
    level: string;
    /** The heading on the line below. */
    stones: string;
    /** `주운 돌멩이 312개 · 마지막은 MoonStone 1428` */
    stonesTaken(count: number, last: string): string;
    stonesNone: string;
    intro(name: string): string;
    note: string;
    verified: string;
    claimed: string;
    unknown: string;
    close: string;
    watch: string;
    ago(millis: number): string;
    names: Record<string, string>;
    /** A kind's name with the creature's own number after it. */
    numbered(name: string, number: number): string;
    crawlers: Record<string, string>;
    about: Record<string, string>;
  };

  /**
   * The Moon's ecosystem board: what is living now, and what has happened.
   *
   * The same line the reading draws: the counts and the history are measured,
   * the creatures themselves are the game's own.
   */
  ecosystem: {
    eyebrow: string;
    title: string;
    close: string;
    open: string;
    /** How many are alive in all. */
    alive: string;
    requests: string;
    /** The heading over the list of the creatures, one line each. */
    near: string;
    /** What one of those lines says about one creature. */
    nearLine(level: number, stones: number): string;
    history: string;
    historyNone: string;
    note: string;
    born(name: string): string;
    grew(name: string, level: number): string;
    /** Kept for the records an older server already wrote: nothing sleeps. */
    woke(name: string): string;
    took(name: string, stone: string): string;
  };

  /** `구글의 정찰자을(를) 따라가는 중` - the camera is on a creature. */
  following(name: string): string;
  helpDesktop: [string, string, string];
  helpMobile: [string, string, string];
  preparing: string;
  reliefError: string;
  sceneError: string;

  mapEyebrow: string;
  mapTitle: string;
  mapClose: string;
  mapGlobe: string;
  mapFailed: string;
  mapRelief: string;
}

const ko = (value: number) => value.toLocaleString("ko-KR");
const en = (value: number) => value.toLocaleString("en-US");

const KO: MiningTexts = {
  canvas: "마우스로 둘러보는 달 표면",
  openPanel: "패널 열기",
  closePanel: "패널 접기",
  title: "달 안내 패널",
  intro: ["마음 가는 곳을 둘러보세요.", "발밑의 돌멩이는 누군가 주우러 옵니다."],

  mapButton: "달 지도",
  effects: "소리 설정",
  skyNames: {
    Sun: "태양", Earth: "지구", Mercury: "수성", Venus: "금성",
    Mars: "화성", Jupiter: "목성", Saturn: "토성", Uranus: "천왕성",
  },
  marsOrbit: {
    open: "화성 궤도로",
    title: "화성 궤도",
    back: "달로 돌아가기",
    loading: "화성 표면을 불러오고 있어요.",
    error: "화성 궤도 화면을 열 수 없어요.",
    controls: "드래그로 둘러보고, 계속 확대하면 화성 표면으로 내려가요.",
    flight: "화성으로 이동 중…",
    landing: "화성 지형을 불러오고 있어요.",
    surface: "화성 표면",
    terrainError: "화성 지형을 불러올 수 없어요.",
    surfaceControls: "지면을 끌어 이동 · 우클릭 또는 두 손가락으로 회전 · 휠 또는 핀치로 확대·축소",
  },
  observationTime: {
    label: "관측 시각",
    live: "실시간",
    previousDay: "−1일",
    previousDayLabel: "관측 시각을 하루 전으로",
    nextDay: "+1일",
    nextDayLabel: "관측 시각을 하루 뒤로",
    now: "현재로",
    nowLabel: "현재 시각으로 돌아가기",
  },
  music: on => `음악 ${on ? "켜짐" : "꺼짐"}`,
  language: "언어",

  locating: "위치 확인 중",
  stonesPlaced: count => `지금까지 ${ko(count)}개의 돌멩이가 놓였어요`,
  stone: {
    put: "여기에 돌멩이 놓기",
    left: count => `${ko(count)}개 놓을 수 있어요`,
    spent: "이번 방문에 놓을 수 있는 돌멩이를 다 놓았어요",
    placed: stone => `${stone}을(를) 여기에 놓았어요`,
    nobody: "아직 달에 설 자리를 받지 못했어요",
    failed: "돌멩이를 놓지 못했어요. 잠시 뒤에 다시 해 보세요.",
  },
  compass: "나침반 — 위쪽이 보고 있는 방향",
  compassPoints: { north: "북", east: "동", south: "남", west: "서" },

  creature: {
    none: "아직 달에 생명체가 없어요. 인터넷 로봇이 이 사이트를 찾아오면 태어납니다.",
    count: alive => `${ko(alive)}마리`,
    hatched: name => `${name}이(가) 태어났어요`,
    born: "최초 발견",
    signal: "마지막 인터넷 접근",
    requests: "누적 요청",
    level: "성장 레벨",
    stones: "주운 돌멩이",
    stonesTaken: (count, last) => `${ko(count)}개 · 마지막은 ${last}`,
    stonesNone: "아직 주운 돌멩이가 없어요",
    intro: name => `이 생명체는 ${name}이 이 웹사이트를 방문하면서 태어났습니다.`,
    note: "마지막 인터넷 접근 시간과 요청 수는 실제 기록이고, 성장 레벨과 생명체의 걸음은 연출입니다.",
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
    numbered: (name, number) => `${name} ${ko(number)}호`,
    names: {
      googlebot: "구글의 정찰자",
      bingbot: "빙의 기록자",
      gptbot: "AI 지식 수집체",
      claudebot: "AI 탐구 생명체",
      facebookpreview: "페이스북의 미리보기꾼",
      yeti: "네이버의 정찰자",
      daumbot: "다음의 길잡이",
      other: "정체불명의 생명체",
    },
    crawlers: {
      googlebot: "구글 검색 로봇",
      bingbot: "빙 검색 로봇",
      gptbot: "OpenAI의 GPTBot",
      claudebot: "Anthropic의 ClaudeBot",
      facebookpreview: "페이스북 링크 미리보기 로봇",
      yeti: "네이버 검색 로봇 Yeti",
      daumbot: "다음 검색 로봇",
      other: "이름을 밝히지 않은 로봇",
    },
    about: {
      googlebot: "구글의 검색 로봇은 인터넷을 돌아다니며 검색에 필요한 정보를 모읍니다.",
      bingbot: "마이크로소프트 빙의 검색 로봇입니다. 검색 결과에 쓸 페이지를 읽어 갑니다.",
      gptbot: "OpenAI가 AI 학습에 쓸 글을 모으는 로봇입니다. robots.txt로 막을 수 있습니다.",
      claudebot: "Anthropic이 AI 학습에 쓸 글을 모으는 로봇입니다. robots.txt로 막을 수 있습니다.",
      facebookpreview: "페이스북에 공유된 링크의 제목과 이미지를 읽어 미리보기를 만드는 로봇이에요.",
      yeti: "네이버 검색에 쓸 웹페이지를 찾아다니는 로봇이에요.",
      daumbot: "링크를 따라다니며 다음 검색에 쓸 웹페이지를 읽어요.",
      other: "검색·수집·점검 등 알 수 없는 목적으로 돌아다니는 로봇입니다. 이름만으로는 누구인지 알 수 없어요.",
    },
  },

  ecosystem: {
    eyebrow: "달 생태계",
    title: "현황판",
    close: "닫기",
    open: "생태계",
    alive: "살아 있는 생명체",
    requests: "누적 요청",
    near: "생성된 생명체",
    nearLine: (level, stones) => `Lv.${level} · 주운 돌멩이 ${ko(stones)}개`,
    history: "최근에 일어난 일",
    historyNone: "아직 기록할 일이 없어요. 로봇이 찾아오면 여기에 남습니다.",
    note: "다녀간 수와 요청 수는 실제 기록이고, 생명체가 달을 돌아다니는 것은 연출입니다.",
    born: name => `${name}이(가) 태어났어요`,
    grew: (name, level) => `${name}이(가) 레벨 ${level}이 되었어요`,
    woke: name => `${name}이(가) 깨어났어요`,
    took: (name, stone) => `${name}이(가) ${stone}을(를) 주웠어요`,
  },

  following: name => `${name}을(를) 따라가는 중 · 빈 땅을 끌면 풀려요`,
  helpDesktop: ["빈 땅 드래그 · 이동", "우클릭 드래그 · 회전", "휠 · 확대 / 축소"],
  helpMobile: ["한 손가락 드래그 · 이동", "두 손가락 드래그 · 회전", "핀치 · 확대 / 축소"],
  preparing: "달 표면을 준비하고 있어요…",
  reliefError: "지형 높이를 불러오지 못했어요. 새로고침해 다시 시도해 주세요.",
  sceneError: "3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.",

  mapEyebrow: "지금 어디에 있는지",
  mapTitle: "달 지도",
  mapClose: "달 지도 닫기",
  mapGlobe: "서 있는 자리와 생명체가 표시된 달",
  mapFailed: "지도를 그리지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.",
  mapRelief: "지형을 불러오는 중이라 매끈한 공으로 보여요.",
};

const EN: MiningTexts = {
  canvas: "The Moon's surface, explored with the mouse",
  openPanel: "Open the panel",
  closePanel: "Fold the panel",
  title: "The Moon's panel",
  intro: ["Wander wherever you please.", "Something will come for the stone at your feet."],

  mapButton: "Moon map",
  effects: "Sound",
  skyNames: {
    Sun: "Sun", Earth: "Earth", Mercury: "Mercury", Venus: "Venus",
    Mars: "Mars", Jupiter: "Jupiter", Saturn: "Saturn", Uranus: "Uranus",
  },
  marsOrbit: {
    open: "Go to Mars orbit",
    title: "Mars orbit",
    back: "Return to the Moon",
    loading: "Loading the Martian surface.",
    error: "Couldn’t open the Mars orbit view.",
    controls: "Drag to orbit. Keep zooming in to descend to the surface.",
    flight: "En route to Mars…",
    landing: "Loading Mars terrain.",
    surface: "Mars surface",
    terrainError: "Couldn't load Mars terrain.",
    surfaceControls: "Drag the ground to move · Right-drag or use two fingers to turn · Scroll or pinch to zoom",
  },
  observationTime: {
    label: "Observation time",
    live: "Live",
    previousDay: "−1 day",
    previousDayLabel: "Move observation time back one day",
    nextDay: "+1 day",
    nextDayLabel: "Move observation time forward one day",
    now: "Back to now",
    nowLabel: "Return to the current time",
  },
  music: on => `Music ${on ? "on" : "off"}`,
  language: "Language",

  locating: "Finding you…",
  stonesPlaced: count => `${en(count)} stones have been placed so far`,
  stone: {
    put: "Leave a stone here",
    left: count => `${en(count)} to leave`,
    spent: "You have left all the stones this visit can",
    placed: stone => `${stone} is standing here now`,
    nobody: "The Moon has not given you a place yet",
    failed: "The stone could not be left. Try again in a moment.",
  },
  compass: "Compass — up the screen is the way you face",
  compassPoints: { north: "N", east: "E", south: "S", west: "W" },

  creature: {
    none: "Nothing is living on the Moon yet. A creature is born when an internet robot reads this site.",
    count: alive => `${en(alive)} alive`,
    hatched: name => `${name} has been born`,
    born: "First found",
    signal: "Last reached from the internet",
    requests: "Requests in all",
    level: "Level",
    stones: "Stones taken",
    stonesTaken: (count, last) => `${en(count)} · last was ${last}`,
    stonesNone: "No stones taken yet",
    intro: name => `This creature was born when ${name} read this website.`,
    note: "The last visit and the number of requests are measured. The level and the creature's walk are the game's own.",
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
    numbered: (name, number) => `${name} #${en(number)}`,
    names: {
      googlebot: "Google's scout",
      bingbot: "Bing's recorder",
      gptbot: "AI knowledge gatherer",
      claudebot: "AI seeker",
      facebookpreview: "Facebook's preview maker",
      yeti: "Naver's scout",
      daumbot: "Daum's pathfinder",
      other: "Unidentified creature",
    },
    crawlers: {
      googlebot: "Google's search robot",
      bingbot: "Bing's search robot",
      gptbot: "OpenAI's GPTBot",
      claudebot: "Anthropic's ClaudeBot",
      facebookpreview: "Facebook's link preview crawler",
      yeti: "Naver's Yeti search crawler",
      daumbot: "Daum's search crawler",
      other: "A robot that did not say who it is",
    },
    about: {
      googlebot: "Google's search robot walks the internet gathering what a search needs.",
      bingbot: "Microsoft Bing's search robot. It reads pages for its search results.",
      gptbot: "OpenAI's robot, gathering text for AI training. It can be turned away in robots.txt.",
      claudebot: "Anthropic's robot, gathering text for AI training. It can be turned away in robots.txt.",
      facebookpreview: "It reads page titles and images to build previews for links shared on Facebook.",
      yeti: "It looks for web pages to include in Naver Search.",
      daumbot: "It follows links and reads pages for Daum Search.",
      other: "A robot going about for reasons of its own - searching, collecting, checking. Its name alone does not say whose it is.",
    },
  },

  ecosystem: {
    eyebrow: "Moon ecosystem",
    title: "Board",
    close: "Close",
    open: "Ecosystem",
    alive: "Living now",
    requests: "Requests in all",
    near: "The creatures",
    nearLine: (level, stones) => `Lv.${level} · ${en(stones)} stones`,
    history: "What has happened lately",
    historyNone: "Nothing has happened yet. It will show here when a robot calls.",
    note: "The counts and the requests are measured. The creatures walking the Moon are the game's own.",
    born: name => `${name} was born`,
    grew: (name, level) => `${name} reached level ${level}`,
    woke: name => `${name} woke up`,
    took: (name, stone) => `${name} took ${stone}`,
  },

  following: name => `Following ${name} · drag bare ground to let go`,
  helpDesktop: ["Drag bare ground · move", "Right-drag · turn", "Wheel · zoom"],
  helpMobile: ["One finger · move", "Two fingers · turn", "Pinch · zoom"],
  preparing: "Laying out the lunar surface…",
  reliefError: "The terrain heights could not be loaded. Refresh and try again.",
  sceneError: "The 3D view could not start. Check your browser's hardware acceleration.",

  mapEyebrow: "Where you are now",
  mapTitle: "Moon map",
  mapClose: "Close the moon map",
  mapGlobe: "The Moon, with your place and its creatures marked",
  mapFailed: "The map could not be drawn. Check your browser's hardware acceleration.",
  mapRelief: "The terrain is still loading, so the ball looks smooth.",
};

/**
 * What one creature is called: its kind, and the number it was born with.
 *
 * Every page that names one goes through here, so the four unidentified
 * robots read as four creatures wherever they are written (2026-12-15 사용자
 * 지적). A server too old to give a number leaves the kind alone.
 */
export function creatureName(text: MiningTexts, botType: string, id: string): string {
  const name = text.creature.names[botTypeOf(botType)];
  const number = numberOf(id);
  return number === null ? name : text.creature.numbered(name, number);
}

/** What the page says, in the language it is speaking. */
export function miningTexts(lang: Lang): MiningTexts {
  return lang === "en" ? EN : KO;
}
