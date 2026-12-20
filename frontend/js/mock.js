/**
 * Fake API for working on the interface without logging in: open index.html?mock.
 * Same interface as api.js. Data: matchday 16 with kickoffs relative to now, invented players.
 */
import { ApiError } from './api.js';

export { ApiError };

let stored = 'mock';
export const session = { get: () => stored, set: (t) => { stored = t; }, clear: () => { stored = null; } };

const H = 3600000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const crest = (id) => `https://crests.football-data.org/${id}.png`;
const PLAYERS = ['Ale', 'Andrea', 'Paolo', 'Simone', 'Matteo', 'Fede', 'Teo', 'Nico', 'Sam'].map((n) => ({ userId: n.toLowerCase(), nickname: n }));

const match = (id, home, hc, away, ac, kickoff, status, goals, mine, others) => ({
  matchId: id, kickoffUtc: iso(kickoff), lockAtUtc: iso(kickoff), status, locked: kickoff <= now || ['FINISHED', 'IN_PLAY'].includes(status),
  homeTeam: home, awayTeam: away, homeCrest: crest(hc), awayCrest: crest(ac),
  homeGoals: goals ? goals[0] : null, awayGoals: goals ? goals[1] : null,
  myPrediction: mine ? { predHome: mine[0], predAway: mine[1], points: goals ? mine[2] : null } : null,
  others: kickoff <= now ? others.map(([u, h, a, p]) => ({ userId: u, nickname: u.charAt(0).toUpperCase() + u.slice(1), predHome: h, predAway: a, points: goals ? p : null })) : null,
});
const OTHERS = [['andrea', 2, 1, 0], ['paolo', 1, 1, 3], ['simone', 2, 2, 1], ['teo', 0, 0, 1], ['sam', 2, 2, 1], ['matteo', 1, 2, 0], ['fede', 3, 1, 0]];

// Matchday 15: every match over and every sign right, so it is a perfect matchday.
const perfectDay = () => ({
  matchday: 15, phase: 'Apertura', perfect: 30,
  matches: Array.from({ length: 10 }, (_, i) => match(150 + i, 'Casa', 98 + i, 'Ospite', 108 - i, now - (8 * 24 - i * 5) * H, 'FINISHED', [1, 0], [i % 3 ? 2 : 1, 0, i % 3 ? 1 : 3], OTHERS)),
});

const matchday = (n) => (n === 15 ? perfectDay() : {
  matchday: n,
  phase: n <= 19 ? 'Apertura' : 'Clausura',
  perfect: null,
  matches: [
    match(1, 'Frosinone', 470, 'Lazio', 110, now - 50 * H, 'FINISHED', [2, 6], [2, 3, 1], OTHERS),
    match(2, 'Lecce', 5890, 'Inter', 108, now - 47 * H, 'FINISHED', [1, 5], [0, 3, 1], OTHERS),
    match(3, 'Sassuolo', 471, 'Parma', 112, now - 27 * H, 'FINISHED', [4, 1], [2, 0, 1], OTHERS),
    match(4, 'Milan', 98, 'Como', 7397, now - 24 * H, 'FINISHED', [1, 1], [1, 1, 3], OTHERS),
    match(5, 'Roma', 100, 'Juventus', 109, now - 21 * H, 'FINISHED', [0, 3], [2, 0, 0], OTHERS),
    match(6, 'Fiorentina', 99, 'Bologna', 103, now - 0.6 * H, 'IN_PLAY', null, [2, 0], OTHERS),
    match(7, 'Torino', 586, 'Cagliari', 104, now + 1.7 * H, 'TIMED', null, [1, 0], OTHERS),
    match(8, 'Venezia', 454, 'Monza', 5911, now + 40 * 24 * H, 'TIMED', null, null, OTHERS), // rescheduled: a "recupero" day
    match(9, 'Genoa', 107, 'Udinese', 115, now + 4.7 * H, 'TIMED', null, null, OTHERS),
    match(10, 'Atalanta', 102, 'Napoli', 113, now + 7.4 * H, 'TIMED', null, null, OTHERS),
  ],
});

const ROWS = [['Andrea', 123, 22, 79, 0], ['Ale', 122, 15, 78, 1], ['Paolo', 115, 15, 85, 0], ['Simone', 108, 16, 76, 2], ['Matteo', 105, 14, 77, 0],
  ['Fede', 101, 14, 73, 0], ['Teo', 91, 11, 69, 0], ['Nico', 12, 1, 9, 0], ['Sam', 4, 0, 4, 0]];
const table = (name, factor) => ({
  name, rows: ROWS.map(([n, p, e, s, b], i) => ({ pos: i + 1, nickname: n, points: Math.round(p * factor), exact: Math.round(e * factor), signs: Math.round(s * factor), bonus: factor === 1 ? b : 0, me: n === 'Ale' })),
});
const leaderboard = { tables: [table('Generale', 1), table('Apertura', 1), table('Clausura', 0)] };
const days = new Map();
let avatars = {};

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export const call = async (action, payload = {}) => JSON.parse(JSON.stringify(await answer(action, payload)));

const answer = async (action, payload) => {
  await sleep(450);
  const md = (n) => { if (!days.has(n)) days.set(n, matchday(n)); return days.get(n); };
  switch (action) {
    case 'bootstrap':
      return {
        me: { userId: 'ale', nickname: 'Ale', role: 'player', avatar: null, avatarVer: PLAYERS[0].avatarVer || null },
        config: { appTitle: 'Pronostici Serie A', season: 2026, pointsSign: 1, pointsExact: 2, perfectMatchdayPoints: 30, lockMinutesBeforeKickoff: 0 },
        phases: [{ phase: 'Apertura', fromMatchday: 1, toMatchday: 19 }, { phase: 'Clausura', fromMatchday: 20, toMatchday: 38 }],
        players: PLAYERS, currentMatchday: 16, lastMatchday: 38, matchday: md(payload.matchday || 16), leaderboard, serverTimeUtc: iso(Date.now()),
      };
    case 'getMatchday': return { ...md(payload.matchday), serverTimeUtc: iso(Date.now()) };
    case 'getMatchdays': {
      const list = [];
      for (let n = payload.from; n <= payload.to; n++) list.push(md(n));
      return { matchdays: list, serverTimeUtc: iso(Date.now()) };
    }
    case 'getLeaderboard': return leaderboard;
    case 'savePrediction': // 20 home goals simulates a refused save, to try the rollback
      if (payload.predHome === 20) throw new ApiError('LOCKED', 'Pronostico chiuso');
      return { ...payload, updatedAt: iso(Date.now()) };
    case 'saveAvatar': {
      const image = payload.image || '';
      const ver = image ? String(image.length) : null;
      avatars = image ? { ...avatars, ale: image } : Object.fromEntries(Object.entries(avatars).filter(([k]) => k !== 'ale'));
      PLAYERS[0].avatarVer = ver;
      return { avatar: null, avatarVer: ver, image: image || null };
    }
    case 'getAvatars': return avatars;
    default: throw new Error(`mock: ${action}`);
  }
};
