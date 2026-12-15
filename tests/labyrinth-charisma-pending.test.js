import test from 'node:test';
import assert from 'node:assert/strict';
import {main as manager} from '../darknet-manager.js';

function fixture({goal=null, survey=null}={}) {
  const now = Date.now();
  const files = new Map([
    ['tasks/automation-maintenance.json', JSON.stringify({ownerPid: 7, expiresAt: now + 60000, scripts: ['darknet-manager.js']})],
  ]);
  if (goal) files.set('tasks/dnet-charisma-goal.json', JSON.stringify(goal(now)));
  if (survey) files.set('tasks/dnet-survey-origin.json', JSON.stringify(survey(now)));
  const printed = [];
  let sleeps = 0;
  const ns = {
    pid: 991,
    args: [],
    getScriptName: () => 'darknet-manager.js',
    getHostname: () => 'home',
    disableLog() {},
    read: file => files.get(file) || '',
    write: async (file, text) => { files.set(file, text); },
    rm: async file => files.delete(file),
    ls: (host, pattern = '') => [...files.keys()].filter(name => name.includes(pattern)),
    fileExists: () => false,
    scp: async () => true,
    ps: host => host === 'origin' ? [{pid: 5, filename: 'darknet-node.js'}] : [],
    isRunning: pid => pid === 7,
    getPlayer: () => ({skills: {charisma: 1852}}),
    getResetInfo: () => ({lastNodeReset: 1, lastAugReset: 2}),
    getMoneySources: () => ({sinceInstall: {}}),
    hasTorRouter: () => true,
    getServerMaxRam: () => 16,
    getServerUsedRam: () => 16,
    getScriptRam: () => 0,
    print: line => printed.push(String(line)),
    sleep: async () => {
      if (++sleeps >= 1) files.set('remote-control/paused/darknet-manager.js.txt', 'true');
    },
    dnet: {
      probe: () => [],
      getServerDetails: () => ({isOnline: false}),
      getStasisLinkedServers: () => [],
      getStasisLinkLimit: () => 0,
      getServerRequiredCharismaLevel: () => 0,
    },
  };
  return {ns, files, printed};
}

const target = files => files.has('tasks/dnet-labyrinth-target.json') ? JSON.parse(files.get('tasks/dnet-labyrinth-target.json')) : null;
const goalAt = now => ({version: 1, state: 'target', ownerPid: 1, nodeReset: 1, augReset: 2, at: now, expiresAt: now + 90000, host: 'lab', target: 2500, current: 1852});

test('a charisma-blocked labyrinth from the charisma goal is pending and persisted as the target', async () => {
  const f = fixture({goal: goalAt});
  await manager(f.ns);
  assert.equal(target(f.files)?.host, 'lab');
  assert.equal(f.printed.some(line => line.includes('TOP PRIORITY labyrinth')), true, f.printed.join('\n'));
});

test('a charisma-blocked labyrinth from scout charismaBlocked data is pending and persisted as the target', async () => {
  const f = fixture({
    survey: now => ({
      host: 'origin', pid: 5, at: now, version: 1, modelId: 'unknown', rooted: false,
      charismaBlocked: [{host: 'lab', modelId: '(The Labyrinth)', required: 2500, at: now}],
    }),
  });
  await manager(f.ns);
  assert.equal(target(f.files)?.host, 'lab');
  assert.equal(f.printed.some(line => line.includes('TOP PRIORITY labyrinth')), true, f.printed.join('\n'));
});

test('no labyrinth goal or charismaBlocked host leaves labyrinth pending state unchanged', async () => {
  const f = fixture({goal: now => ({...goalAt(now), host: null})});
  await manager(f.ns);
  assert.equal(target(f.files), null);
  assert.equal(f.printed.some(line => line.includes('TOP PRIORITY labyrinth')), false, f.printed.join('\n'));
});
