import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sleeveShockRecoveryWorthwhile} from '../sleeve-development-policy.js';

test('shocked sleeves recover outright while it beats shock-scaled work over the horizon', () => {
 // BN14: about 79 shock expected when the gang forms.
 assert.equal(sleeveShockRecoveryWorthwhile({shock:79}),true);
 assert.equal(sleeveShockRecoveryWorthwhile({shock:40}),true);
 // Break-even near 33 over 24 h: 0.02*shock vs 1-shock/100.
 assert.equal(sleeveShockRecoveryWorthwhile({shock:34}),true);
 assert.equal(sleeveShockRecoveryWorthwhile({shock:33}),false);
 assert.equal(sleeveShockRecoveryWorthwhile({shock:10}),false);
 // A short horizon leaves too little time to collect the benefit.
 assert.equal(sleeveShockRecoveryWorthwhile({shock:79,horizonSeconds:3600}),false);
 for(const shock of [0,NaN,-1,101])assert.equal(sleeveShockRecoveryWorthwhile({shock}),false);
});

test('sleeve.js applies the recovery test after Bladeburner support and never during gang karma', () => {
 const s=readFileSync(new URL('../sleeve.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
 const support=s.indexOf("if(bladeburnerSupportSleeves.has(i))return"),check=s.indexOf('sleeveShockRecoveryWorthwhile({shock:sleeve.shock');
 assert.ok(support>0&&check>support);
 assert.match(s,/if\(Number\(options\['shock-recovery-horizon-hours'\]\)>0&&sleeve\.shock>0\)\{\n\s*const karmaPending=[^\n]*\n\s*if\(!karmaPending&&sleeveShockRecoveryWorthwhile/);
});
