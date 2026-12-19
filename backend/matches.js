/**
 * Reading Matches and Phases, lock rule and current matchday (THINKING D-19).
 * isLocked and currentMatchday are pure.
 */
const Matches = (() => {
  const CLOSED_STATUSES = ['IN_PLAY', 'PAUSED', 'FINISHED', 'AWARDED', 'SUSPENDED', 'CANCELLED'];
  const DONE_STATUSES = ['FINISHED', 'AWARDED', 'CANCELLED', 'POSTPONED'];

  const iso = (v) => (v instanceof Date ? v.toISOString().replace(/\.\d{3}Z$/, 'Z') : String(v || ''));
  const goals = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

  const load = () => {
    const { rows, col: c } = Sheets.readRange('Matches');
    return rows.filter((r) => r[c.matchId] !== '').map((r) => ({
      matchId: Number(r[c.matchId]),
      matchday: Number(r[c.matchday]),
      kickoffUtc: iso(r[c.kickoffUtc]),
      status: String(r[c.status] || ''),
      homeTeam: String(r[c.homeTeam]),
      awayTeam: String(r[c.awayTeam]),
      homeCrest: String(r[c.homeCrest] || ''),
      awayCrest: String(r[c.awayCrest] || ''),
      homeGoals: goals(r[c.homeGoals]),
      awayGoals: goals(r[c.awayGoals]),
      phase: c.phase === undefined ? '' : String(r[c.phase] || ''),
    }));
  };

  const phases = () => Sheets.readObjects('Phases').map((p) => ({
    phase: String(p.phase), fromMatchday: Number(p.fromMatchday), toMatchday: Number(p.toMatchday),
  }));

  /** Time (ms) at which predictions close, or null if the kickoff is unknown. */
  const lockAtMs = (match, lockMinutes) => {
    const t = Date.parse(match.kickoffUtc);
    return Number.isNaN(t) ? null : t - (Number(lockMinutes) || 0) * 60000;
  };

  const isLocked = (match, nowMs, lockMinutes) => {
    if (match.status === 'POSTPONED') return false;
    if (CLOSED_STATUSES.includes(match.status)) return true;
    const at = lockAtMs(match, lockMinutes);
    return at !== null && nowMs >= at;
  };

  /** Lowest matchday with matches still to be played (postponed/cancelled ignored); last matchday otherwise. */
  const currentMatchday = (matches) => {
    const pending = matches.filter((m) => !DONE_STATUSES.includes(m.status)).map((m) => m.matchday);
    if (pending.length) return Math.min(...pending);
    return matches.length ? Math.max(...matches.map((m) => m.matchday)) : 1;
  };

  return { load, phases, lockAtMs, isLocked, currentMatchday };
})();
