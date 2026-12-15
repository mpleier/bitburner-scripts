/** Pure parsers for Dark Net clue files and server log lines.
 *  No ns calls: the scout, coordinator and tests can all import this cheaply. */
import {passwordFormatMatches, passwordLengthMatches} from './darknet-solvers.js';

const MAX_ENTRIES = 128;
const MAX_TEXT = 100000;

export function emptyClues() {
  return {named: [], unnamed: [], hints: [], common: []};
}

function addNamed(clues, host, password) {
  if (typeof host !== 'string' || typeof password !== 'string') return;
  host = host.trim();
  if (!host || !password || host.length > 200 || password.length > 100) return;
  if (clues.named.length >= MAX_ENTRIES) return;
  if (!clues.named.some(row => row.host === host && row.password === password)) clues.named.push({host, password});
}

function addUnnamed(clues, password) {
  if (typeof password !== 'string' || !password || password.length > 100) return;
  if (clues.unnamed.length >= MAX_ENTRIES || clues.unnamed.includes(password)) return;
  clues.unnamed.push(password);
}

function addHint(clues, host, first, second) {
  if (typeof first !== 'string' || typeof second !== 'string' || !first || !second || first.length > 16 || second.length > 16) return;
  host = typeof host === 'string' && host.trim() ? host.trim() : null;
  if (clues.hints.length >= MAX_ENTRIES) return;
  if (clues.hints.some(row => row.host === host && row.chars[0] === first && row.chars[1] === second)) return;
  clues.hints.push({host, chars: [first, second]});
}

function addCommon(clues, passwords) {
  for (const password of passwords) {
    if (typeof password !== 'string' || !password || password.length > 100) continue;
    if (clues.common.length >= MAX_ENTRIES || clues.common.includes(password)) continue;
    clues.common.push(password);
  }
}

/** Merge parsed clues into an existing set, sanitizing fields from untrusted reports. */
export function mergeClues(target, source) {
  if (!target || typeof target !== 'object') target = emptyClues();
  if (!source || typeof source !== 'object') return target;
  for (const field of ['named', 'unnamed', 'hints', 'common']) if (!Array.isArray(target[field])) target[field] = [];
  if (Array.isArray(source.named)) for (const row of source.named.slice(0, MAX_ENTRIES)) if (row && typeof row === 'object') addNamed(target, row.host, row.password);
  if (Array.isArray(source.unnamed)) for (const value of source.unnamed.slice(0, MAX_ENTRIES)) addUnnamed(target, value);
  if (Array.isArray(source.hints)) for (const row of source.hints.slice(0, MAX_ENTRIES)) {
    if (row && typeof row === 'object' && Array.isArray(row.chars) && row.chars.length >= 2) addHint(target, row.host, row.chars[0], row.chars[1]);
  }
  if (Array.isArray(source.common)) addCommon(target, source.common.slice(0, MAX_ENTRIES));
  return target;
}

const connectingHint = /^Connecting to\s+(.+?)\s+with password '(.*?)'\.\.\./;
const serverClue = /^Server:\s*(.+?)\s+Password:\s*"(.*)"$/;
const rememberClue = /^Remember this password:\s*(.*)$/;
const commonClue = /^Some common passwords include (.*)$/;
const namedCharsClue = /^The password for\s+(.+?)\s+contains\s+(\S)\s+and\s+(\S)$/;
const connectingLog = /^Connecting to\s+(.+):(\S*)\s+\.\.\.$/;
const passcodeLog = /^Logging in with passcode:\s*(\S+)\s+\.\.\.$/;
const dashedLog = /^--(.*?)--$/;
const genericHintPatterns = [
  /^There's definitely a (\S) and a (\S)\.\.\.$/,
  /^I can see a (\S) and a (\S)\.$/,
  /^I must use (\S) & (\S)!$/,
  /^Did it have a (\S) and a (\S)\?$/,
  /^Note to self: (\S) and (\S) are important\.$/,
  /^I think (\S) with (\S) is key\.$/,
  /^I need to remember (\S) 'n (\S)\.$/,
  /^Theres a (\S), and maybe a (\S)\.\.\.$/,
];

function parseLine(clues, rawLine, host) {
  const line = rawLine.trim();
  if (!line || line.length > 20000) return;
  let match = commonClue.exec(line);
  if (match) {
    addCommon(clues, match[1].split(',').map(word => word.trim()));
    return;
  }
  match = serverClue.exec(line);
  if (match) {
    addNamed(clues, match[1], match[2]);
    return;
  }
  match = rememberClue.exec(line);
  if (match) {
    addUnnamed(clues, match[1].trim());
    return;
  }
  match = namedCharsClue.exec(line);
  if (match) {
    addHint(clues, match[1], match[2], match[3]);
    return;
  }
  match = connectingLog.exec(line);
  if (match) {
    addNamed(clues, match[1], match[2]);
    return;
  }
  match = connectingHint.exec(line);
  if (match) {
    addNamed(clues, match[1], match[2]);
    return;
  }
  match = passcodeLog.exec(line);
  if (match) {
    if (typeof host === 'string' && host.trim()) addNamed(clues, host, match[1]);
    else addUnnamed(clues, match[1]);
    return;
  }
  match = dashedLog.exec(line);
  if (match) {
    addUnnamed(clues, match[1]);
    return;
  }
  for (const pattern of genericHintPatterns) {
    match = pattern.exec(line);
    if (match) {
      addHint(clues, host, match[1], match[2]);
      return;
    }
  }
}

/** Parse one clue file or one log message (multiple lines are accepted). */
export function parseClueText(text, {host = null} = {}) {
  const clues = emptyClues();
  if (typeof text !== 'string') {
    if (Array.isArray(text) || (text && typeof text === 'object')) return parseLogClues(text, {host});
    return clues;
  }
  const bounded = text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
  for (const line of bounded.split(/\r\n|\n|\r/)) parseLine(clues, line, host);
  return clues;
}

function parseLogEntry(clues, entry, host) {
  if (!entry) return;
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    if (trimmed.startsWith('{')) {
      try {
        parseLogEntry(clues, JSON.parse(trimmed), host);
        return;
      } catch { /* plain log text */ }
    }
    mergeClues(clues, parseClueText(entry, {host}));
    return;
  }
  if (typeof entry !== 'object') return;
  const message = entry.message;
  if (typeof message === 'string') {
    mergeClues(clues, parseClueText(message, {host}));
  } else if (message && typeof message === 'object' && typeof message.message === 'string') {
    mergeClues(clues, parseClueText(message.message, {host}));
  } else if (typeof entry.text === 'string') {
    mergeClues(clues, parseClueText(entry.text, {host}));
  } else if (typeof entry.line === 'string') {
    mergeClues(clues, parseClueText(entry.line, {host}));
  }
}

/** Parse Heartbleed log captures: JSON log records, objects or raw strings. */
export function parseLogClues(logs, {host = null} = {}) {
  const clues = emptyClues();
  const entries = Array.isArray(logs) ? logs : (logs == null ? [] : [logs]);
  for (const entry of entries.slice(0, 200)) parseLogEntry(clues, entry, host);
  return clues;
}

/** A 2-char hint requires both characters (and two copies when they are equal). */
export function matchesCharHint(password, chars) {
  if (!Array.isArray(chars) || chars.length < 2) return true;
  const [first, second] = chars;
  if (typeof first !== 'string' || typeof second !== 'string' || !first || !second) return true;
  const text = String(password);
  if (first === second) return [...text].filter(char => char === first).length >= (first === second ? 2 : 1);
  return text.includes(first) && text.includes(second);
}

/** Hints named for another host and generic clues never filter this host. */
export function clueHintsMatch(clues, host, password) {
  for (const hint of clues?.hints || []) {
    if (!hint || !Array.isArray(hint.chars)) continue;
    if (hint.host) {
      if (hint.host !== host) continue;
    }
    if (!matchesCharHint(password, hint.chars)) return false;
  }
  return true;
}

/** Unnamed and common clue passwords matching a locked neighbour's shape and hints. */
export function clueCandidatePasswords(clues, details, host = null) {
  if (!clues) return [];
  const candidates = [];
  const seen = new Set();
  const consider = value => {
    if (typeof value !== 'string' || !value || seen.has(value)) return;
    if (!passwordLengthMatches(details, value) || !passwordFormatMatches(details, value)) return;
    if (!clueHintsMatch(clues, host, value)) return;
    seen.add(value);
    candidates.push(value);
  };
  for (const value of clues.unnamed || []) consider(value);
  for (const value of clues.common || []) consider(value);
  return candidates;
}

/** Filter the full candidate list (words, model guesses, clues) through known 2-char hints. */
export function filterClueCandidates(candidates, clues, host = null) {
  if (!Array.isArray(candidates)) return [];
  if (!clues?.hints?.length) return candidates.slice();
  return candidates.filter(value => clueHintsMatch(clues, host, value));
}
