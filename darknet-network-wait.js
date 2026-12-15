export async function waitForNetworkChange(ns, ms) {
  if (typeof ns.dnet?.nextMutation !== 'function') return ns.sleep(ms);
  let mutation;
  try { mutation = ns.dnet.nextMutation(); } catch { return ns.sleep(ms); }
  if (!mutation || typeof mutation.then !== 'function') return ns.sleep(ms);
  const next = Promise.resolve(mutation).then(() => {}, () => {});
  let timer;
  try {
    return await Promise.race([next, new Promise(resolve => { timer = setTimeout(() => resolve(true), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}
