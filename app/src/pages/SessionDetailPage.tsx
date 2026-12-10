import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { TrainingSession, RegistrationsForSession } from '../types'
import { formatDate, formatTime } from '../lib/formatDate'
import RegistrationList from '../components/RegistrationList'
import { API_BASE } from '../lib/api'
import './SessionDetailPage.css'

function SessionDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [session, setSession] = useState<TrainingSession | null>(null)
  const [registrations, setRegistrations] = useState<RegistrationsForSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      try {
        const [sessionRes, registrationsRes] = await Promise.all([
          fetch(`${API_BASE}/api/training-sessions/${id}`),
          fetch(`${API_BASE}/api/training-sessions/${id}/registrations`),
        ])

        if (!sessionRes.ok) throw new Error(`Server error: ${sessionRes.status}`)
        if (!registrationsRes.ok) throw new Error(`Server error: ${registrationsRes.status}`)

        const sessionData: TrainingSession = await sessionRes.json()
        const registrationsData: RegistrationsForSession = await registrationsRes.json()

        setSession(sessionData)
        setRegistrations(registrationsData)
        setLoading(false)
      } catch (err) {
        setError((err as Error).message)
        setLoading(false)
      }
    }

    load()
  }, [id])

  if (loading) {
    return <div className="page-state">Loading session...</div>
  }

  if (error || !session || !registrations) {
    return (
      <div className="page-state page-state--error">
        <p>Failed to load session.</p>
        {error && <p className="error-detail">{error}</p>}
      </div>
    )
  }

  const hasRegistrations = registrations.confirmed.length > 0 || registrations.waitlisted.length > 0

  return (
    <section className="session-detail-page">
      <h2 className="session-detail-page__title">{session.title}</h2>
      <p className="session-detail-page__description">{session.description}</p>

      <div className="session-detail-page__meta">
        <div className="meta-item">
          <span className="meta-label">Date</span>
          <span className="meta-value">{formatDate(session.date)}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">Time</span>
          <span className="meta-value">{formatTime(session.date)}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">Location</span>
          <span className="meta-value">{session.location}</span>
        </div>
      </div>

      <h3 className="session-detail-page__registrations-heading">Registrations</h3>
      {hasRegistrations ? (
        <>
          <RegistrationList label="Confirmed" registrations={registrations.confirmed} />
          <RegistrationList label="Waitlist" registrations={registrations.waitlisted} />
        </>
      ) : (
        <p className="page-state">No registrations yet</p>
      )}
    </section>
  )
}

export default SessionDetailPage
