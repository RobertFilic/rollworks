/**
 * Plays the named effects (see src/build/eventFx.ts) on the scene, camera and marble. This is the
 * only place that knows what "launch" or "splash" looks like; the simulation never hears of it.
 */
import { MARBLE_RADIUS, WATER_LEVEL } from '../core/constants';
import type { SimEvent } from '../core/types';
import { reducedMotion } from '../build/motion';
import type { FxName } from '../build/eventFx';
import type { RunCamera, Shake, SlowMo } from '../camera/runCamera';
import type { GameScene } from './scene';

export class RunFx {
  constructor(
    private readonly gs: GameScene,
    private readonly cam: RunCamera,
    private readonly shake: Shake,
    private readonly slow: SlowMo,
    private readonly lowQuality: () => boolean,
  ) {}

  /** Sink for EventFx. */
  readonly handle = (fx: FxName, ev: SimEvent): void => {
    const { gs } = this;
    const p = ev.pos;
    const calm = reducedMotion();
    switch (fx) {
      case 'cannon-recoil':
        gs.pulseMachine(ev.pieceId, 'launch');
        break;
      case 'smoke': {
        const pl = gs.placementOf(ev.pieceId);
        const a = -Math.PI / 6 + (pl ? pl.rot : 0) * (Math.PI / 3);
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        gs.particles.smoke(p.x + dx * 0.5, p.y + 0.12, p.z + dz * 0.5, dx, dz, calm, gs.towardCamera());
        break;
      }
      case 'shake':
        if (!calm && !this.lowQuality()) this.shake.kick(ev.kind === 'hit-wall' ? 0.07 : 0.075);
        break;
      case 'slowmo':
        this.slow.trigger();
        break;
      case 'tramp-rebound':
        gs.pulseMachine(ev.pieceId, 'bounce');
        gs.particles.boing(p.x, p.y - MARBLE_RADIUS, p.z);
        break;
      case 'lift-spin':
        gs.setLiftBusy(ev.pieceId, true);
        break;
      case 'lift-idle':
        gs.setLiftBusy(ev.pieceId, false);
        break;
      case 'catcher-swirl':
        gs.pulseMachine(ev.pieceId, 'catch');
        gs.particles.catchSwirl(p.x, p.y - MARBLE_RADIUS, p.z);
        break;
      case 'splash':
        gs.particles.splash(p.x, Math.max(p.y - MARBLE_RADIUS, WATER_LEVEL), p.z);
        break;
      case 'bonk':
        gs.particles.bonk(p.x, p.y, p.z);
        break;
      case 'dust':
        gs.particles.dust(p.x, p.y - MARBLE_RADIUS, p.z, 0.8);
        break;
      case 'confetti':
        gs.particles.confetti(p.x, p.y + 0.3, p.z);
        break;
      case 'squash':
        if (!calm) gs.marble.squash(Math.min(1, 0.45 + ev.speed * 0.12));
        break;
      case 'orbit':
        this.cam.startOrbit({ x: p.x, y: p.y, z: p.z });
        break;
      case 'eyes-normal':
        gs.marble.setExpression('normal');
        break;
      case 'eyes-wide':
        gs.marble.setExpression('wide');
        break;
      case 'eyes-dizzy':
        gs.marble.setExpression('dizzy');
        break;
      case 'eyes-happy':
        gs.marble.setExpression('happy');
        gs.marble.celebrate(!calm);
        break;
      case 'eyes-grumpy':
        gs.marble.setExpression('grumpy');
        break;
    }
  };
}
