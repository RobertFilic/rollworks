/** The "New material" sheet, shown after a solve that crosses a marks threshold. */
import type { MarbleDef } from '../marbles/catalogue';
import { getLang, onLangChange, t } from './i18n';
import { marbleSvg } from './marblePreview';

export interface UnlockHandlers {
  /** "Use it": select the marble. */
  onUse(def: MarbleDef): void;
  /** The card opened (play the jingle). */
  onShow(def: MarbleDef): void;
}

export class UnlockCard {
  readonly root = document.createElement('div');
  private def: MarbleDef | null = null;

  constructor(parent: HTMLElement, private readonly handlers: UnlockHandlers) {
    this.root.className = 'ui-unlock';
    this.root.hidden = true;
    parent.append(this.root);
    onLangChange(() => this.render());
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(def: MarbleDef): void {
    this.def = def;
    this.root.hidden = false;
    this.render();
    this.handlers.onShow(def);
  }

  hide(): void {
    this.def = null;
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private render(): void {
    const def = this.def;
    if (!def) return;
    const lang = getLang();
    const card = document.createElement('div');
    card.className = 'ui-win-sheet ui-unlock-sheet';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-live', 'polite');
    card.dataset.marble = def.id;
    const head = document.createElement('div');
    head.className = 'ui-win-where';
    head.textContent = t('marbleNew');
    const pic = document.createElement('div');
    pic.className = 'ui-unlock-pic';
    pic.innerHTML = marbleSvg(def);
    const name = document.createElement('div');
    name.className = 'ui-win-text';
    name.textContent = def.name[lang];
    const blurb = document.createElement('div');
    blurb.className = 'ui-win-note';
    blurb.textContent = def.blurb[lang];
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'ui-btn ui-win-btn primary';
    use.textContent = t('useIt');
    use.addEventListener('click', () => {
      this.handlers.onUse(def);
      this.hide();
    });
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'ui-btn ui-win-btn quiet';
    later.textContent = t('later');
    later.addEventListener('click', () => this.hide());
    const box = document.createElement('div');
    box.className = 'ui-win-buttons';
    box.append(use, later);
    card.append(head, pic, name, blurb, box);
    this.root.replaceChildren(card);
  }
}
