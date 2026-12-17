import type { Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { registerHitstop, registerSfx, registerShake, registerVfx } from './feel';
import { registerEngulf } from './engulf';
import { registerLob, registerZone } from './lob';
import { registerHitbox, registerProjectile, registerRing } from './projectile';
import { registerDamageSelf, registerStatus } from './status';
import { registerShockwave, registerSwing } from './swing';
import { registerSummon } from './summon';

/** ivy's effect building blocks. Add new types here, never as special cases in skills. */
export function registerCombatEffects(reg: Registry, combat: CombatWorld): void {
  registerSwing(reg, combat);
  registerShockwave(reg, combat);
  registerHitstop(reg);
  registerShake(reg, combat);
  registerVfx(reg, combat);
  registerSfx(reg, combat);
  registerStatus(reg);
  registerDamageSelf(reg);
  registerProjectile(reg, combat);
  registerHitbox(reg, combat);
  registerRing(reg, combat);
  registerLob(reg, combat);
  registerZone(reg, combat);
  registerEngulf(reg, combat);
  registerSummon(reg, combat);
}
