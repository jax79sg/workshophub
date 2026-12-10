export interface TrainingSession {
  id: number
  title: string
  description: string
  date: string
  capacity: number
  registered: number
  location: string
  deliveryMode: string
  status: string
  createdAt: string
  updatedAt: string
}

export interface Registration {
  id: number
  trainingSessionId: number
  name: string
  email: string
  status: string
  createdAt: string
}

export interface RegistrationsForSession {
  confirmed: Registration[]
  waitlisted: Registration[]
}
