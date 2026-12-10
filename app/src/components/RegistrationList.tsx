import type { Registration } from '../types'
import { formatDate, formatTime } from '../lib/formatDate'
import './RegistrationList.css'

interface Props {
  label: string
  registrations: Registration[]
}

function RegistrationList({ label, registrations }: Props) {
  return (
    <div className="registration-list">
      <h3 className="registration-list__heading">
        {label} ({registrations.length})
      </h3>
      {registrations.length > 0 && (
        <ul className="registration-list__entries">
          {registrations.map((registration) => (
            <li key={registration.id} className="registration-list__entry">
              <span className="registration-list__name">{registration.name}</span>
              <span className="registration-list__email">{registration.email}</span>
              <span className="registration-list__date">
                {formatDate(registration.createdAt)} {formatTime(registration.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default RegistrationList
