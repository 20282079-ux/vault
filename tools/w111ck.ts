import { VaultSim, C } from '../src/sim';
console.log(`before reset: swing ${C.SWING_IDEAL.toFixed(4)} turn ${C.TURN_IDEAL.toFixed(4)} bar ${C.BAR_H}`);
const s = new VaultSim();
s.reset();
console.log(`after reset:  swing ${C.SWING_IDEAL.toFixed(4)} turn ${C.TURN_IDEAL.toFixed(4)} clockK ${(C.SWING_IDEAL / 0.4).toFixed(4)}`);
