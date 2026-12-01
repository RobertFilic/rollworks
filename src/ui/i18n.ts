/** Kid-facing strings in English and Slovenian. Every visible string lives here. */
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
    erase: 'Eraser',
    turnPiece: 'Turn',
    turnActive: 'Turn this piece',
    camLeft: 'Turn view left',
    camRight: 'Turn view right',
    play: 'Play',
    stop: 'Stop',
    reset: 'Build more',
    win: 'You did it!',
    miss: 'Almost! Try changing the track.',
    missOff: 'Almost! The marble rolled off the end.',
    missBack: 'Almost! The marble rolled back.',
    missOut: 'Almost! The marble left the board.',
    missStart: 'Almost! Connect a track to the start first.',
    missSplash: 'Splash! The marble fell in the water.',
    missWall: 'Bonk! It hit a hill.',
    missMelody: 'The goal wants the tune first! Ring the bells in order.',
    language: 'Language',
    hintStart: 'Pick a piece, then tap a tile!',
    levels: 'Levels',
    freeBuild: 'Free build',
    nextLevel: 'Next level',
    tryAgain: 'Try again',
    homeBtn: 'Back to levels',
    resetPieces: 'Reset',
    levelWord: 'Level',
    starsWord: 'stars',
    pickLevel: 'Pick a level!',
    world1: 'Meadow',
    world2: 'Wild Valley',
    world3: 'Music Hills',
    worldWord: 'World',
    newLook: 'New look',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
    myMarbles: 'My marbles',
    marbleNew: 'New marble!',
    useIt: 'Use it',
    later: 'Later',
    marbleInUse: 'In use',
    tutSkip: 'Skip the helper',
    tutReplay: 'Show me how',
    tutHint: 'Show a hint',
  },
  sl: {
    title: 'Rollworks',
    straight: 'Ravno',
    curve: 'Ovinek',
    drop: 'Padec',
    lift: 'Dvigalo',
    cannon: 'Top',
    catcher: 'Lovilec',
    trampoline: 'Trampolin',
    erase: 'Radirka',
    turnPiece: 'Zavrti',
    turnActive: 'Zavrti ta del',
    camLeft: 'Zavrti pogled levo',
    camRight: 'Zavrti pogled desno',
    play: 'Igraj',
    stop: 'Ustavi',
    reset: 'Gradi naprej',
    win: 'Uspelo ti je!',
    miss: 'Skoraj! Poskusi spremeniti progo.',
    missOff: 'Skoraj! Kroglica se je skotalila z roba.',
    missBack: 'Skoraj! Kroglica se je skotalila nazaj.',
    missOut: 'Skoraj! Kroglica je zapustila ploščo.',
    missStart: 'Skoraj! Najprej poveži progo s startom.',
    missSplash: 'Pljusk! Frnikola je padla v vodo.',
    missWall: 'Bonk! Zadela je hrib.',
    missMelody: 'Cilj želi najprej melodijo! Pozvoni zvonce po vrsti.',
    language: 'Jezik',
    hintStart: 'Izberi del, nato se dotakni ploščice!',
    levels: 'Stopnje',
    freeBuild: 'Prosta gradnja',
    nextLevel: 'Naslednja stopnja',
    tryAgain: 'Poskusi znova',
    homeBtn: 'Nazaj na stopnje',
    resetPieces: 'Počisti',
    levelWord: 'Stopnja',
    starsWord: 'zvezdice',
    pickLevel: 'Izberi stopnjo!',
    world1: 'Travnik',
    world2: 'Divja dolina',
    world3: 'Glasbeni griči',
    worldWord: 'Svet',
    newLook: 'Nov videz',
    soundOn: 'Zvok vklopljen',
    soundOff: 'Zvok izklopljen',
    myMarbles: 'Moje frnikole',
    marbleNew: 'Nova frnikola!',
    useIt: 'Uporabi',
    later: 'Kasneje',
    marbleInUse: 'V uporabi',
    tutSkip: 'Preskoči pomočnika',
    tutReplay: 'Pokaži mi, kako',
    tutHint: 'Pokaži namig',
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
  for (const fn of listeners) fn(l);
}

export function onLangChange(fn: (l: Lang) => void): void {
  listeners.push(fn);
}

/** Name of a world, e.g. 1 -> Meadow. Unknown worlds fall back to "World n". */
export function worldName(n: number): string {
  const key = `world${n}`;
  return key in DICT[lang] ? DICT[lang][key as StringKey] : `${DICT[lang].worldWord} ${n}`;
}

export function t(key: StringKey): string {
  return DICT[lang][key];
}
