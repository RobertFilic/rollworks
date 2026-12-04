/** Every visible string, in English and Slovenian. Calm, adult copy: short, specific, no exclamation marks. */
export type Lang = 'en' | 'sl';

const DICT = {
  en: {
    title: 'Rollworks',
    straight: 'Straight',
    curve: 'Curve',
    drop: 'Drop',
    lift: 'Lift',
    cannon: 'Cannon',
    catcher: 'Catcher',
    trampoline: 'Trampoline',
    erase: 'Erase',
    turnPiece: 'Rotate',
    turnActive: 'Rotate this piece',
    camLeft: 'Rotate view left',
    camRight: 'Rotate view right',
    play: 'Run',
    stop: 'Stop',
    reset: 'Edit',
    win: 'Solved',
    miss: 'The marble fell — try another route.',
    missOff: 'The marble rolled off the end — extend the track.',
    missBack: 'The marble rolled back — it needs more speed or a drop.',
    missOut: 'The marble left the board — try another route.',
    missStart: 'Connect a track to the start first.',
    missSplash: 'The marble fell into the water.',
    missWall: 'The marble hit a wall.',
    missMelody: 'The goal waits for the melody — ring the bells in order.',
    language: 'Language',
    hintStart: 'Choose a piece, then tap a tile.',
    levels: 'Levels',
    freeBuild: 'Sandbox',
    nextLevel: 'Next',
    tryAgain: 'Retry',
    homeBtn: 'Levels',
    resetPieces: 'Clear',
    levelWord: 'Level',
    starsWord: 'marks',
    marks: 'marks',
    chapterWord: 'Chapter',
    world0: 'Introduction',
    world1: 'Ground',
    world2: 'Flight',
    world3: 'Resonance',
    worldWord: 'Chapter',
    solvedIn: 'pieces used',
    par: 'par',
    hintUsedNote: 'Hint used — two marks at most.',
    optimal: 'Optimal',
    settings: 'Settings',
    close: 'Close',
    sound: 'Sound',
    music: 'Music',
    quality: 'Quality',
    qualityAuto: 'Auto',
    qualityLow: 'Low',
    qualityMedium: 'Medium',
    qualityHigh: 'High',
    look: 'Look',
    lookNext: 'Minimal',
    lookClassic: 'Classic',
    hint: 'Hint',
    hintAria: 'Show one piece of the solution',
    marblesTitle: 'Marbles',
    marbleNew: 'New material',
    useIt: 'Use',
    later: 'Later',
    marbleInUse: 'In use',
    marbleLocked: 'Locked',
    tutSkip: 'Skip guide',
    tutReplay: 'Show guide',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
  },
  sl: {
    title: 'Rollworks',
    straight: 'Ravno',
    curve: 'Zavoj',
    drop: 'Padec',
    lift: 'Dvigalo',
    cannon: 'Top',
    catcher: 'Lovilec',
    trampoline: 'Trampolin',
    erase: 'Odstrani',
    turnPiece: 'Zavrti',
    turnActive: 'Zavrti ta element',
    camLeft: 'Zavrti pogled levo',
    camRight: 'Zavrti pogled desno',
    play: 'Zaženi',
    stop: 'Ustavi',
    reset: 'Uredi',
    win: 'Rešeno',
    miss: 'Kroglica je padla — poskusi drugo pot.',
    missOff: 'Kroglica se je skotalila s konca — podaljšaj progo.',
    missBack: 'Kroglica se je vrnila — potrebuje več hitrosti ali padec.',
    missOut: 'Kroglica je zapustila ploščo — poskusi drugo pot.',
    missStart: 'Najprej poveži progo s startom.',
    missSplash: 'Kroglica je padla v vodo.',
    missWall: 'Kroglica je zadela zid.',
    missMelody: 'Cilj čaka na melodijo — zazvoni zvončke po vrsti.',
    language: 'Jezik',
    hintStart: 'Izberi element, nato se dotakni ploščice.',
    levels: 'Stopnje',
    freeBuild: 'Peskovnik',
    nextLevel: 'Naprej',
    tryAgain: 'Ponovi',
    homeBtn: 'Stopnje',
    resetPieces: 'Počisti',
    levelWord: 'Stopnja',
    starsWord: 'oznake',
    marks: 'oznake',
    chapterWord: 'Poglavje',
    world0: 'Uvod',
    world1: 'Tla',
    world2: 'Let',
    world3: 'Resonanca',
    worldWord: 'Poglavje',
    solvedIn: 'uporabljenih elementov',
    par: 'par',
    hintUsedNote: 'Namig uporabljen — največ dve oznaki.',
    optimal: 'Optimalno',
    settings: 'Nastavitve',
    close: 'Zapri',
    sound: 'Zvok',
    music: 'Glasba',
    quality: 'Kakovost',
    qualityAuto: 'Samodejno',
    qualityLow: 'Nizka',
    qualityMedium: 'Srednja',
    qualityHigh: 'Visoka',
    look: 'Videz',
    lookNext: 'Minimalen',
    lookClassic: 'Klasičen',
    hint: 'Namig',
    hintAria: 'Pokaži en element rešitve',
    marblesTitle: 'Kroglice',
    marbleNew: 'Nov material',
    useIt: 'Uporabi',
    later: 'Kasneje',
    marbleInUse: 'V uporabi',
    marbleLocked: 'Zaklenjeno',
    tutSkip: 'Preskoči vodič',
    tutReplay: 'Pokaži vodič',
    soundOn: 'Zvok vklopljen',
    soundOff: 'Zvok izklopljen',
  },
} as const;

export type StringKey = keyof (typeof DICT)['en'];

let lang: Lang = 'en';
const listeners: Array<(l: Lang) => void> = [];

export function initLang(): Lang {
  try {
    const saved = localStorage.getItem('rollworks.lang');
    if (saved === 'en' || saved === 'sl') lang = saved;
    else if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('sl')) lang = 'sl';
  } catch {
    /* storage can be blocked; English is fine */
  }
  document.documentElement.lang = lang;
  return lang;
}

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  lang = l;
  try {
    localStorage.setItem('rollworks.lang', l);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const fn of listeners) fn(l);
}

export function onLangChange(fn: (l: Lang) => void): void {
  listeners.push(fn);
}

/** Name of a chapter, e.g. 1 -> Ground. Unknown chapters fall back to "Chapter n". */
export function worldName(n: number): string {
  const key = `world${n}`;
  return key in DICT[lang] ? DICT[lang][key as StringKey] : `${DICT[lang].worldWord} ${n}`;
}

export function t(key: StringKey): string {
  return DICT[lang][key];
}

/** Both languages of a key (for tests and for places that need the other language). */
export function strings(l: Lang): Record<StringKey, string> {
  return DICT[l];
}
