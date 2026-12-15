/**
 * qBittorrent's lifetime transfer totals without its full torrent list.
 *
 * Only /sync/maindata reports `alltime_dl`/`alltime_ul` (#104), and a first
 * call to it answers with every torrent: 25 MB and 16 seconds on a library of
 * a few thousand. But lifetime = a base fixed at qBittorrent's start + what
 * moved since (sessionimpl.cpp), and the second half is in the tiny
 * /transfer/info. So one full answer gives the base, and the base carries the
 * total from there.
 *
 * The two session counters differ by protocol overhead, hence the daily refresh.
 */
export interface LifetimeBase {
  // Lifetime minus session, at the time of the full answer.
  dl: number;
  ul: number;
  // The session counters last seen. Lower ones later mean a restart.
  sessionDl: number;
  sessionUl: number;
  fetchedAt: number;
}

interface SessionCounters {
  dl_info_data: number;
  up_info_data: number;
}

export const LIFETIME_REFRESH_MS = 24 * 60 * 60 * 1000;

export function makeLifetimeBase(
  state: SessionCounters & { alltime_dl: number; alltime_ul: number },
  now: number,
): LifetimeBase {
  return {
    dl: state.alltime_dl - state.dl_info_data,
    ul: state.alltime_ul - state.up_info_data,
    sessionDl: state.dl_info_data,
    sessionUl: state.up_info_data,
    fetchedAt: now,
  };
}

function restarted(base: LifetimeBase, info: SessionCounters): boolean {
  return info.dl_info_data < base.sessionDl || info.up_info_data < base.sessionUl;
}

/**
 * The base to use for `info`. After a restart the session counters begin at
 * zero again, so what the last session moved joins the base; `fetchedAt: 0`
 * asks for a full answer, since anything moved while the app wasn't looking is
 * missing.
 */
export function advanceLifetimeBase(base: LifetimeBase, info: SessionCounters): LifetimeBase {
  const next = { ...base, sessionDl: info.dl_info_data, sessionUl: info.up_info_data };
  if (!restarted(base, info)) return next;
  return {
    ...next,
    dl: base.dl + base.sessionDl,
    ul: base.ul + base.sessionUl,
    fetchedAt: 0,
  };
}

export function needsFullAnswer(base: LifetimeBase | null, now: number): boolean {
  // A clock set back would otherwise postpone the refresh indefinitely.
  return !base || now - base.fetchedAt > LIFETIME_REFRESH_MS || base.fetchedAt > now;
}
