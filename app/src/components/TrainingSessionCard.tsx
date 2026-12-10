import { FormEvent, useState } from 'react'
import type { TrainingSession } from '../types'
import { API_BASE } from '../lib/api'
import './TrainingSessionCard.css'

interface Props {
  session: TrainingSession
  onRegistered: (sessionId: number) => void
  onCancelled: (sessionId: number) => void
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-SG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function formatTime(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString('en-SG', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function deliveryModeLabel(mode: string): string {
  const labels: Record<string, string> = {
    'in-person': 'In Person',
    online: 'Online',
    hybrid: 'Hybrid',
  }
  return labels[mode] ?? mode
}

type RegistrationState =
  'idle' | 'submitting' | 'success' | 'waitlisted' | 'error' | 'cancelling' | 'cancelled'

function TrainingSessionCard({ session, onRegistered, onCancelled }: Props) {
  const spotsLeft = session.capacity - session.registered
  const isFull = spotsLeft <= 0

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [registrationState, setRegistrationState] = useState<RegistrationState>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [waitlistPosition, setWaitlistPosition] = useState<number | null>(null)
  const [registrationId, setRegistrationId] = useState<number | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRegistrationState('submitting')
    setErrorMessage(null)

    try {
      const response = await fetch(
        `${API_BASE}/api/training-sessions/${session.id}/registrations`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email }),
        }
      )
      const body = await response.json()

      if (!response.ok) {
        setRegistrationState('error')
        setErrorMessage(body.error ?? 'Registration failed.')
        return
      }

      if (body.status === 'waitlisted') {
        setRegistrationState('waitlisted')
        setWaitlistPosition(body.position)
        return
      }

      setRegistrationId(body.registration.id)
      setRegistrationState('success')
      onRegistered(session.id)
    } catch {
      setRegistrationState('error')
      setErrorMessage('Registration failed. Please try again.')
    }
  }

  async function handleCancel() {
    if (registrationId === null) {
      return
    }

    const confirmed = window.confirm(
      `Are you sure you want to cancel your registration for ${session.title}?`
    )
    if (!confirmed) {
      return
    }

    setRegistrationState('cancelling')
    setErrorMessage(null)

    try {
      const response = await fetch(
        `${API_BASE}/api/training-sessions/${session.id}/registrations/${registrationId}`,
        { method: 'DELETE' }
      )
      const body = await response.json()

      if (!response.ok) {
        setRegistrationState('success')
        setErrorMessage(body.error ?? 'Cancellation failed.')
        return
      }

      setRegistrationState('cancelled')
      onCancelled(session.id)
    } catch {
      setRegistrationState('success')
      setErrorMessage('Cancellation failed. Please try again.')
    }
  }

  return (
    <article className={`session-card ${isFull ? 'session-card--full' : ''}`}>
      <div className="session-card__header">
        <span className={`session-badge session-badge--${session.deliveryMode}`}>
          {deliveryModeLabel(session.deliveryMode)}
        </span>
        {isFull && <span className="session-badge session-badge--full">Full</span>}
      </div>

      <h3 className="session-card__title">{session.title}</h3>
      <p className="session-card__description">{session.description}</p>

      <div className="session-card__meta">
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
        <div className="meta-item">
          <span className="meta-label">Capacity</span>
          <span className="meta-value">
            {session.registered} / {session.capacity} registered
            {!isFull && (
              <span className="spots-left">
                {' '}
                ({spotsLeft} spot{spotsLeft !== 1 ? 's' : ''} left)
              </span>
            )}
          </span>
        </div>
      </div>

      <div className="session-card__registration">
        {registrationState === 'cancelled' ? (
          <p className="registration-cancelled">Your registration has been cancelled.</p>
        ) : registrationState === 'success' || registrationState === 'cancelling' ? (
          <div>
            <p className="registration-success">You're registered! Check your email for details.</p>
            <button
              type="button"
              className="registration-cancel-button"
              onClick={handleCancel}
              disabled={registrationState === 'cancelling'}
            >
              {registrationState === 'cancelling' ? 'Cancelling…' : 'Cancel Registration'}
            </button>
            {errorMessage && <p className="registration-error">{errorMessage}</p>}
          </div>
        ) : registrationState === 'waitlisted' ? (
          <p className="registration-waitlisted">
            You're on the waitlist (position {waitlistPosition}). We'll notify you if a spot opens
            up.
          </p>
        ) : (
          <form className="registration-form" onSubmit={handleSubmit}>
            <input
              type="text"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <input
              type="email"
              placeholder="Your email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <button type="submit" disabled={registrationState === 'submitting'}>
              {registrationState === 'submitting'
                ? isFull
                  ? 'Joining…'
                  : 'Registering…'
                : isFull
                  ? 'Join Waitlist'
                  : 'Register'}
            </button>
            {registrationState === 'error' && errorMessage && (
              <p className="registration-error">{errorMessage}</p>
            )}
          </form>
        )}
      </div>
    </article>
  )
}

export default TrainingSessionCard
