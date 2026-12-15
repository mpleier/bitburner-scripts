const DEFAULT_DELAY_FUNCTIONS = [
  'sleep', 'hack', 'grow', 'weaken', 'share',
  'dnet.authenticate', 'dnet.heartbleed', 'dnet.setStasisLink',
  'dnet.induceServerMigration', 'dnet.memoryReallocation',
  'dnet.phishingAttack', 'dnet.labreport', 'dnet.labradar',
];

export function createNsConcurrencyMock(base, options = {}) {
  const delayFunctions = new Set(options.delayFunctions ?? DEFAULT_DELAY_FUNCTIONS);
  const exemptFunctions = new Set(options.exemptFunctions ?? ['asleep']);
  const violations = [];
  let runningFn = '';
  let killed = false;

  function wrap(fn, path, name) {
    return function wrappedNsCall(...args) {
      if (killed) {
        const error = new Error(`Netscript script already killed (tried ${name})`);
        error.code = 'SCRIPT_DEATH';
        throw error;
      }
      if (runningFn && !exemptFunctions.has(name)) {
        const error = new Error(
          'Concurrent calls to Netscript functions are not allowed! ' +
          `Currently running: ${runningFn}; Tried to run: ${name}`,
        );
        error.code = 'CONCURRENCY';
        violations.push({ runningFn, tried: name, path });
        killed = true;
        throw error;
      }
      const result = fn.apply(this, args);
      if (result && typeof result.then === 'function' && (delayFunctions.has(path) || delayFunctions.has(name))) {
        runningFn = name;
        const release = () => { if (runningFn === name) runningFn = ''; };
        result.then(release, release);
      }
      return result;
    };
  }

  function wrapObject(object, prefix = '') {
    const copy = {};
    for (const [key, value] of Object.entries(object)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'function') copy[key] = wrap(value, path, key);
      else if (value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype) {
        copy[key] = wrapObject(value, path);
      } else copy[key] = value;
    }
    return copy;
  }

  const ns = wrapObject(base);
  return {
    ns,
    violations,
    state: {
      get runningFn() { return runningFn; },
      get killed() { return killed; },
    },
  };
}
