/**
 * Leaderboards read from the Leaderboard sheet (computed by formulas, THINKING D-18).
 * Each sorted table starts with a title cell "Classifica <name>" in row 1, headers in row 2, data from row 3.
 */
const Leaderboard = (() => {
  const TITLE_PREFIX = 'Classifica ';
  const FIELDS = { Pos: 'pos', Giocatore: 'nickname', Punti: 'points', Esatti: 'exact', Segni: 'signs', Bonus: 'bonus' };

  /** Pure: extracts the tables from the sheet values. */
  const parse = (values, myNickname) => {
    const tables = [];
    (values[0] || []).forEach((title, j) => {
      if (typeof title !== 'string' || !title.startsWith(TITLE_PREFIX)) return;
      const cols = {};
      for (let k = j; k < j + 10 && k < values[1].length; k += 1) {
        const field = FIELDS[String(values[1][k]).trim()];
        if (field && cols[field] === undefined) cols[field] = k;
      }
      if (cols.pos === undefined || cols.nickname === undefined) return;
      const rows = [];
      for (let i = 2; i < values.length && values[i][cols.pos] !== ''; i += 1) {
        const v = values[i];
        if (!(Number(v[cols.pos]) > 0)) continue; // formula error rows are skipped, never shown
        const row = { me: String(v[cols.nickname]) === myNickname };
        Object.entries(cols).forEach(([field, k]) => { row[field] = field === 'nickname' ? String(v[k]) : Number(v[k]) || 0; });
        rows.push(row);
      }
      tables.push({ name: title.slice(TITLE_PREFIX.length).trim(), rows });
    });
    return { tables };
  };

  /** Pure: marks the user's rows in tables taken from the snapshot. */
  const forUser = (tables, user) => ({
    tables: tables.map((t) => ({ name: t.name, rows: t.rows.map((r) => ({ ...r, me: r.nickname === user.nickname })) })),
  });

  /** getLeaderboard: the tables plus the hall of fame of the closed seasons. */
  const read = (user) => {
    const s = Store.get();
    return { ...forUser(s.leaderboard, user), hall: Season.hall(s.storico || []) };
  };

  return { parse, forUser, read };
})();
