/**
 * The settings sheet: sound, music volume, language, quality and look in one place (replacing the
 * scattered toggles). A bottom sheet on phones, a centred panel on wide screens. Every control is a
 * real button or input: 44 px targets, nothing depends on hover.
 */
import { sound } from '../audio/sound';
import type { Look, Quality } from '../render/settings';
import { ICONS } from './icons';
import { getLang, onLangChange, setLang, t, type Lang, type StringKey } from './i18n';

export type QualityChoice = Quality | 'auto';

export interface SettingsHandlers {
  look(): Look;
  setLook(l: Look): void;
  quality(): QualityChoice;
  setQuality(q: QualityChoice): void;
}

interface Option<V extends string> {
  value: V;
  label: () => string;
}

export class SettingsSheet {
  readonly root = document.createElement('div');
  private open = false;
  private opener: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    private readonly handlers: SettingsHandlers,
  ) {
    this.root.className = 'ui-sheet-wrap';
    this.root.hidden = true;
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.hide();
    });
    window.addEventListener('keydown', (e) => {
      if (this.open && e.key === 'Escape') this.hide();
    });
    parent.append(this.root);
    onLangChange(() => this.render());
    sound.engine.onChange(() => {
      if (this.open) this.render();
    });
  }

  get visible(): boolean {
    return this.open;
  }

  show(): void {
    this.opener = (document.activeElement as HTMLElement | null) ?? null;
    this.open = true;
    this.root.hidden = false;
    this.render();
    this.root.querySelector<HTMLElement>('button')?.focus();
  }

  hide(): void {
    this.open = false;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.opener?.focus?.();
  }

  private row(label: string, control: HTMLElement): HTMLElement {
    const r = document.createElement('div');
    r.className = 'ui-set-row';
    const l = document.createElement('div');
    l.className = 'ui-set-label';
    l.textContent = label;
    r.append(l, control);
    return r;
  }

  private segmented<V extends string>(options: readonly Option<V>[], current: V, onPick: (v: V) => void, label: string): HTMLElement {
    const box = document.createElement('div');
    box.className = 'ui-seg-group';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', label);
    for (const o of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ui-seg-opt';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(o.value === current));
      b.textContent = o.label();
      b.dataset.value = o.value;
      b.addEventListener('click', () => {
        onPick(o.value);
        this.render();
      });
      box.append(b);
    }
    return box;
  }

  private render(): void {
    if (!this.open) return;
    const sheet = document.createElement('div');
    sheet.className = 'ui-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', t('settings'));

    const head = document.createElement('div');
    head.className = 'ui-sheet-head';
    const title = document.createElement('div');
    title.className = 'ui-sheet-title';
    title.textContent = t('settings');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ui-btn ui-tool ui-round';
    close.innerHTML = `<span class="ui-icon">${ICONS.close}</span>`;
    close.setAttribute('aria-label', t('close'));
    close.addEventListener('click', () => this.hide());
    head.append(title, close);

    // Sound: a switch.
    const on = !sound.muted;
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'ui-switch';
    sw.dataset.sfx = 'none';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', t('sound'));
    sw.innerHTML = '<span class="ui-switch-knob"></span>';
    sw.addEventListener('click', () => {
      sound.engine.unlock();
      const muted = sound.engine.toggleMuted();
      if (!muted) sound.tap();
      this.render();
    });

    // Music: a slider.
    const range = document.createElement('input');
    range.type = 'range';
    range.className = 'ui-range';
    range.min = '0';
    range.max = '100';
    range.step = '5';
    range.value = String(Math.round(sound.engine.musicVolume * 100));
    range.disabled = !on;
    range.setAttribute('aria-label', t('music'));
    range.style.setProperty('--fill', `${range.value}%`);
    range.addEventListener('input', () => {
      range.style.setProperty('--fill', `${range.value}%`);
      sound.engine.unlock();
      sound.engine.setMusicVolume(Number(range.value) / 100);
    });

    const langs: Option<Lang>[] = [
      { value: 'en', label: () => 'English' },
      { value: 'sl', label: () => 'Slovenščina' },
    ];
    const q = (k: StringKey) => () => t(k);
    const qualities: Option<QualityChoice>[] = [
      { value: 'auto', label: q('qualityAuto') },
      { value: 'low', label: q('qualityLow') },
      { value: 'medium', label: q('qualityMedium') },
      { value: 'high', label: q('qualityHigh') },
    ];
    const looks: Option<Look>[] = [
      { value: 'next', label: q('lookNext') },
      { value: 'classic', label: q('lookClassic') },
    ];

    sheet.append(
      head,
      this.row(t('sound'), sw),
      this.row(t('music'), range),
      this.row(t('language'), this.segmented(langs, getLang(), (v) => setLang(v), t('language'))),
      this.row(t('quality'), this.segmented(qualities, this.handlers.quality(), (v) => this.handlers.setQuality(v), t('quality'))),
      this.row(t('look'), this.segmented(looks, this.handlers.look(), (v) => this.handlers.setLook(v), t('look'))),
    );
    this.root.replaceChildren(sheet);
  }
}
