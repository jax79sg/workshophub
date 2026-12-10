import { useEffect, useState } from 'react'
import type { TrainingSession } from '../types'
import TrainingSessionCard from '../components/TrainingSessionCard'
import { API_BASE } from '../lib/api'
import './TrainingSessionsPage.css'

function TrainingSessionsPage() {
  const [sessions, setSessions] = useState<TrainingSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch(`${API_BASE}/api/training-sessions`)
      .then((res) => {
        if (!res.ok) throw new Error(`Server error: ${res.status}`)
        return res.json()
      })
      .then((data: TrainingSession[]) => {
        setSessions(data)
        setLoading(false)
      })
      .catch((err: Error) => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  if (loading) {
    return <div className="page-state">Loading training sessions...</div>
  }

  if (error) {
    return (
      <div className="page-state page-state--error">
        <p>Failed to load training sessions.</p>
        <p className="error-detail">{error}</p>
      </div>
    )
  }

  if (sessions.length === 0) {
    return <div className="page-state">No training sessions available.</div>
  }

  function handleRegistered(sessionId: number) {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === sessionId ? { ...session, registered: session.registered + 1 } : session
      )
    )
  }

  function handleCancelled(sessionId: number) {
    setSessions((prev) =>
      prev.map((session) =>
        session.id === sessionId ? { ...session, registered: session.registered - 1 } : session
      )
    )
  }

  return (
    <section className="sessions-page">
      <h2 className="sessions-heading">Available Training Sessions</h2>
      <p className="sessions-count">
        {sessions.length} session{sessions.length !== 1 ? 's' : ''} available
      </p>
      <div className="sessions-grid">
        {sessions.map((session) => (
          <TrainingSessionCard
            key={session.id}
            session={session}
            onRegistered={handleRegistered}
            onCancelled={handleCancelled}
          />
        ))}
      </div>
    </section>
  )
}

export default TrainingSessionsPage
