/** Home / level select: title, a grid of level cards with stars, and the Free build card. */
import type { LevelFile } from '../core/types';
import { LEVELS } from '../levels';
import { ICONS, starSvg } from './icons';
import { getLang, onLangChange, setLang, t, worldName } from './i18n';
import { bestStars } from './progress';
import { createSoundButton } from './soundButton';

export interface HomeHandlers {
  onLevel(id: string): void;
  onFree(): void;
  /** The new-look preview toggle. */
  isNewLook(): boolean;
  onNewLook(on: boolean): void;
}

export class HomeScreen {
  readonly root = document.createElement('div');
  private readonly worlds = document.createElement('div');
  private readonly title = document.createElement('h1');
  private readonly sub = document.createElement('p');
  private readonly langBtn = document.createElement('button');
  private readonly lookBtn = document.createElement('button');
  private shown = false;

  constructor(
    parent: HTMLElement,
    private readonly handlers: HomeHandlers,
    private readonly levels: readonly LevelFile[] = LEVELS,
  ) {
    this.root.className = 'home';
    this.root.hidden = true;
    this.langBtn.type = 'button';
    this.langBtn.className = 'ui-btn ui-lang home-lang';
    this.langBtn.setAttribute('aria-label', 'Language / Jezik');
    this.langBtn.addEventListener('click', () => setLang(getLang() === 'en' ? 'sl' : 'en'));
    this.lookBtn.type = 'button';
    this.lookBtn.className = 'home-look';
    this.lookBtn.addEventListener('click', () => {
      this.handlers.onNewLook(!this.handlers.isNewLook());
      this.render();
    });
    this.title.className = 'home-title';
    this.sub.className = 'home-sub';
    const inner = document.createElement('div');
    inner.className = 'home-inner';
    inner.append(this.title, this.sub, this.worlds, this.lookBtn);
    this.root.append(this.langBtn, createSoundButton('home-sound'), inner);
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

  /** Rebuild the cards (language or stars changed). Cheap: a handful of nodes, only while visible or on change. */
  private render(): void {
    this.langBtn.textContent = getLang() === 'en' ? 'EN · sl' : 'SL · en';
    const on = this.handlers.isNewLook();
    this.lookBtn.textContent = `${on ? '\u2611' : '\u2610'} ${t('newLook')}`;
    this.lookBtn.setAttribute('aria-pressed', String(on));
    this.title.textContent = t('title');
    this.sub.textContent = t('pickLevel');
    const lang = getLang();
    const sections: HTMLElement[] = [];
    const byWorld = new Map<number, LevelFile[]>();
    for (const level of this.levels) byWorld.set(level.world, [...(byWorld.get(level.world) ?? []), level]);
    for (const [world, levels] of [...byWorld].sort((a, b) => a[0] - b[0])) {
      const head = document.createElement('h2');
      head.className = 'home-world';
      head.textContent = worldName(world);
      const small = document.createElement('small');
      small.textContent = `${t('worldWord')} ${world}`;
      head.append(small);
      const grid = document.createElement('div');
      grid.className = 'home-grid';
      grid.dataset.world = String(world);
      sections.push(head, grid);
      for (const level of levels) {
      const stars = bestStars(level.id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'card';
      b.dataset.level = level.id;
      b.setAttribute('aria-label', `${t('levelWord')} ${level.order}: ${level.name[lang]}, ${stars} ${t('starsWord')}`);
      const num = document.createElement('span');
      num.className = 'card-num';
      num.textContent = String(level.order);
      const name = document.createElement('span');
      name.className = 'card-name';
      name.textContent = level.name[lang];
      const row = document.createElement('span');
      row.className = 'card-stars';
      row.innerHTML = [1, 2, 3].map((i) => starSvg(i <= stars)).join('');
      b.append(num, name, row);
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
    freeBox.className = 'home-grid home-free';
    freeBox.append(free);
    sections.push(freeBox);
    this.worlds.replaceChildren(...sections);
  }
}
