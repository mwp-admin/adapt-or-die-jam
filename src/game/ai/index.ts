// Enemy AI: brains (chaser, spitter, ...), germ spawning. Owner: vex.
export { attachBrain, brainNames, param, registerBrain, senseTarget, type Brain, type BrainContext, type BrainFactory } from './brains';
export { spawnGerm } from './spawnGerm';
import './boss';
export { pickPattern } from './boss';
