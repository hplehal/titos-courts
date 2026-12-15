import prisma from '@/lib/prisma'
import { NextResponse } from 'next/server'
import { isAdminRequest, unauthorized } from '@/lib/server/adminAuth'
import { revalidateLeagueByWeek } from '@/lib/server/leagues'

export const dynamic = 'force-dynamic'

// GET: Fetch matches for a specific week with scores
export async function GET(request) {
  if (!(await isAdminRequest(request))) return unauthorized()
  const { searchParams } = new URL(request.url)
  const weekId = searchParams.get('weekId')

  if (!weekId) return NextResponse.json({ matches: [] })

  const matches = await prisma.match.findMany({
    where: { weekId },
    include: {
      homeTeam: { select: { id: true, name: true } },
      awayTeam: { select: { id: true, name: true } },
      refTeam: { select: { id: true, name: true } },
      scores: { orderBy: { setNumber: 'asc' } },
    },
    orderBy: [{ tierNumber: 'asc' }, { gameOrder: 'asc' }],
  })

  return NextResponse.json({ matches })
}

// PATCH: Mark a week as completed
export async function PATCH(request) {
  if (!(await isAdminRequest(request))) return unauthorized()
  try {
    const body = await request.json()
    const { weekId, status } = body

    if (!weekId || !status) {
      return NextResponse.json({ error: 'weekId and status required' }, { status: 400 })
    }

    await prisma.week.update({
      where: { id: weekId },
      data: { status },
    })

    // Also mark all matches in this week as completed
    if (status === 'completed') {
      await prisma.match.updateMany({
        where: { weekId },
        data: { status: 'completed' },
      })
    }

    // Invalidate league caches so public pages see the new week status
    await revalidateLeagueByWeek(weekId)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Week update error:', error)
    return NextResponse.json({ error: 'Failed to update week' }, { status: 500 })
  }
}

// POST: Save scores for a match
export async function POST(request) {
  if (!(await isAdminRequest(request))) return unauthorized()
  try {
    const body = await request.json()
    const { matchId, scores, status } = body

    // Update match status
    if (status) {
      await prisma.match.update({
        where: { id: matchId },
        data: { status },
      })
    }

    // Upsert scores
    if (scores && scores.length > 0) {
      for (const s of scores) {
        await prisma.setScore.upsert({
          where: { matchId_setNumber: { matchId, setNumber: s.setNumber } },
          update: { homeScore: s.homeScore, awayScore: s.awayScore },
          create: { matchId, setNumber: s.setNumber, homeScore: s.homeScore, awayScore: s.awayScore },
        })
      }
    }

    // Bust cached schedule/standings for the league that owns this match
    try {
      const match = await prisma.match.findUnique({
        where: { id: matchId },
        select: { weekId: true, nextMatchId: true, homeTeamId: true, awayTeamId: true, status: true },
      })
      if (match?.weekId) await revalidateLeagueByWeek(match.weekId)

      // Playoff advancement: when a match with a nextMatchId goes FINAL, we
      // need to derive winnerId from the saved scores, persist it, then
      // drop the winner into the next match's empty slot (reseeding via
      // advancePlayoffWinner). Regular-season matches have nextMatchId
      // null so this branch is skipped.
      if (match?.nextMatchId && (status === 'completed' || match.status === 'completed')) {
        const allScores = await prisma.setScore.findMany({
          where: { matchId },
          orderBy: { setNumber: 'asc' },
        })
        let setsHome = 0, setsAway = 0
        for (const s of allScores) {
          if (!Number.isFinite(s.homeScore) || !Number.isFinite(s.awayScore)) continue
          if (s.homeScore > s.awayScore) setsHome++
          else if (s.awayScore > s.homeScore) setsAway++
        }
        let winnerId = null
        if (setsHome > setsAway) winnerId = match.homeTeamId
        else if (setsAway > setsHome) winnerId = match.awayTeamId
        if (winnerId) {
          await prisma.match.update({ where: { id: matchId }, data: { winnerId } })
          const { advancePlayoffWinner } = await import('@/lib/league/advancePlayoffWinner')
          await advancePlayoffWinner(matchId)
        }
      }
    } catch (_e) {/* non-fatal */}

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Score save error:', error)
    return NextResponse.json({ error: 'Failed to save scores' }, { status: 500 })
  }
}
