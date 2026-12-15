// Server-only data layer for league queries. Used by both API routes (client
// fetch) and Server Components (initial SSR data). Wrapped in unstable_cache
// with tag-based invalidation so admin writes can bust the cache via
// revalidateTag('league:${slug}:schedule') etc.

import prisma from '@/lib/prisma'
import { unstable_cache, revalidateTag } from 'next/cache'
import { tierFactor } from '@/lib/league/seasonConfig'

/* ─── Cache invalidation helpers — called by admin mutation endpoints ─── */

/**
 * Find the league slug for a given weekId (used by admin mutations that only
 * know weekId/matchId) and revalidate all per-league cache tags.
 */
export async function revalidateLeagueByWeek(weekId) {
  if (!weekId) return
  try {
    const week = await prisma.week.findUnique({
      where: { id: weekId },
      select: { season: { select: { league: { select: { slug: true } } } } },
    })
    const slug = week?.season?.league?.slug
    if (slug) revalidateLeague(slug)
  } catch (_error) {/* non-fatal */}
  revalidateTag('results:latest')
}

/**
 * Revalidate all caches tied to a league slug. Called after any write that
 * could change standings, schedules, or latest results.
 */
export function revalidateLeague(slug) {
  if (!slug) return
  revalidateTag(`league:${slug}`)
  revalidateTag(`league:${slug}:schedule`)
  revalidateTag(`league:${slug}:standings`)
  revalidateTag('results:latest')
}

// League fields public pages need: identity plus the game-night rules behind
// time labels, rounds per week and playoff divisions (set on /admin/leagues).
export const PUBLIC_LEAGUE_SELECT = {
  slug: true,
  name: true,
  dayOfWeek: true,
  description: true,
  roundsPerWeek: true,
  headToHead: true,
  divisionCount: true,
  slotMode: true,
  earlySlotLabel: true,
  lateSlotLabel: true,
  singleSlotLabel: true,
  timeRangeLabel: true,
}

/** Current name of an active league, for page titles (falls back to the slug). */
export async function getLeagueName(slug) {
  const leagues = await getActiveLeagues()
  return leagues.find(l => l.slug === slug)?.name || slug
}

/* ─── Homepage league cards ─── */
export const getHomeLeagues = unstable_cache(
  async () => {
    const leagues = await prisma.league.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: {
        slug: true,
        name: true,
        dayOfWeek: true,
        description: true,
        maxTeams: true,
        defaultTierCount: true,
        timeRangeLabel: true,
        seasons: {
          orderBy: { seasonNumber: 'desc' },
          take: 1,
          select: { seasonNumber: true, status: true, _count: { select: { teams: true, tiers: true } } },
        },
      },
    })
    return leagues.map(({ seasons, ...league }) => ({ ...league, season: seasons[0] || null }))
  },
  ['home-leagues'],
  { tags: ['leagues'], revalidate: 600 },
)

/* ─── League list (homepage, nav, page shells) ─── */
export const getActiveLeagues = unstable_cache(
  async () => {
    return prisma.league.findMany({
      where: { isActive: true },
      select: PUBLIC_LEAGUE_SELECT,
      orderBy: { createdAt: 'asc' },
    })
  },
  ['active-leagues-v2'],
  { tags: ['leagues'], revalidate: 3600 }, // 1hr; rarely changes
)

/* ─── Schedule for a league (server-rendered on /schedule page) ─── */
export function getLeagueSchedule(slug) {
  return unstable_cache(
    async () => {
      const league = await prisma.league.findUnique({
        where: { slug },
        include: {
          seasons: {
            where: { status: { in: ['active', 'playoffs'] } },
            orderBy: { seasonNumber: 'desc' },
            take: 1,
            include: {
              weeks: {
                orderBy: { weekNumber: 'asc' },
                include: {
                  tierPlacements: {
                    include: {
                      team: { select: { id: true, name: true } },
                      tier: { select: { tierNumber: true, courtNumber: true, timeSlot: true } },
                    },
                  },
                  matches: {
                    include: {
                      homeTeam: { select: { name: true } },
                      awayTeam: { select: { name: true } },
                      refTeam: { select: { name: true } },
                      scores: { orderBy: { setNumber: 'asc' } },
                    },
                    orderBy: [{ tierNumber: 'asc' }, { gameOrder: 'asc' }],
                  },
                },
              },
            },
          },
        },
      })

      if (!league || !league.seasons[0]) return { weeks: [] }
      const season = league.seasons[0]

      const weeks = season.weeks.map(week => {
        const tierGroups = {}
        for (const p of week.tierPlacements) {
          const tn = p.tier.tierNumber
          if (!tierGroups[tn]) tierGroups[tn] = {
            tierNumber: tn,
            courtNumber: p.tier.courtNumber,
            timeSlot: p.tier.timeSlot,
            teams: [],
            matches: [],
          }
          tierGroups[tn].teams.push({ id: p.team.id, name: p.team.name, finishPosition: p.finishPosition, movement: p.movement })
        }
        for (const m of week.matches) {
          if (tierGroups[m.tierNumber]) {
            tierGroups[m.tierNumber].matches.push({
              homeTeam: m.homeTeam?.name,
              awayTeam: m.awayTeam?.name,
              refTeam: m.refTeam?.name,
              scores: m.scores.map(s => `${s.homeScore}-${s.awayScore}`).join(', '),
              status: m.status,
            })
          }
        }
        return {
          id: week.id,
          weekNumber: week.weekNumber,
          date: week.date,
          isPlayoff: week.isPlayoff,
          status: week.status,
          tiers: Object.values(tierGroups).sort((a, b) => a.tierNumber - b.tierNumber),
        }
      })

      return { weeks }
    },
    ['league-schedule', slug],
    { tags: [`league:${slug}:schedule`, `league:${slug}`], revalidate: 300 },
  )()
}

/* ─── Standings + current-tier placements ─── */
export function getLeagueStandings(slug) {
  return unstable_cache(
    async () => {
      const league = await prisma.league.findUnique({
        where: { slug },
        include: {
          seasons: {
            where: { status: { in: ['active', 'playoffs'] } },
            orderBy: { seasonNumber: 'desc' },
            take: 1,
            include: {
              teams: true,
              weeks: {
                // Standings are LOCKED at the end of the regular season —
                // playoff matches (W10 QFs / W11 SFs+F) must NOT count toward
                // setsWon / pointDiff / basePoints. Otherwise a team that
                // wins their QF would jump in the rank table and the
                // standings displayed to captains during playoffs would
                // misrepresent the regular-season finish.
                where: { status: 'completed', isPlayoff: false },
                include: {
                  matches: {
                    where: { status: 'completed' },
                    include: { scores: true },
                  },
                  tierPlacements: {
                    include: {
                      team: { select: { id: true, name: true } },
                      tier: { select: { tierNumber: true, courtNumber: true, timeSlot: true } },
                    },
                  },
                },
                orderBy: { weekNumber: 'asc' },
              },
              tiers: { orderBy: { tierNumber: 'asc' } },
              divisions: { orderBy: { position: 'asc' } },
            },
          },
        },
      })

      if (!league || !league.seasons[0]) return { standings: [], currentTiers: [], divisions: [] }
      const season = league.seasons[0]

      const teamStats = {}
      for (const team of season.teams) {
        teamStats[team.id] = { id: team.id, name: team.name, setsWon: 0, setsLost: 0, pointDiff: 0, basePoints: 0, totalPoints: 0 }
      }

      // Head-to-head point differential. h2h[a][b] is A's net points across
      // every set A ever played against B. Positive means A "owns" B on points.
      // Used as a tiebreaker BEFORE overall point diff — if Lincas and ESH
      // finish on identical totalPoints, we look at the sets they actually
      // played against each other, not season-wide margin-fluffing.
      const h2h = {}
      const bumpH2H = (a, b, delta) => {
        if (!h2h[a]) h2h[a] = {}
        h2h[a][b] = (h2h[a][b] || 0) + delta
      }

      for (const week of season.weeks) {
        if (week.weekNumber === 1) continue
        const weekTeamSets = {}
        for (const match of week.matches) {
          for (const score of match.scores) {
            const homeWon = score.homeScore > score.awayScore
            const diff = score.homeScore - score.awayScore
            if (!weekTeamSets[match.homeTeamId]) weekTeamSets[match.homeTeamId] = { sets: 0, tierNumber: match.tierNumber }
            if (!weekTeamSets[match.awayTeamId]) weekTeamSets[match.awayTeamId] = { sets: 0, tierNumber: match.tierNumber }
            // Raw point delta per set, from home's perspective. Mirror for away.
            bumpH2H(match.homeTeamId, match.awayTeamId, diff)
            bumpH2H(match.awayTeamId, match.homeTeamId, -diff)
            if (homeWon) {
              weekTeamSets[match.homeTeamId].sets++
              if (teamStats[match.homeTeamId]) { teamStats[match.homeTeamId].setsWon++; teamStats[match.homeTeamId].pointDiff += diff }
              if (teamStats[match.awayTeamId]) { teamStats[match.awayTeamId].setsLost++; teamStats[match.awayTeamId].pointDiff -= diff }
            } else {
              weekTeamSets[match.awayTeamId].sets++
              if (teamStats[match.awayTeamId]) { teamStats[match.awayTeamId].setsWon++; teamStats[match.awayTeamId].pointDiff += Math.abs(diff) }
              if (teamStats[match.homeTeamId]) { teamStats[match.homeTeamId].setsLost++; teamStats[match.homeTeamId].pointDiff -= Math.abs(diff) }
            }
          }
        }
        for (const [teamId, data] of Object.entries(weekTeamSets)) {
          if (teamStats[teamId]) {
            const factor = tierFactor(data.tierNumber, season.tiers.length)
            teamStats[teamId].basePoints += factor
            teamStats[teamId].totalPoints += factor + data.sets
          }
        }
      }

      // Tiebreaker cascade is league-specific.
      //
      // Sunday MENS plays 3 sets against each opponent every week, which gives
      // a real head-to-head sample worth breaking ties on — a team shouldn't
      // leapfrog a rival they actually lost to just by running up the score on
      // weaker tiers.
      //
      // COED (Tuesday + Thursday REC) uses the original totalPoints → overall
      // pointDiff rule — they play shorter series so h2h is noisier, and the
      // league owner explicitly wants the legacy behaviour there.
      const useHeadToHead = league.headToHead // per-league rule, on for Sunday MENS
      const standings = Object.values(teamStats)
        .sort((a, b) => {
          if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints
          if (useHeadToHead) {
            const h = (h2h[b.id]?.[a.id] ?? 0) - (h2h[a.id]?.[b.id] ?? 0)
            if (h !== 0) return h
          }
          return b.pointDiff - a.pointDiff
        })
        .map((t, i) => ({ ...t, rank: i + 1 }))

      const lastWeek = season.weeks[season.weeks.length - 1]
      const tierMap = {}
      if (lastWeek) {
        for (const p of lastWeek.tierPlacements) {
          const tn = p.tier.tierNumber
          if (!tierMap[tn]) tierMap[tn] = { tierNumber: tn, courtNumber: p.tier.courtNumber, timeSlot: p.tier.timeSlot, teams: [] }
          tierMap[tn].teams.push({ id: p.team.id, name: p.team.name, finishPosition: p.finishPosition, movement: p.movement })
        }
      }
      const currentTiers = Object.values(tierMap).sort((a, b) => a.tierNumber - b.tierNumber)

      return { standings, currentTiers, divisions: season.divisions }
    },
    ['league-standings', slug],
    { tags: [`league:${slug}:standings`, `league:${slug}`], revalidate: 300 },
  )()
}

/* ─── Latest results (homepage widget, shared by all leagues) ─── */
export const getLatestResults = unstable_cache(
  async () => {
    const leagues = await prisma.league.findMany({
      where: { isActive: true },
      include: {
        seasons: {
          where: { status: { in: ['active', 'playoffs'] } },
          orderBy: { seasonNumber: 'desc' },
          take: 1,
          include: {
            weeks: {
              where: { status: 'completed' },
              orderBy: { weekNumber: 'desc' },
              take: 1,
              include: {
                tierPlacements: {
                  include: {
                    team: { select: { id: true, name: true } },
                    tier: { select: { tierNumber: true, courtNumber: true, timeSlot: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    const results = []
    for (const league of leagues) {
      const season = league.seasons[0]
      if (!season) continue
      const week = season.weeks[0]
      if (!week) continue

      const tiers = {}
      for (const p of week.tierPlacements) {
        const tn = p.tier.tierNumber
        if (!tiers[tn]) tiers[tn] = { tierNumber: tn, courtNumber: p.tier.courtNumber, teams: [] }
        tiers[tn].teams.push({
          id: p.team.id,
          name: p.team.name,
          finishPosition: p.finishPosition,
          movement: p.movement,
        })
      }
      for (const t of Object.values(tiers)) {
        t.teams.sort((a, b) => (a.finishPosition || 99) - (b.finishPosition || 99))
      }

      results.push({
        slug: league.slug,
        name: league.name,
        seasonName: season.name,
        week: {
          weekNumber: week.weekNumber,
          date: week.date,
          tiers: Object.values(tiers).sort((a, b) => a.tierNumber - b.tierNumber),
        },
      })
    }

    // A season that hasn't finished a week yet has nothing to report, but it
    // does have a first game coming up — show that instead of an empty panel.
    const pending = leagues.filter(l => l.seasons[0] && l.seasons[0].weeks.length === 0)
    if (pending.length) {
      const nextWeeks = await prisma.week.findMany({
        where: {
          seasonId: { in: pending.map(l => l.seasons[0].id) },
          status: { in: ['active', 'upcoming'] },
        },
        orderBy: { weekNumber: 'asc' },
        select: {
          seasonId: true,
          weekNumber: true,
          date: true,
          matches: {
            select: {
              homeTeam: { select: { id: true, name: true } },
              awayTeam: { select: { id: true, name: true } },
            },
          },
        },
      })

      for (const league of pending) {
        const season = league.seasons[0]
        // orderBy above means the first hit per season is its earliest week.
        const week = nextWeeks.find(w => w.seasonId === season.id)
        if (!week) continue

        const teams = new Map()
        for (const m of week.matches) {
          for (const t of [m.homeTeam, m.awayTeam]) if (t) teams.set(t.id, t.name)
        }

        results.push({
          slug: league.slug,
          name: league.name,
          seasonName: season.name,
          upcoming: {
            weekNumber: week.weekNumber,
            date: week.date,
            timeLabel: league.timeRangeLabel,
            teams: [...teams.values()].sort((a, b) => a.localeCompare(b)),
          },
        })
      }
      // Keep the league order the tabs expect (league createdAt).
      const order = new Map(leagues.map((l, i) => [l.slug, i]))
      results.sort((a, b) => order.get(a.slug) - order.get(b.slug))
    }

    return results
  },
  ['latest-results'],
  { tags: ['results:latest'], revalidate: 60 },
)
