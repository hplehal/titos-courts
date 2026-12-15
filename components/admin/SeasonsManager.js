'use client'

import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Archive, ChevronLeft, Loader2, Check, Users, Calendar, ChevronDown, ChevronRight, Pencil, Save, X, Trash2, ListOrdered, Settings } from 'lucide-react'
import AdminPageHeader from '@/components/admin/AdminPageHeader'
import { cn, divisionStyle, getTierColor } from '@/lib/utils'
import { MAX_DIVISIONS, divisionName, leagueRules, resolveDivisions } from '@/lib/league/seasonConfig'
import Link from 'next/link'
import { adminFetch } from '@/lib/adminFetch'

// Seasons that are over live on /admin/seasons/archive so the main page shows
// only what is being run right now. 'completed' is what the Archive button
// sets; 'archived' is here too so older data lands in the same place.
const ARCHIVED_STATUSES = ['completed', 'archived']
const isArchived = season => ARCHIVED_STATUSES.includes(season.status)

export default function SeasonsManager({ archive = false }) {
  const [seasons, setSeasons] = useState([])
  const [leagues, setLeagues] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  // Forms
  const [showNewForm, setShowNewForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [newSeason, setNewSeason] = useState({ leagueId: '', name: '', seasonNumber: '', startDate: '', endDate: '', tierCount: '' })

  // Season actions
  const [archiving, setArchiving] = useState({})
  const [deletingSeason, setDeletingSeason] = useState({})

  // Expanded sections
  const [expandedWeeks, setExpandedWeeks] = useState({})
  const [expandedTeams, setExpandedTeams] = useState({})
  const [expandedSettings, setExpandedSettings] = useState({})

  // Week data
  const [weeksBySeason, setWeeksBySeason] = useState({})
  const [addingWeek, setAddingWeek] = useState({})
  const [newWeekDate, setNewWeekDate] = useState({})
  const [generatingMatches, setGeneratingMatches] = useState({})

  // Team editing
  const [editingTeam, setEditingTeam] = useState(null)
  const [teamEditData, setTeamEditData] = useState({})
  const [savingTeam, setSavingTeam] = useState(false)
  const [expandedPlayers, setExpandedPlayers] = useState({})
  const [newPlayer, setNewPlayer] = useState({})
  const [addingPlayer, setAddingPlayer] = useState(false)
  const [removingPlayer, setRemovingPlayer] = useState({})

  const loadData = useCallback(async () => {
    try {
      const [seasonsRes, leaguesRes] = await Promise.all([
        fetch('/api/admin/seasons').then(r => r.json()),
        // All leagues, hidden ones included, so a season can be set up before
        // the league goes live.
        adminFetch('/api/admin/leagues').then(r => r.json()),
      ])
      setSeasons(seasonsRes.seasons || seasonsRes || [])
      setLeagues(leaguesRes.leagues || [])
    } catch (err) { console.error(err) }
    setLoading(false)
  }, [])

  useEffect(() => { loadData() }, [loadData])

  const loadWeeks = async (seasonId) => {
    try {
      const res = await fetch(`/api/admin/weeks?seasonId=${seasonId}`)
      const data = await res.json()
      setWeeksBySeason(prev => ({ ...prev, [seasonId]: data.weeks || [] }))
    } catch (err) { console.error(err) }
  }

  const toggleWeeks = (seasonId) => {
    const isOpen = expandedWeeks[seasonId]
    setExpandedWeeks(prev => ({ ...prev, [seasonId]: !isOpen }))
    if (!isOpen && !weeksBySeason[seasonId]) loadWeeks(seasonId)
  }

  const toggleTeams = (seasonId) => {
    setExpandedTeams(prev => ({ ...prev, [seasonId]: !prev[seasonId] }))
  }

  const toggleSettings = (seasonId) => {
    setExpandedSettings(prev => ({ ...prev, [seasonId]: !prev[seasonId] }))
  }

  // Auto-fill season defaults when a league is picked: next season number,
  // matching name, start today, end 11 weeks out. Everything stays editable.
  const applyLeagueDefaults = (leagueId) => {
    if (!leagueId) { setNewSeason(p => ({ ...p, leagueId })); return }
    const league = leagues.find(l => l.id === leagueId)
    const leagueSeasons = seasons.filter(s => s.league?.slug === league?.slug)
    const nextNumber = leagueSeasons.length ? Math.max(...leagueSeasons.map(s => s.seasonNumber)) + 1 : 1
    const start = new Date()
    const end = new Date(start.getTime() + 11 * 7 * 24 * 60 * 60 * 1000)
    const iso = (d) => d.toISOString().slice(0, 10)
    setNewSeason({
      leagueId,
      name: `Season ${nextNumber}`,
      seasonNumber: String(nextNumber),
      startDate: iso(start),
      endDate: iso(end),
      tierCount: String(leagueRules(league).defaultTierCount),
    })
  }

  // ─── Season Actions ───
  const handleNewSeason = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await fetch('/api/admin/seasons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSeason),
      })
      const data = await res.json()
      if (data.success) {
        setMessage('Season created!')
        setShowNewForm(false)
        setNewSeason({ leagueId: '', name: '', seasonNumber: '', startDate: '', endDate: '', tierCount: '' })
        await loadData()
      } else { setMessage(data.error || 'Error') }
    } catch (err) { setMessage('Error creating season') }
    setSaving(false)
  }

  const handleArchive = async (seasonId) => {
    setArchiving(prev => ({ ...prev, [seasonId]: true }))
    await fetch('/api/admin/seasons', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seasonId, status: 'completed' }) })
    await loadData()
    setArchiving(prev => ({ ...prev, [seasonId]: false }))
  }

  const handleDeleteSeason = async (seasonId, name) => {
    if (!confirm(`Delete "${name}"? This permanently removes ALL teams, matches, scores, and weeks. Cannot be undone.`)) return
    setDeletingSeason(prev => ({ ...prev, [seasonId]: true }))
    await fetch('/api/admin/seasons', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seasonId }) })
    setMessage(`Deleted "${name}"`)
    await loadData()
    setDeletingSeason(prev => ({ ...prev, [seasonId]: false }))
  }

  // ─── Week Actions ───
  const handleAddWeek = async (seasonId) => {
    setAddingWeek(prev => ({ ...prev, [seasonId]: true }))
    const date = newWeekDate[seasonId] || null
    const res = await fetch('/api/admin/weeks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add-week', seasonId, date }) })
    const data = await res.json()
    if (data.success) { setMessage(`Week ${data.week?.weekNumber} added`); await loadWeeks(seasonId) }
    else { setMessage(data.error || 'Error') }
    setAddingWeek(prev => ({ ...prev, [seasonId]: false }))
  }

  const handleGenerateMatches = async (weekId, seasonId) => {
    setGeneratingMatches(prev => ({ ...prev, [weekId]: true }))
    const res = await fetch('/api/admin/weeks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'generate-matches', weekId }) })
    const data = await res.json()
    if (data.success) { setMessage(`${data.matchCount} matches generated`); await loadWeeks(seasonId) }
    else { setMessage(data.error || 'Error') }
    setGeneratingMatches(prev => ({ ...prev, [weekId]: false }))
  }

  const handleWeekStatus = async (weekId, status, seasonId) => {
    await fetch('/api/admin/weeks', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ weekId, status }) })
    await loadWeeks(seasonId)
  }

  // ─── Team Actions ───
  const startEditTeam = (team) => { setEditingTeam(team.id); setTeamEditData({ name: team.name, captainName: team.captainName, captainEmail: team.captainEmail }) }
  const cancelEditTeam = () => { setEditingTeam(null); setTeamEditData({}) }

  const saveTeam = async (teamId) => {
    setSavingTeam(true)
    await fetch('/api/admin/seasons', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update-team', teamId, ...teamEditData }) })
    setEditingTeam(null)
    await loadData()
    setSavingTeam(false)
  }

  const handleAddPlayer = async (teamId) => {
    const p = newPlayer[teamId]
    if (!p?.name) return
    setAddingPlayer(true)
    await fetch('/api/admin/seasons', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add-player', teamId, name: p.name, jerseyNumber: p.jerseyNumber ? parseInt(p.jerseyNumber) : null }) })
    setNewPlayer(prev => ({ ...prev, [teamId]: { name: '', jerseyNumber: '' } }))
    await loadData()
    setAddingPlayer(false)
  }

  const handleRemovePlayer = async (playerId) => {
    setRemovingPlayer(prev => ({ ...prev, [playerId]: true }))
    await fetch(`/api/admin/seasons?action=remove-player&playerId=${playerId}`, { method: 'DELETE' })
    await loadData()
    setRemovingPlayer(prev => ({ ...prev, [playerId]: false }))
  }

  // Group seasons by league, showing only the half this page is for.
  const visible = seasons.filter(s => isArchived(s) === archive)
  const otherCount = seasons.length - visible.length
  const seasonsByLeague = {}
  for (const s of visible) {
    const name = s.league?.name || 'Unknown'
    if (!seasonsByLeague[name]) seasonsByLeague[name] = []
    seasonsByLeague[name].push(s)
  }

  return (
    <div>
      <div className="max-w-5xl">
        <AdminPageHeader
          title={archive ? 'Season Archive' : 'Seasons & Teams'}
          description={archive
            ? 'Finished and archived seasons. Rosters, weeks and results stay here and stay editable.'
            : 'Seasons being run right now — create seasons, manage weeks, and edit team rosters.'}
        >
          {archive ? (
            <Link href="/admin/seasons" className="btn-ghost text-sm">
              <ChevronLeft className="w-4 h-4" /> Current seasons{otherCount ? ` (${otherCount})` : ''}
            </Link>
          ) : (
            <>
              <Link href="/admin/seasons/archive" className="btn-ghost text-sm">
                <Archive className="w-4 h-4" /> Archive{otherCount ? ` (${otherCount})` : ''}
              </Link>
              <button onClick={() => setShowNewForm(!showNewForm)} className="btn-primary text-sm">
                <Plus className="w-4 h-4" /> New Season
              </button>
            </>
          )}
        </AdminPageHeader>

        {/* Message — fixed toast so it doesn't push season list */}
        {message && (
          <div className="fixed top-20 right-6 z-40 max-w-sm p-3 rounded-lg bg-titos-gold/15 border border-titos-gold/40 backdrop-blur-md shadow-lg text-titos-gold text-sm font-medium flex items-center justify-between gap-3">
            <span className="flex-1">{message}</span>
            <button onClick={() => setMessage('')} className="text-titos-gold/60 hover:text-titos-gold flex-shrink-0"><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* New Season Form */}
        {!archive && showNewForm && (
          <div className="card rounded-xl p-6 mb-8">
            <h3 className="font-display text-lg font-bold text-titos-white mb-1">Create New Season</h3>
            <p className="text-titos-gray-400 text-xs mb-4">Pick a league and everything auto-fills — next season number, name, tier count, and an 11-week schedule. Adjust anything before creating.</p>
            <form onSubmit={handleNewSeason} className="grid sm:grid-cols-2 gap-4">
              <select value={newSeason.leagueId} onChange={(e) => applyLeagueDefaults(e.target.value)} required
                className="px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white focus:outline-none focus:border-titos-gold/50">
                <option value="">Select league...</option>
                {leagues.map(l => <option key={l.id || l.slug} value={l.id}>{l.name}{l.isActive ? '' : ' (hidden)'}</option>)}
              </select>
              <input type="text" placeholder="Season Name (e.g. Season 10)" value={newSeason.name} onChange={(e) => setNewSeason(p => ({ ...p, name: e.target.value }))} required
                className="px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50" />
              <div className="flex gap-2">
                <input type="number" placeholder="Season #" value={newSeason.seasonNumber} onChange={(e) => setNewSeason(p => ({ ...p, seasonNumber: e.target.value }))} required
                  className="flex-1 min-w-0 px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50" />
                <label className="flex items-center gap-2 pl-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-gray-400 text-sm focus-within:border-titos-gold/50">
                  Tiers
                  <input type="number" min="1" max="20" value={newSeason.tierCount} onChange={(e) => setNewSeason(p => ({ ...p, tierCount: e.target.value }))}
                    className="w-14 py-3 pr-2 bg-transparent text-titos-white focus:outline-none" />
                </label>
              </div>
              <div className="flex gap-2">
                <input type="date" value={newSeason.startDate} onChange={(e) => setNewSeason(p => ({ ...p, startDate: e.target.value }))} required
                  className="flex-1 px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white focus:outline-none focus:border-titos-gold/50 [color-scheme:dark]" />
                <input type="date" value={newSeason.endDate} onChange={(e) => setNewSeason(p => ({ ...p, endDate: e.target.value }))} required
                  className="flex-1 px-4 py-3 bg-titos-elevated border border-titos-border rounded-lg text-titos-white focus:outline-none focus:border-titos-gold/50 [color-scheme:dark]" />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewForm(false)} className="px-4 py-2 text-titos-gray-400 hover:text-titos-white text-sm">Cancel</button>
                <button type="submit" disabled={saving} className="btn-primary text-sm">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create Season
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Seasons List */}
        {loading ? (
          <div className="space-y-8 min-h-[1200px]">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i}>
                <div className="h-6 bg-titos-charcoal rounded w-48 mb-4 animate-pulse" />
                <div className="space-y-3">
                  {Array.from({ length: 2 }).map((_, j) => (
                    <div key={j} className="card rounded-xl p-5 min-h-[140px] animate-pulse" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-8">
            {Object.entries(seasonsByLeague).map(([leagueName, leagueSeasons]) => (
              <div key={leagueName}>
                <h3 className="font-display text-lg font-bold text-titos-white mb-3">{leagueName}</h3>
                <div className="space-y-3">
                  {leagueSeasons.map(season => (
                    <div key={season.id} className="card rounded-xl overflow-hidden">
                      {/* Season Header */}
                      <div className="p-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-3">
                              <SeasonNameEditor season={season} onSaved={loadData} setMessage={setMessage} />
                              <select
                                value={season.status}
                                onChange={async (e) => {
                                  await fetch('/api/admin/seasons', {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ seasonId: season.id, status: e.target.value }),
                                  })
                                  loadData()
                                }}
                                className={cn('px-2 py-0.5 rounded text-[11px] font-bold uppercase appearance-none cursor-pointer border-0 focus:outline-none',
                                  season.status === 'active' ? 'bg-status-success/15 text-status-success' :
                                  season.status === 'completed' ? 'bg-titos-gray-400/15 text-titos-gray-400' :
                                  season.status === 'playoffs' ? 'bg-titos-gold/15 text-titos-gold' :
                                  'bg-status-info/15 text-status-info'
                                )}
                              >
                                <option value="registration">Registration</option>
                                <option value="active">Active</option>
                                <option value="playoffs">Playoffs</option>
                                <option value="completed">Completed</option>
                              </select>
                            </div>
                            <div className="flex items-center gap-4 mt-1 text-titos-gray-400 text-sm">
                              <span>{season._count?.teams || season.teams?.length || 0} teams</span>
                              <span>{season.tiers?.length || 0} tiers</span>
                              <span>{new Date(season.startDate).toLocaleDateString()} – {new Date(season.endDate).toLocaleDateString()}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {season.status !== 'completed' && (
                              <button onClick={() => handleArchive(season.id)} disabled={archiving[season.id]}
                                className="px-3 py-2 rounded-lg text-xs font-semibold bg-titos-card text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors flex items-center gap-1.5">
                                {archiving[season.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />} Archive
                              </button>
                            )}
                            <button onClick={() => handleDeleteSeason(season.id, season.name)} disabled={deletingSeason[season.id]}
                              className="px-3 py-2 rounded-lg text-xs font-semibold bg-status-live/10 text-status-live border border-status-live/20 hover:bg-status-live/20 transition-colors flex items-center gap-1.5">
                              {deletingSeason[season.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} Delete
                            </button>
                          </div>
                        </div>

                        {/* Expand toggles */}
                        <div className="flex flex-wrap gap-2 mt-4">
                          <button onClick={() => toggleWeeks(season.id)} className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors',
                            expandedWeeks[season.id] ? 'bg-titos-gold/15 text-titos-gold border border-titos-gold/30' : 'bg-titos-elevated text-titos-gray-300 border border-titos-border hover:text-titos-white')}>
                            <ListOrdered className="w-3.5 h-3.5" /> Weeks {expandedWeeks[season.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                          <button onClick={() => toggleTeams(season.id)} className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors',
                            expandedTeams[season.id] ? 'bg-titos-gold/15 text-titos-gold border border-titos-gold/30' : 'bg-titos-elevated text-titos-gray-300 border border-titos-border hover:text-titos-white')}>
                            <Users className="w-3.5 h-3.5" /> Teams {expandedTeams[season.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                          <button onClick={() => toggleSettings(season.id)} className={cn('px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors',
                            expandedSettings[season.id] ? 'bg-titos-gold/15 text-titos-gold border border-titos-gold/30' : 'bg-titos-elevated text-titos-gray-300 border border-titos-border hover:text-titos-white')}>
                            <Settings className="w-3.5 h-3.5" /> Tiers & Divisions {expandedSettings[season.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>

                      {/* ─── WEEKS ─── */}
                      {expandedWeeks[season.id] && (
                        <div className="border-t border-titos-border/50 px-5 py-4 bg-titos-surface/50">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                            <h5 className="font-display text-sm font-bold text-titos-gold uppercase tracking-wider">Weeks</h5>
                            <div className="flex items-center gap-2">
                              <input type="date" value={newWeekDate[season.id] || ''} onChange={(e) => setNewWeekDate(prev => ({ ...prev, [season.id]: e.target.value }))}
                                className="px-3 py-1.5 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-xs focus:outline-none focus:border-titos-gold/50 [color-scheme:dark]" />
                              <button onClick={() => handleAddWeek(season.id)} disabled={addingWeek[season.id]}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-titos-gold/15 text-titos-gold border border-titos-gold/30 hover:bg-titos-gold/25 transition-colors flex items-center gap-1.5 whitespace-nowrap">
                                {addingWeek[season.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add Week
                              </button>
                            </div>
                          </div>

                          {weeksBySeason[season.id] ? (
                            weeksBySeason[season.id].length > 0 ? (
                              <div className="space-y-2">
                                {weeksBySeason[season.id].map(week => (
                                  <WeekCard key={week.id} week={week} season={season}
                                    onGenerateMatches={(wId) => handleGenerateMatches(wId, season.id)}
                                    generatingMatches={generatingMatches}
                                    onStatusChange={(wId, s) => handleWeekStatus(wId, s, season.id)}
                                    onReload={() => loadWeeks(season.id)}
                                    onReloadAll={loadData}
                                  />
                                ))}
                              </div>
                            ) : <p className="text-titos-gray-500 text-sm">No weeks yet. Add one above.</p>
                          ) : <div className="flex items-center gap-2 text-titos-gray-400 text-sm"><Loader2 className="w-4 h-4 animate-spin" /> Loading...</div>}
                        </div>
                      )}

                      {/* ─── TEAMS ─── */}
                      {expandedTeams[season.id] && (
                        <div className="border-t border-titos-border/50 px-5 py-4 bg-titos-surface/50">
                          <h5 className="font-display text-sm font-bold text-titos-gold uppercase tracking-wider mb-3">Teams ({season.teams?.length || 0})</h5>
                          {season.teams?.length > 0 ? (
                            <div className="space-y-2">
                              {season.teams.map(team => {
                                const isEditing = editingTeam === team.id
                                return (
                                  <div key={team.id} className="card-flat rounded-lg overflow-hidden">
                                    <div className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                      {isEditing ? (
                                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                                          <input type="text" value={teamEditData.name || ''} onChange={(e) => setTeamEditData(p => ({ ...p, name: e.target.value }))}
                                            className="px-2 py-1.5 bg-titos-elevated border border-titos-border rounded text-titos-white text-sm focus:outline-none focus:border-titos-gold/50" placeholder="Team name" />
                                          <input type="text" value={teamEditData.captainName || ''} onChange={(e) => setTeamEditData(p => ({ ...p, captainName: e.target.value }))}
                                            className="px-2 py-1.5 bg-titos-elevated border border-titos-border rounded text-titos-white text-sm focus:outline-none focus:border-titos-gold/50" placeholder="Captain" />
                                          <input type="email" value={teamEditData.captainEmail || ''} onChange={(e) => setTeamEditData(p => ({ ...p, captainEmail: e.target.value }))}
                                            className="px-2 py-1.5 bg-titos-elevated border border-titos-border rounded text-titos-white text-sm focus:outline-none focus:border-titos-gold/50" placeholder="Email" />
                                        </div>
                                      ) : (
                                        <div className="flex-1">
                                          <span className="text-titos-white text-sm font-semibold">{team.name}</span>
                                          <div className="text-titos-gray-400 text-xs mt-0.5">{team.captainName} · {team.captainEmail || 'No email'}</div>
                                        </div>
                                      )}
                                      <div className="flex items-center gap-1.5">
                                        {isEditing ? (
                                          <>
                                            <button onClick={() => saveTeam(team.id)} disabled={savingTeam}
                                              className="px-2 py-1 rounded text-[11px] font-semibold bg-status-success/15 text-status-success border border-status-success/30 flex items-center gap-1">
                                              {savingTeam ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
                                            </button>
                                            <button onClick={cancelEditTeam} className="px-2 py-1 rounded text-[11px] font-semibold bg-titos-card text-titos-gray-300 border border-titos-border flex items-center gap-1">
                                              <X className="w-3 h-3" /> Cancel
                                            </button>
                                          </>
                                        ) : (
                                          <>
                                            <button onClick={() => startEditTeam(team)} className="px-2 py-1 rounded text-[11px] font-semibold bg-titos-card text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors flex items-center gap-1">
                                              <Pencil className="w-3 h-3" /> Edit
                                            </button>
                                            <button onClick={() => setExpandedPlayers(p => ({ ...p, [team.id]: !p[team.id] }))}
                                              className={cn('px-2 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 transition-colors',
                                                expandedPlayers[team.id] ? 'bg-titos-gold/15 text-titos-gold border-titos-gold/30' : 'bg-titos-card text-titos-gray-300 border-titos-border hover:text-titos-white')}>
                                              <Users className="w-3 h-3" /> Players ({team.players?.length || 0})
                                            </button>
                                            <button onClick={async () => {
                                              if (!confirm(`Delete "${team.name}"? This removes the team and all their match data.`)) return
                                              await fetch('/api/admin/seasons', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teamId: team.id }) })
                                              loadData()
                                            }} className="px-2 py-1 rounded text-[11px] font-semibold bg-status-live/5 text-status-live/60 border border-status-live/15 hover:text-status-live hover:bg-status-live/10 transition-colors flex items-center gap-1">
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                    {/* Players */}
                                    {expandedPlayers[team.id] && (
                                      <div className="border-t border-titos-border/30 px-3 py-2 bg-titos-elevated/50">
                                        {team.players?.length > 0 && (
                                          <div className="space-y-1 mb-2">
                                            {team.players.map(player => (
                                              <div key={player.id} className="flex items-center justify-between py-1 px-2 rounded hover:bg-titos-surface/50">
                                                <div className="flex items-center gap-2">
                                                  {player.jerseyNumber != null && <span className="text-titos-gold text-[11px] font-bold w-5 text-center">#{player.jerseyNumber}</span>}
                                                  <span className="text-titos-white text-xs">{player.name}</span>
                                                </div>
                                                <button onClick={() => handleRemovePlayer(player.id)} disabled={removingPlayer[player.id]} className="text-status-live/60 hover:text-status-live transition-colors p-0.5">
                                                  {removingPlayer[player.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                                </button>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                        <div className="flex items-center gap-2">
                                          <input type="text" value={newPlayer[team.id]?.name || ''} onChange={(e) => setNewPlayer(p => ({ ...p, [team.id]: { ...p[team.id], name: e.target.value } }))}
                                            placeholder="Player name" className="flex-1 px-2 py-1 bg-titos-surface border border-titos-border rounded text-titos-white text-xs focus:outline-none focus:border-titos-gold/50" />
                                          <input type="number" value={newPlayer[team.id]?.jerseyNumber || ''} onChange={(e) => setNewPlayer(p => ({ ...p, [team.id]: { ...p[team.id], jerseyNumber: e.target.value } }))}
                                            placeholder="#" className="w-12 px-2 py-1 bg-titos-surface border border-titos-border rounded text-titos-white text-xs focus:outline-none focus:border-titos-gold/50" />
                                          <button onClick={() => handleAddPlayer(team.id)} disabled={addingPlayer}
                                            className="px-2 py-1 rounded text-[11px] font-semibold bg-titos-gold/15 text-titos-gold border border-titos-gold/30 flex items-center gap-1">
                                            {addingPlayer ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          ) : <p className="text-titos-gray-500 text-sm mb-3">No teams yet.</p>}
                          <div className="mt-3 pt-3 border-t border-titos-border/30">
                            <InlineAddTeam seasonId={season.id} onAdded={loadData} />
                          </div>
                        </div>
                      )}

                      {/* ─── TIERS & DIVISIONS ─── */}
                      {expandedSettings[season.id] && (
                        <SeasonSettings
                          key={`${season.id}:${JSON.stringify(season.divisions || [])}:${season.teams?.length || 0}`}
                          season={season}
                          onChanged={loadData}
                          setMessage={setMessage}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Inline season rename ───
function SeasonNameEditor({ season, onSaved, setMessage }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(season.name)
  const [saving, setSaving] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed === season.name) { setEditing(false); return }
    setSaving(true)
    try {
      const res = await fetch('/api/admin/seasons', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update-season', seasonId: season.id, name: trimmed }) })
      const data = await res.json()
      if (!res.ok) { setMessage(data.error || 'Error renaming season') }
      else { setMessage(`Renamed to "${trimmed}"`); setEditing(false); onSaved() }
    } catch { setMessage('Error renaming season') }
    setSaving(false)
  }

  if (!editing) return (
    <div className="flex items-center gap-1">
      <h4 className="font-semibold text-titos-white">{season.name}</h4>
      <button type="button" onClick={() => { setName(season.name); setEditing(true) }} title="Rename season" aria-label={`Rename ${season.name}`}
        className="p-1 text-titos-gray-500 hover:text-titos-white transition-colors">
        <Pencil className="w-3.5 h-3.5" />
      </button>
    </div>
  )

  return (
    <form onSubmit={save} className="flex items-center gap-1.5">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false) }} aria-label="Season name"
        className="px-2 py-1 bg-titos-elevated border border-titos-border rounded text-titos-white text-sm font-semibold focus:outline-none focus:border-titos-gold/50" />
      <button type="submit" disabled={saving}
        className="px-2 py-1 rounded text-[11px] font-semibold bg-status-success/15 text-status-success border border-status-success/30 flex items-center gap-1">
        {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
      </button>
      <button type="button" onClick={() => setEditing(false)}
        className="px-2 py-1 rounded text-[11px] font-semibold bg-titos-card text-titos-gray-300 border border-titos-border flex items-center gap-1">
        <X className="w-3 h-3" /> Cancel
      </button>
    </form>
  )
}

// ─── Tiers & Divisions settings ───
const TEAMS_PER_TIER = 3
const MAX_PLAYOFF_DIVISION = 8

// Start from the stored sizes, or from the automatic split standings are
// currently showing when none are saved yet. A blank `name` means "use the
// default name for this position", so the field can be cleared to undo a
// rename rather than needing a separate reset.
function initialDivisionRows(season) {
  const stored = season.divisions || []
  const custom = stored.length > 0
  const source = custom ? stored : resolveDivisions(null, season.teams?.length || 0, season.league?.divisionCount)
  const count = Math.min(Math.max(source.length, 1), MAX_DIVISIONS)
  return Array.from({ length: count }, (_, i) => {
    const d = source.find(x => x.position === i + 1)
    return {
      position: i + 1,
      name: custom ? (d?.name ?? '') : '',
      teamCount: String(d?.teamCount ?? 0),
      courtNumber: custom && d?.courtNumber != null ? String(d.courtNumber) : '',
    }
  })
}

function SeasonSettings({ season, onChanged, setMessage }) {
  const teamCount = season.teams?.length || 0
  const tierCount = season.tiers?.length || 0
  const hasCustomDivisions = (season.divisions || []).length > 0
  const [rows, setRows] = useState(() => initialDivisionRows(season))
  const [busy, setBusy] = useState('')

  const rowTotal = rows.reduce((sum, r) => sum + (parseInt(r.teamCount, 10) || 0), 0)
  const tierSpots = tierCount * TEAMS_PER_TIER

  const send = async (method, payload, label, successText) => {
    setBusy(label)
    try {
      const res = await fetch('/api/admin/seasons', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const data = await res.json()
      if (!res.ok) setMessage(data.error || 'Error')
      else { setMessage(successText); onChanged() }
    } catch { setMessage('Network error') }
    setBusy('')
  }

  const updateRow = (i, field, value) => setRows(prev => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)))

  const saveDivisions = () => send('PATCH', {
    action: 'set-divisions',
    seasonId: season.id,
    divisions: rows.map(r => ({ position: r.position, teamCount: parseInt(r.teamCount, 10) || 0, name: r.name, courtNumber: r.courtNumber })),
  }, 'divisions', 'Divisions saved')

  // New divisions start empty — the admin moves teams into them by editing
  // the sizes above, so nothing is reshuffled until they say so.
  const addDivision = () => setRows(prev => (
    prev.length >= MAX_DIVISIONS ? prev : [...prev, { position: prev.length + 1, name: '', teamCount: '0', courtNumber: '' }]
  ))
  const removeLastDivision = () => setRows(prev => (prev.length <= 1 ? prev : prev.slice(0, -1)))

  const resetDivisions = () => {
    if (!confirm('Go back to the automatic even split for this season?')) return
    send('PATCH', { action: 'set-divisions', seasonId: season.id, divisions: [] }, 'reset', 'Divisions reset to automatic split')
  }

  const smallBtn = 'px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors disabled:opacity-50'
  const numberInput = 'w-16 px-2 py-1.5 bg-titos-elevated border border-titos-border rounded text-titos-white text-sm text-center focus:outline-none focus:border-titos-gold/50'

  return (
    <div className="border-t border-titos-border/50 px-5 py-4 bg-titos-surface/50 space-y-6">
      {/* Tiers */}
      <section>
        <h5 className="font-display text-sm font-bold text-titos-gold uppercase tracking-wider mb-2">Tiers</h5>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-titos-white text-sm font-semibold">{tierCount} tier{tierCount === 1 ? '' : 's'}</span>
          <span className={cn('text-xs', tierSpots === teamCount ? 'text-status-success' : 'text-titos-gold')}>
            {tierSpots} spots ({TEAMS_PER_TIER} per tier) · {teamCount} teams
          </span>
          <a href={`/admin/courts?season=${season.id}`}
            className={cn(smallBtn, 'sm:ml-auto bg-titos-gold/15 text-titos-gold border-titos-gold/30 hover:bg-titos-gold/25')}>
            Add or remove tiers in Court Assignments →
          </a>
        </div>
      </section>

      {/* Playoff divisions */}
      <section>
        <div className="flex items-center justify-between gap-2 mb-1">
          <h5 className="font-display text-sm font-bold text-titos-gold uppercase tracking-wider">Playoff Divisions</h5>
          <span className="text-[11px] text-titos-gray-500 uppercase tracking-wider">{hasCustomDivisions ? 'Custom sizes' : 'Automatic even split'}</span>
        </div>
        <p className="text-titos-gray-500 text-xs mb-3">
          Teams per division, from the top of the standings down. Rename a division by typing over its name, or leave the field blank to use the default. Change any of it at any time and standings update right away. A playoff bracket that&apos;s already built isn&apos;t changed; rebuild that division on the Playoffs page.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {rows.map((r, i) => {
            const size = parseInt(r.teamCount, 10) || 0
            return (
              <div key={r.position} className="card-flat rounded-lg p-3 space-y-1.5">
                <input
                  value={r.name}
                  onChange={(e) => updateRow(i, 'name', e.target.value)}
                  placeholder={divisionName(r.position)}
                  maxLength={24}
                  aria-label={`Division ${r.position} name`}
                  className={cn(
                    'w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-titos-border focus:border-titos-gold/50 rounded text-xs font-bold uppercase tracking-wider focus:outline-none',
                    divisionStyle(r.position).textClass,
                  )}
                />
                <label className="flex items-center justify-between gap-2 text-xs text-titos-gray-400">
                  Teams
                  <input type="number" min="0" max="30" value={r.teamCount} onChange={(e) => updateRow(i, 'teamCount', e.target.value)} className={numberInput} />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs text-titos-gray-400">
                  Court
                  <input type="number" min="1" max="20" placeholder="—" value={r.courtNumber} onChange={(e) => updateRow(i, 'courtNumber', e.target.value)} className={numberInput} />
                </label>
                {size > MAX_PLAYOFF_DIVISION && (
                  <p className="text-[11px] text-titos-gold">Playoff drafts support up to {MAX_PLAYOFF_DIVISION} teams.</p>
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <button onClick={addDivision} disabled={rows.length >= MAX_DIVISIONS}
            className={cn(smallBtn, 'bg-titos-gold/15 text-titos-gold border-titos-gold/30 hover:bg-titos-gold/25')}>
            <Plus className="w-3 h-3" /> Add Division
          </button>
          <button onClick={removeLastDivision} disabled={rows.length <= 1}
            className={cn(smallBtn, 'bg-titos-card text-titos-gray-300 border-titos-border hover:text-titos-white')}>
            <Trash2 className="w-3 h-3" /> Remove Last
          </button>
          <span className="text-[11px] text-titos-gray-500">
            {rows.length} of {MAX_DIVISIONS} divisions
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className={cn('text-xs font-semibold', rowTotal === teamCount ? 'text-status-success' : 'text-titos-gold')}>
            {rowTotal} of {teamCount} teams placed{rowTotal !== teamCount ? ' — sizes should add up to the team count' : ''}
          </span>
          <div className="flex gap-2 sm:ml-auto">
            {hasCustomDivisions && (
              <button onClick={resetDivisions} disabled={!!busy}
                className={cn(smallBtn, 'bg-titos-card text-titos-gray-300 border-titos-border hover:text-titos-white')}>
                {busy === 'reset' && <Loader2 className="w-3 h-3 animate-spin" />} Use Automatic Split
              </button>
            )}
            <button onClick={saveDivisions} disabled={!!busy}
              className={cn(smallBtn, 'bg-titos-gold/15 text-titos-gold border-titos-gold/30 hover:bg-titos-gold/25')}>
              {busy === 'divisions' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save Divisions
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

// ─── Week Card with full controls ───
function WeekCard({ week, season, onGenerateMatches, generatingMatches, onStatusChange, onReload, onReloadAll }) {
  const [expanded, setExpanded] = useState(false)
  const [editingDate, setEditingDate] = useState(false)
  const [newDate, setNewDate] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deletingMatches, setDeletingMatches] = useState(false)

  const matchCount = week._count?.matches || 0
  const placementCount = week._count?.tierPlacements || 0

  const handleUpdateDate = async () => {
    if (!newDate) return
    await fetch('/api/admin/weeks', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId: week.id, date: newDate + 'T12:00:00Z' }) })
    setEditingDate(false)
    onReload()
  }

  const handleDeleteWeek = async () => {
    if (!confirm(`Delete Week ${week.weekNumber}? This removes all matches, scores, and tier placements for this week.`)) return
    setDeleting(true)
    await fetch('/api/admin/weeks', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId: week.id }) })
    setDeleting(false)
    onReload()
  }

  const handleDeleteMatches = async () => {
    if (!confirm(`Delete all ${matchCount} matches for Week ${week.weekNumber}? You can regenerate them after.`)) return
    setDeletingMatches(true)
    await fetch('/api/admin/weeks', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId: week.id, matchesOnly: true }) })
    setDeletingMatches(false)
    onReload()
  }

  const handleResetStatus = async (newStatus) => {
    await fetch('/api/admin/weeks', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weekId: week.id, status: newStatus }) })
    onReload()
  }

  return (
    <div className="card-flat rounded-xl overflow-hidden">
      {/* Header row — click to expand */}
      <button onClick={() => setExpanded(!expanded)} className="w-full px-4 py-3 flex items-center justify-between hover:bg-titos-white/[0.02] transition-colors text-left">
        <div className="flex items-center gap-3">
          <span className={cn('w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0',
            week.weekNumber <= 2 ? 'bg-titos-gold/20 text-titos-gold' : 'bg-titos-charcoal text-titos-gray-300'
          )}>{week.weekNumber}</span>
          <div>
            <span className="text-titos-white text-sm font-medium">
              {week.weekNumber === 1 ? 'Placement' : week.weekNumber === 2 ? 'Week 2 (Manual)' : week.isPlayoff ? 'Playoffs' : `Week ${week.weekNumber}`}
            </span>
            <span className="text-titos-gray-400 text-xs ml-2">{new Date(week.date).toLocaleDateString()}</span>
          </div>
          <span className={cn('px-1.5 py-0.5 rounded text-[11px] font-bold uppercase',
            week.status === 'completed' ? 'bg-status-success/15 text-status-success' :
            week.status === 'active' ? 'bg-titos-gold/15 text-titos-gold' : 'bg-titos-gray-400/15 text-titos-gray-400'
          )}>{week.status}</span>
          <span className="text-titos-gray-500 text-xs">{matchCount}m · {placementCount}p</span>
        </div>
        <svg className={cn('w-4 h-4 text-titos-gray-400 transition-transform flex-shrink-0', expanded && 'rotate-180')} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </button>

      {/* Expanded controls */}
      {expanded && (
        <div className="border-t border-titos-border/20 px-4 py-3 bg-titos-surface/30 space-y-3">
          {/* Quick actions row */}
          <div className="flex flex-wrap gap-2">
            {/* Status changes */}
            {week.status === 'upcoming' && (
              <button onClick={() => onStatusChange(week.id, 'active')}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-titos-gold/10 text-titos-gold border border-titos-gold/30 hover:bg-titos-gold/20 transition-colors">
                Activate
              </button>
            )}
            {week.status === 'active' && (
              <button onClick={() => onStatusChange(week.id, 'completed')}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-status-success/10 text-status-success border border-status-success/30 hover:bg-status-success/20 transition-colors">
                Complete
              </button>
            )}
            {week.status === 'completed' && (
              <button onClick={() => handleResetStatus('active')}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-titos-gold/10 text-titos-gold border border-titos-gold/30 hover:bg-titos-gold/20 transition-colors">
                Reopen (Active)
              </button>
            )}
            {(week.status === 'active' || week.status === 'completed') && (
              <button onClick={() => handleResetStatus('upcoming')}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-titos-card text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors">
                Reset to Upcoming
              </button>
            )}

            {/* Score entry */}
            {matchCount > 0 && (
              <a href="/admin/scores" className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-status-info/10 text-status-info border border-status-info/30 hover:bg-status-info/20 transition-colors">
                Enter Scores
              </a>
            )}
          </div>

          {/* Tier & Match actions */}
          <div className="flex flex-wrap gap-2">
            {/* Setup/Edit Tiers */}
            {placementCount === 0 && (
              <SetupTiersButton weekId={week.id} seasonId={season.id} teams={season.teams || []} tiers={season.tiers || []} onDone={onReload} />
            )}
            {placementCount > 0 && (
              <SetupTiersButton weekId={week.id} seasonId={season.id} teams={season.teams || []} tiers={season.tiers || []} onDone={onReload} editMode />
            )}

            {/* Generate Matches */}
            {matchCount === 0 && placementCount > 0 && (
              <button onClick={() => onGenerateMatches(week.id)} disabled={generatingMatches[week.id]}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-titos-card text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors flex items-center gap-1">
                {generatingMatches[week.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Generate Matches
              </button>
            )}

            {/* Delete Matches (to regenerate) */}
            {matchCount > 0 && (
              <button onClick={handleDeleteMatches} disabled={deletingMatches}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-status-live/5 text-status-live/70 border border-status-live/15 hover:bg-status-live/10 hover:text-status-live transition-colors flex items-center gap-1">
                {deletingMatches ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />} Delete Matches ({matchCount})
              </button>
            )}
          </div>

          {/* Edit Date */}
          <div className="flex items-center gap-2">
            {editingDate ? (
              <>
                <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)}
                  className="px-3 py-1.5 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-xs focus:outline-none focus:border-titos-gold/50 [color-scheme:dark]" />
                <button onClick={handleUpdateDate} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-titos-gold/10 text-titos-gold border border-titos-gold/30">Save</button>
                <button onClick={() => setEditingDate(false)} className="px-3 py-1.5 rounded-lg text-[11px] text-titos-gray-400 hover:text-titos-white">Cancel</button>
              </>
            ) : (
              <button onClick={() => { setEditingDate(true); setNewDate('') }}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-titos-card text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors flex items-center gap-1">
                <Pencil className="w-3 h-3" /> Change Date
              </button>
            )}

            <div className="flex-1" />

            {/* Delete Week */}
            <button onClick={handleDeleteWeek} disabled={deleting}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase bg-status-live/5 text-status-live/60 border border-status-live/15 hover:bg-status-live/10 hover:text-status-live transition-colors flex items-center gap-1">
              {deleting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />} Delete Week
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function SetupTiersButton({ weekId, seasonId, teams, tiers: initialTiers, onDone, editMode = false }) {
  const [open, setOpen] = useState(false)
  const [assignments, setAssignments] = useState({})
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)
  const [liveTiers, setLiveTiers] = useState(initialTiers || [])

  const openSetup = async () => {
    setOpen(true)
    setLoading(true)
    try {
      // Always fetch fresh tiers — they may have been auto-created on season create
      // or may need to be created now
      let fetchedTiers = initialTiers || []

      if (!fetchedTiers.length) {
        // Try to create tiers for this season first
        await fetch('/api/admin/tier-placements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'ensure-tiers', seasonId }),
        })
        // Then fetch the season to get tiers
        const seasonsRes = await fetch('/api/admin/seasons')
        const seasonsData = await seasonsRes.json()
        const season = seasonsData.seasons?.find(s => s.id === seasonId)
        fetchedTiers = season?.tiers || []
      }

      setLiveTiers(fetchedTiers)

      if (editMode) {
        const placementsRes = await fetch(`/api/admin/tier-placements?weekId=${weekId}`)
        const placementsData = await placementsRes.json()
        const a = {}
        for (const t of fetchedTiers) { a[t.id] = [] }
        for (const p of (placementsData.placements || [])) {
          if (!a[p.tierId]) a[p.tierId] = []
          a[p.tierId].push(p.teamId)
        }
        setAssignments(a)
      } else {
        const a = {}
        for (const t of fetchedTiers) { a[t.id] = [] }
        setAssignments(a)
      }
    } catch (err) { console.error(err) }
    setLoading(false)
  }

  const assignedTeamIds = new Set(Object.values(assignments).flat())
  const unassignedTeams = teams.filter(t => !assignedTeamIds.has(t.id))

  const addToTier = (tierId, teamId) => {
    setAssignments(prev => {
      const current = prev[tierId] || []
      if (current.length >= 3) return prev // max 3 per tier
      return { ...prev, [tierId]: [...current, teamId] }
    })
  }

  const removeFromTier = (tierId, teamId) => {
    setAssignments(prev => ({ ...prev, [tierId]: (prev[tierId] || []).filter(id => id !== teamId) }))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/tier-placements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekId, assignments }),
      })
      const data = await res.json()
      if (data.success) { setOpen(false); onDone() }
    } catch (err) { console.error(err) }
    setSaving(false)
  }

  const getTeamName = (teamId) => teams.find(t => t.id === teamId)?.name || 'Unknown'

  const modal = open && typeof document !== 'undefined' ? createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)}>
      <div className="bg-titos-elevated border border-titos-border rounded-xl max-w-4xl w-full max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="p-6 border-b border-titos-border flex items-center justify-between">
          <h3 className="font-display text-lg font-black text-titos-white">
            {editMode ? 'Edit Tier Assignments' : 'Setup Tier Assignments'}
          </h3>
          <button onClick={() => setOpen(false)} className="text-titos-gray-400 hover:text-titos-white"><X className="w-5 h-5" /></button>
        </div>

        {loading ? (
          <div className="p-12 text-center"><Loader2 className="w-6 h-6 text-titos-gold mx-auto animate-spin" /></div>
        ) : (
          <div className="p-6">
            {/* Unassigned Teams */}
            {unassignedTeams.length > 0 && (
              <div className="mb-6">
                <h4 className="text-titos-gray-300 text-xs font-bold uppercase tracking-wider mb-2">Unassigned Teams ({unassignedTeams.length})</h4>
                <div className="flex flex-wrap gap-2">
                  {unassignedTeams.map(team => (
                    <span key={team.id} className="px-3 py-1.5 bg-titos-card border border-titos-border rounded-lg text-titos-white text-sm font-medium cursor-grab">
                      {team.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Tier slots */}
            <div className="grid sm:grid-cols-2 gap-4">
              {liveTiers.sort((a, b) => a.tierNumber - b.tierNumber).map(tier => {
                const tc = getTierColor(tier.tierNumber)
                const assigned = assignments[tier.id] || []
                return (
                  <div key={tier.id} className="card-flat rounded-xl overflow-hidden">
                    <div className={`px-4 py-2 flex items-center justify-between ${tc.bg}`}>
                      <span className={`font-display font-bold text-sm ${tc.text}`}>Tier {tier.tierNumber}</span>
                      <span className="text-titos-gray-400 text-xs">Court {tier.courtNumber} · {assigned.length}/3</span>
                    </div>
                    <div className="p-3 space-y-1.5 min-h-[80px]">
                      {assigned.map(teamId => (
                        <div key={teamId} className="flex items-center justify-between bg-titos-elevated rounded-lg px-3 py-2">
                          <span className="text-titos-white text-sm font-medium">{getTeamName(teamId)}</span>
                          <button onClick={() => removeFromTier(tier.id, teamId)} className="text-status-live/60 hover:text-status-live"><X className="w-3.5 h-3.5" /></button>
                        </div>
                      ))}
                      {assigned.length < 3 && (
                        <select
                          value=""
                          onChange={(e) => { if (e.target.value) addToTier(tier.id, e.target.value) }}
                          className="w-full px-3 py-2 bg-titos-surface border border-dashed border-titos-border rounded-lg text-titos-gray-400 text-sm focus:outline-none focus:border-titos-gold/50"
                        >
                          <option value="">+ Add team...</option>
                          {unassignedTeams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setOpen(false)} className="px-4 py-2 text-titos-gray-400 hover:text-titos-white text-sm">Cancel</button>
              <button onClick={handleSave} disabled={saving || unassignedTeams.length > 0} className="btn-primary text-sm disabled:opacity-50">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {unassignedTeams.length > 0 ? `${unassignedTeams.length} unassigned` : 'Save Assignments'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  ) : null

  return (
    <>
      <button onClick={openSetup}
        className="px-2.5 py-1 rounded text-[11px] font-bold uppercase bg-titos-gold/10 text-titos-gold border border-titos-gold/30 hover:bg-titos-gold/20 transition-colors flex items-center gap-1">
        <Users className="w-3 h-3" /> {editMode ? 'Edit Tiers' : 'Setup Tiers'}
      </button>
      {modal}
    </>
  )
}

// ─── Inline Add Team ───
function InlineAddTeam({ seasonId, onAdded }) {
  const [mode, setMode] = useState(null)
  const [name, setName] = useState('')
  const [captain, setCaptain] = useState('')
  const [email, setEmail] = useState('')
  const [bulk, setBulk] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const handleAddSingle = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    const res = await fetch('/api/admin/seasons', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add-teams', seasonId, teams: [{ name: name.trim(), captainName: captain.trim() || 'TBD', captainEmail: email.trim() || '' }] }) })
    const data = await res.json()
    if (data.success) { setMsg(`Added "${name.trim()}"`); setName(''); setCaptain(''); setEmail(''); onAdded() }
    setSaving(false)
  }

  const handleAddBulk = async (e) => {
    e.preventDefault()
    if (!bulk.trim()) return
    setSaving(true)
    const teams = bulk.trim().split('\n').filter(Boolean).map(line => {
      const parts = line.split(',').map(p => p.trim())
      return { name: parts[0], captainName: parts[1] || 'TBD', captainEmail: parts[2] || '' }
    })
    const res = await fetch('/api/admin/seasons', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add-teams', seasonId, teams }) })
    const data = await res.json()
    if (data.success) { setMsg(`Added ${data.count} teams`); setBulk(''); onAdded() }
    setSaving(false)
  }

  if (!mode) return (
    <div className="flex items-center gap-2">
      <button onClick={() => setMode('single')} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-titos-gold/15 text-titos-gold border border-titos-gold/30 hover:bg-titos-gold/25 transition-colors flex items-center gap-1.5">
        <Plus className="w-3 h-3" /> Add Team
      </button>
      <button onClick={() => setMode('bulk')} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-titos-elevated text-titos-gray-300 border border-titos-border hover:text-titos-white transition-colors flex items-center gap-1.5">
        <Plus className="w-3 h-3" /> Bulk Add
      </button>
    </div>
  )

  if (mode === 'single') return (
    <form onSubmit={handleAddSingle} className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Team name *" required className="px-3 py-2 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-sm placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50" />
        <input type="text" value={captain} onChange={(e) => setCaptain(e.target.value)} placeholder="Captain" className="px-3 py-2 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-sm placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50" />
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="px-3 py-2 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-sm placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50" />
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-titos-gold/15 text-titos-gold border border-titos-gold/30 flex items-center gap-1">
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add
        </button>
        <button type="button" onClick={() => { setMode(null); setMsg('') }} className="px-3 py-1.5 text-xs text-titos-gray-400 hover:text-titos-white">Cancel</button>
        {msg && <span className="text-status-success text-xs font-semibold">{msg}</span>}
      </div>
    </form>
  )

  // Live parse so you can see exactly what will be created before submitting
  const parsed = bulk.trim() ? bulk.trim().split('\n').filter(Boolean).map(line => {
    const parts = line.split(',').map(p => p.trim())
    return { name: parts[0], captainName: parts[1] || 'TBD', captainEmail: parts[2] || '' }
  }).filter(t => t.name) : []

  return (
    <form onSubmit={handleAddBulk} className="space-y-2">
      <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={4} required placeholder={'Block Party, Jessica Chen, jessica@email.com\nNet Worth, Amanda Patel'}
        className="w-full px-3 py-2 bg-titos-elevated border border-titos-border rounded-lg text-titos-white text-sm placeholder-titos-gray-500 focus:outline-none focus:border-titos-gold/50 font-mono" />
      <p className="text-titos-gray-500 text-[11px]">One per line: Team Name, Captain, Email (captain and email optional)</p>
      {parsed.length > 0 && (
        <div className="p-2.5 rounded-lg bg-titos-surface border border-titos-border/50">
          <p className="text-titos-gold text-[11px] font-bold uppercase tracking-wider mb-1.5">{parsed.length} team{parsed.length === 1 ? '' : 's'} ready</p>
          <div className="flex flex-wrap gap-1.5">
            {parsed.map((t, i) => (
              <span key={i} className="px-2 py-0.5 rounded bg-titos-elevated text-titos-gray-200 text-xs font-medium">
                {t.name}{t.captainName !== 'TBD' && <span className="text-titos-gray-500"> · {t.captainName}</span>}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving || parsed.length === 0} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-titos-gold/15 text-titos-gold border border-titos-gold/30 flex items-center gap-1 disabled:opacity-50">
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add {parsed.length > 0 ? `${parsed.length} Team${parsed.length === 1 ? '' : 's'}` : 'All'}
        </button>
        <button type="button" onClick={() => { setMode(null); setMsg('') }} className="px-3 py-1.5 text-xs text-titos-gray-400 hover:text-titos-white">Cancel</button>
        {msg && <span className="text-status-success text-xs font-semibold">{msg}</span>}
      </div>
    </form>
  )
}
