import { Registration, TrainingSession } from '@prisma/client'
import prisma from '../lib/prisma'

export type RegistrationResult =
  | { status: 'created'; registration: Registration; session: TrainingSession }
  | { status: 'waitlisted'; registration: Registration; position: number }
  | { status: 'not_found' }

export type CancelResult =
  | { status: 'cancelled'; registration: Registration }
  | { status: 'not_found' }
  | { status: 'not_cancellable' }

export type RegistrationsForSession = {
  confirmed: Registration[]
  waitlisted: Registration[]
}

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

export async function cancelRegistration(
  sessionId: number,
  registrationId: number
): Promise<CancelResult> {
  const affected = await prisma.$executeRaw`
    UPDATE registrations
    SET status = 'cancelled'
    WHERE id = ${registrationId} AND trainingSessionId = ${sessionId} AND status = 'confirmed'
  `

  if (affected === 0) {
    const registration = await prisma.registration.findUnique({ where: { id: registrationId } })
    if (!registration || registration.trainingSessionId !== sessionId) {
      return { status: 'not_found' }
    }

    return { status: 'not_cancellable' }
  }

  await prisma.$executeRaw`
    UPDATE training_sessions
    SET registered = registered - 1
    WHERE id = ${sessionId} AND registered > 0
  `

  // Extension point for WH-5: promoteFromWaitlist(sessionId) would be called here.

  const registration = await prisma.registration.findUniqueOrThrow({
    where: { id: registrationId },
  })

  return { status: 'cancelled', registration }
}

export async function getRegistrationsForSession(
  sessionId: number
): Promise<RegistrationsForSession> {
  const registrations = await prisma.registration.findMany({
    where: { trainingSessionId: sessionId, status: { in: ['confirmed', 'waitlisted'] } },
    orderBy: { createdAt: 'asc' },
  })

  const confirmed = registrations.filter((registration) => registration.status === 'confirmed')
  const waitlisted = registrations.filter((registration) => registration.status === 'waitlisted')

  return { confirmed, waitlisted }
}
