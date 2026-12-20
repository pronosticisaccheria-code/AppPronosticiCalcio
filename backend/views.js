/**
 * Responses for bootstrap and getMatchday. Other players' predictions are included
 * only for locked matches (THINKING D-11).
 */
const Views = (() => {
  const CONFIG_KEYS = ['appTitle', 'season', 'pointsSign', 'pointsExact', 'perfectMatchdayPoints', 'lockMinutesBeforeKickoff'];

  const toIso = (ms) => (ms === null ? null : new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'));

  /**
   * Pure: same rule as the sheet formulas (Scoring): every match not CANCELLED has a result and the
   * user's sign is right (points > 0, since an exact result is also a right sign).
   */
  const isPerfect = (list, predictions, userId, perfectPoints) => {
    if (perfectPoints === '' || perfectPoints === null || perfectPoints === undefined) return false;
    const valid = list.filter((m) => m.status !== 'CANCELLED');
    return valid.length > 0 && valid.every((m) => {
      if (m.homeGoals === null || m.awayGoals === null) return false;
      const p = predictions.find((x) => x.matchId === m.matchId && x.userId === userId);
      return Boolean(p) && Number(p.points) > 0;
    });
  };

  /** Pure: builds one matchday for `user` from already loaded data. */
  const buildMatchday = ({ matches, predictions, nicknames, lockMinutes, perfectPoints }, user, matchday, nowMs) => {
    const list = matches
      .filter((m) => m.matchday === matchday)
      .sort((a, b) => (a.kickoffUtc < b.kickoffUtc ? -1 : a.kickoffUtc > b.kickoffUtc ? 1 : a.matchId - b.matchId));
    return {
      matchday,
      phase: list.length ? list[0].phase : '',
      perfect: isPerfect(list, predictions, user.userId, perfectPoints) ? Number(perfectPoints) : null,
      matches: list.map((m) => {
        const locked = Matches.isLocked(m, nowMs, lockMinutes);
        const played = m.homeGoals !== null && m.awayGoals !== null;
        const ofMatch = predictions.filter((p) => p.matchId === m.matchId);
        const view = (p) => ({ predHome: p.predHome, predAway: p.predAway, points: played ? p.points : null });
        const mine = ofMatch.find((p) => p.userId === user.userId);
        return {
          matchId: m.matchId,
          kickoffUtc: m.kickoffUtc,
          lockAtUtc: toIso(Matches.lockAtMs(m, lockMinutes)),
          status: m.status,
          locked,
          homeTeam: m.homeTeam,
          awayTeam: m.awayTeam,
          homeCrest: m.homeCrest,
          awayCrest: m.awayCrest,
          homeGoals: m.homeGoals,
          awayGoals: m.awayGoals,
          myPrediction: mine ? view(mine) : null,
          others: locked
            ? ofMatch.filter((p) => p.userId !== user.userId)
              .map((p) => ({ userId: p.userId, nickname: nicknames[p.userId] || p.userId, ...view(p) }))
            : null,
        };
      }),
    };
  };

  const loadContext = () => {
    const s = Store.get();
    const nicknames = Object.fromEntries(s.users.map((u) => [u.userId, u.nickname]));
    return {
      cfg: s.config, phases: s.phases, leaderboard: s.leaderboard, storico: s.storico || [],
      players: s.users.filter((u) => u.active).map((u) => ({ userId: u.userId, nickname: u.nickname, avatar: u.avatar || null, avatarVer: u.avatarVer || null })),
      matches: s.matches, predictions: s.predictions, nicknames, lockMinutes: s.config.lockMinutesBeforeKickoff,
      perfectPoints: s.config.perfectMatchdayPoints,
    };
  };

  const lastMatchday = (matches) => (matches.length ? Math.max(...matches.map((m) => m.matchday)) : 1);

  const checkMatchday = (value, last) => {
    if (!Number.isInteger(value) || value < 1 || value > last) Api.fail('VALIDATION', `Giornata non valida (1-${last})`);
    return value;
  };

  const matchday = (user, payload) => {
    const ctx = loadContext();
    const md = checkMatchday(payload.matchday, lastMatchday(ctx.matches));
    return { ...buildMatchday(ctx, user, md, Date.now()), serverTimeUtc: Api.nowIso() };
  };

  const MAX_MATCHDAYS = 7;

  /** getMatchdays: several matchdays in one request (the app preloads current ±3). */
  const matchdays = (user, payload) => {
    const ctx = loadContext();
    const last = lastMatchday(ctx.matches);
    const from = checkMatchday(payload.from, last);
    const to = checkMatchday(payload.to, last);
    if (to < from || to - from + 1 > MAX_MATCHDAYS) Api.fail('VALIDATION', `Al massimo ${MAX_MATCHDAYS} giornate per richiesta`);
    const now = Date.now();
    const list = [];
    for (let n = from; n <= to; n++) list.push(buildMatchday(ctx, user, n, now));
    return { matchdays: list, serverTimeUtc: Api.nowIso() };
  };

  /**
   * Pure: points of every active player matchday by matchday, up to the last matchday with a result
   * (same rule as the sheet: a perfect matchday is worth perfectPoints instead of its sum).
   * exact[i] = exact results in matchday i+1 (used to break ties in the race, like the leaderboard).
   */
  const buildHistory = ({ matches, predictions, players, cfg }) => {
    const played = matches.filter((m) => m.homeGoals !== null && m.awayGoals !== null);
    const last = played.length ? Math.max(...played.map((m) => m.matchday)) : 0;
    const byKey = new Map(predictions.map((p) => [`${p.userId}|${p.matchId}`, p]));
    const exactPoints = Number(cfg.pointsSign) + Number(cfg.pointsExact);
    const perfectPoints = cfg.perfectMatchdayPoints;
    const perfectOn = perfectPoints !== '' && perfectPoints !== null && perfectPoints !== undefined;
    const ofMatchday = Array.from({ length: last }, (_, i) => matches.filter((m) => m.matchday === i + 1));
    return {
      lastMatchday: last,
      players: players.map((u) => {
        const out = { userId: u.userId, nickname: u.nickname, points: [], exact: [], perfect: [] };
        ofMatchday.forEach((list, i) => {
          let sum = 0;
          let exact = 0;
          list.forEach((m) => {
            const p = byKey.get(`${u.userId}|${m.matchId}`);
            if (!p || m.homeGoals === null || m.awayGoals === null) return;
            const pts = Number(p.points) || 0;
            sum += pts;
            if (pts >= exactPoints) exact += 1;
          });
          const valid = list.filter((m) => m.status !== 'CANCELLED');
          const perfect = perfectOn && valid.length > 0 && valid.every((m) => {
            const p = byKey.get(`${u.userId}|${m.matchId}`);
            return m.homeGoals !== null && m.awayGoals !== null && Boolean(p) && Number(p.points) > 0;
          });
          if (perfect) out.perfect.push(i + 1);
          out.points.push(perfect ? Number(perfectPoints) : sum);
          out.exact.push(exact);
        });
        return out;
      }),
    };
  };

  /** getHistory: the race (players' points per matchday) for the Gara page. */
  const history = () => {
    const ctx = loadContext();
    return { ...buildHistory(ctx), phases: ctx.phases, serverTimeUtc: Api.nowIso() };
  };

  const bootstrap = (user, payload) => {
    const ctx = loadContext();
    const last = lastMatchday(ctx.matches);
    const current = Matches.currentMatchday(ctx.matches);
    const md = payload.matchday === undefined ? current : checkMatchday(payload.matchday, last);
    return {
      me: { userId: user.userId, nickname: user.nickname, role: user.role, avatar: user.avatar || null, avatarVer: user.avatarVer || null },
      config: Object.fromEntries(CONFIG_KEYS.map((k) => [k, ctx.cfg[k] === undefined ? '' : ctx.cfg[k]])),
      phases: ctx.phases,
      players: ctx.players,
      currentMatchday: current,
      lastMatchday: last,
      matchday: buildMatchday(ctx, user, md, Date.now()),
      leaderboard: { ...Leaderboard.forUser(ctx.leaderboard, user), hall: Season.hall(ctx.storico) },
      seasonClosed: Season.closedSeasons(ctx.storico).has(Number(ctx.cfg.season)), // summer: season over, next not loaded yet
      serverTimeUtc: Api.nowIso(),
    };
  };

  return { buildMatchday, isPerfect, buildHistory, history, matchday, bootstrap, matchdays };
})();
