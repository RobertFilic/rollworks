/** The mute / unmute button, shared by the game's top bar and the home screen. */
import { sound } from '../audio/sound';
import { onLangChange, t } from './i18n';

export function createSoundButton(extraClass = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `ui-btn ui-sound ${extraClass}`.trim();
  // The tap sound is the sound itself (a pop when turning it on); muting is silent.
  b.dataset.sfx = 'none';
  const refresh = (): void => {
    const on = !sound.muted;
    b.textContent = on ? '🔊' : '🔇';
    b.setAttribute('aria-label', on ? t('soundOn') : t('soundOff'));
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? t('soundOn') : t('soundOff');
  };
  b.addEventListener('click', () => {
    sound.engine.unlock();
    const muted = sound.engine.toggleMuted();
    if (!muted) sound.tap();
  });
  sound.engine.onChange(refresh);
  onLangChange(refresh);
  refresh();
  return b;
}
