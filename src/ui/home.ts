/** Home / level select: the title, a row of marble materials, the chapters as clean grids of levels, the sandbox. */
import type { LevelFile } from '../core/types';
import { LEVELS } from '../levels';
import { ICONS, markSvg } from './icons';
import { getLang, onLangChange, t } from './i18n';
import { chapterName, chapterNumeral } from './chapters';
import { bestStars, totalStars } from './progress';
import { MARBLES, isUnlocked, marbleThreshold, type MarbleId } from '../marbles/catalogue';
import { marbleSvg, silhouetteSvg } from './marblePreview';

export interface HomeHandlers {
  onLevel(id: string): void;
  onFree(): void;
  onSettings(): void;
  /** The marble in use. */
  selectedMarble(): MarbleId;
  /** An owned marble was tapped on the shelf. */
  onMarble(id: MarbleId): void;
}

export class HomeScreen {
  readonly root = document.createElement('div');
  private readonly chapters = document.createElement('div');
  private readonly shelf = document.createElement('section');
  private readonly title = document.createElement('h1');
  private readonly settingsBtn = document.createElement('button');
  private shown = false;

  constructor(
    parent: HTMLElement,
    private readonly handlers: HomeHandlers,
    private readonly levels: readonly LevelFile[] = LEVELS,
  ) {
    this.root.className = 'home';
    this.root.hidden = true;
    this.settingsBtn.type = 'button';
    this.settingsBtn.className = 'ui-btn ui-tool ui-round home-settings';
    this.settingsBtn.innerHTML = `<span class="ui-icon">${ICONS.settings}</span>`;
    this.settingsBtn.addEventListener('click', () => this.handlers.onSettings());
    this.title.className = 'home-title';
    const inner = document.createElement('div');
    inner.className = 'home-inner';
    this.shelf.className = 'shelf';
    inner.append(this.title, this.shelf, this.chapters);
    this.root.append(this.settingsBtn, inner);
    parent.append(this.root);
    onLangChange(() => this.render());
    this.render();
  }

  get visible(): boolean {
    return this.shown;
  }

  show(): void {
    this.shown = true;
    this.render();
    this.root.hidden = false;
    this.root.scrollTop = 0;
  }

  hide(): void {
    this.shown = false;
    this.root.hidden = true;
  }

  /** Rebuild the cards (language or marks changed). Cheap: a handful of nodes, only while visible or on change. */
  private render(): void {
    this.settingsBtn.setAttribute('aria-label', t('settings'));
    this.title.textContent = t('title');
    const lang = getLang();
    this.renderShelf(lang);
    const sections: HTMLElement[] = [];
    const byWorld = new Map<number, LevelFile[]>();
    for (const level of this.levels) byWorld.set(level.world, [...(byWorld.get(level.world) ?? []), level]);
    for (const [world, levels] of [...byWorld].sort((a, b) => a[0] - b[0])) {
      const have = levels.reduce((n, l) => n + bestStars(l.id), 0);
      const head = document.createElement('h2');
      head.className = 'home-world';
      head.dataset.chapter = String(world);
      const numeral = document.createElement('span');
      numeral.className = 'home-numeral';
      numeral.textContent = chapterNumeral(world);
      const name = document.createElement('span');
      name.className = 'home-chapter';
      name.textContent = chapterName(world, lang);
      const count = document.createElement('small');
      count.textContent = `${have} / ${levels.length * 3}`;
      count.setAttribute('aria-label', `${have} ${t('marks')} / ${levels.length * 3}`);
      head.append(numeral, name, count);
      const grid = document.createElement('div');
      grid.className = 'home-grid';
      grid.dataset.world = String(world);
      sections.push(head, grid);
      for (const level of levels) {
        const stars = bestStars(level.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `card${stars >= 3 ? ' optimal' : ''}`;
        b.dataset.level = level.id;
        b.setAttribute('aria-label', `${t('levelWord')} ${level.order}: ${level.name[lang]}, ${stars} ${t('starsWord')}`);
        const num = document.createElement('span');
        num.className = 'card-num';
        num.textContent = String(level.order).padStart(2, '0');
        const nm = document.createElement('span');
        nm.className = 'card-name';
        nm.textContent = level.name[lang];
        const row = document.createElement('span');
        row.className = 'card-marks';
        row.innerHTML = [1, 2, 3].map((i) => markSvg(i <= stars)).join('');
        b.append(num, nm, row);
        b.addEventListener('click', () => this.handlers.onLevel(level.id));
        grid.append(b);
      }
    }
    const free = document.createElement('button');
    free.type = 'button';
    free.className = 'card card-free';
    free.dataset.free = '1';
    free.innerHTML = `<span class="card-icon">${ICONS.hexes}</span>`;
    const label = document.createElement('span');
    label.className = 'card-name';
    label.textContent = t('freeBuild');
    free.append(label);
    free.addEventListener('click', () => this.handlers.onFree());
    const freeBox = document.createElement('div');
    freeBox.className = 'home-free';
    freeBox.append(free);
    sections.push(freeBox);
    this.chapters.replaceChildren(...sections);
  }

  /** "Marbles": one row of clean spheres; locked ones are empty rings with the marks they need. */
  private renderShelf(lang: 'en' | 'sl'): void {
    const ids = this.levels.map((l) => l.id);
    const max = ids.length * 3;
    const total = totalStars(ids);
    const selected = this.handlers.selectedMarble();
    const head = document.createElement('h2');
    head.className = 'shelf-head';
    const label = document.createElement('span');
    label.textContent = t('marblesTitle');
    const sum = document.createElement('small');
    sum.className = 'shelf-total';
    sum.textContent = `${total} / ${max}`;
    sum.setAttribute('aria-label', `${total} ${t('marks')} / ${max}`);
    head.append(label, sum);
    const row = document.createElement('div');
    row.className = 'shelf-row';
    for (const def of MARBLES) {
      const open = isUnlocked(def, total, max);
      const need = marbleThreshold(def, max);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `marble-btn${open ? '' : ' locked'}${open && def.id === selected ? ' selected' : ''}`;
      b.dataset.marble = def.id;
      b.dataset.sfx = 'none';
      if (open) b.setAttribute('aria-pressed', String(def.id === selected));
      b.setAttribute('aria-label', open ? `${def.name[lang]}${def.id === selected ? `, ${t('marbleInUse')}` : ''}` : `${t('marbleLocked')}: ${need} ${t('marks')}`);
      const pic = document.createElement('span');
      pic.className = 'marble-pic';
      pic.innerHTML = open ? marbleSvg(def) : silhouetteSvg(def);
      const name = document.createElement('span');
      name.className = 'marble-name';
      name.textContent = open ? def.name[lang] : String(need);
      b.append(pic, name);
      b.addEventListener('click', () => {
        if (open) {
          this.handlers.onMarble(def.id);
          this.render();
        } else {
          b.classList.remove('nudge');
          void b.offsetWidth;
          b.classList.add('nudge');
        }
      });
      row.append(b);
    }
    this.shelf.replaceChildren(head, row);
  }
}
