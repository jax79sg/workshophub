import { Registration, TrainingSession } from '@prisma/client'
import prisma from '../lib/prisma'

export type RegistrationResult =
  | { status: 'created'; registration: Registration; session: TrainingSession }
  | { status: 'waitlisted'; registration: Registration; position: number }
  | { status: 'not_found' }

export async function registerForSession(
  sessionId: number,
  name: string,
  email: string
): Promise<RegistrationResult> {
  const affected = await prisma.$executeRaw`
    UPDATE training_sessions
    SET registered = registered + 1
    WHERE id = ${sessionId} AND registered < capacity
  `

  if (affected === 0) {
    const session = await prisma.trainingSession.findUnique({ where: { id: sessionId } })
    if (!session) {
      return { status: 'not_found' }
    }

    const registration = await prisma.registration.create({
      data: { trainingSessionId: sessionId, name, email, status: 'waitlisted' },
    })
    const position = await prisma.registration.count({
      where: { trainingSessionId: sessionId, status: 'waitlisted' },
    })

    return { status: 'waitlisted', registration, position }
  }

  const registration = await prisma.registration.create({
    data: { trainingSessionId: sessionId, name, email, status: 'confirmed' },
  })
  const session = await prisma.trainingSession.findUniqueOrThrow({ where: { id: sessionId } })

  return { status: 'created', registration, session }
}
