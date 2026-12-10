import {
  registerForSession,
  cancelRegistration,
  getRegistrationsForSession,
} from '../../src/services/registrationService'
import prisma from '../../src/lib/prisma'

jest.mock('../../src/lib/prisma', () => ({
  __esModule: true,
  default: {
    $executeRaw: jest.fn(),
    registration: {
      create: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
    },
    trainingSession: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
  },
}))

const mockExecuteRaw = prisma.$executeRaw as unknown as jest.Mock
const mockRegistrationCreate = prisma.registration.create as jest.Mock
const mockRegistrationCount = prisma.registration.count as jest.Mock
const mockRegistrationFindUnique = prisma.registration.findUnique as jest.Mock
const mockRegistrationFindUniqueOrThrow = prisma.registration.findUniqueOrThrow as jest.Mock
const mockRegistrationFindMany = prisma.registration.findMany as jest.Mock
const mockFindUnique = prisma.trainingSession.findUnique as jest.Mock
const mockFindUniqueOrThrow = prisma.trainingSession.findUniqueOrThrow as jest.Mock

const mockSession = {
  id: 1,
  title: 'TDD in Agentic Development Loop',
  description: 'Learn test-driven development with AI assistance.',
  date: new Date('2026-07-01T09:00:00Z'),
  capacity: 20,
  registered: 6,
  location: 'Room A',
  deliveryMode: 'In-person',
  status: 'open',
}

const mockRegistration = {
  id: 1,
  trainingSessionId: 1,
  name: 'Jane Doe',
  email: 'jane@example.com',
  status: 'confirmed',
  createdAt: new Date('2026-06-01T00:00:00Z'),
}

afterEach(() => {
  jest.clearAllMocks()
})

describe('registerForSession', () => {
  it('creates a registration and returns the updated session when a spot is available', async () => {
    mockExecuteRaw.mockResolvedValue(1)
    mockRegistrationCreate.mockResolvedValue(mockRegistration)
    mockFindUniqueOrThrow.mockResolvedValue(mockSession)

    const result = await registerForSession(1, 'Jane Doe', 'jane@example.com')

    expect(result).toEqual({
      status: 'created',
      registration: mockRegistration,
      session: mockSession,
    })
    expect(mockRegistrationCreate).toHaveBeenCalledWith({
      data: {
        trainingSessionId: 1,
        name: 'Jane Doe',
        email: 'jane@example.com',
        status: 'confirmed',
      },
    })
  })

  it('returns not_found when the session does not exist', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockFindUnique.mockResolvedValue(null)

    const result = await registerForSession(999, 'Jane Doe', 'jane@example.com')

    expect(result).toEqual({ status: 'not_found' })
    expect(mockRegistrationCreate).not.toHaveBeenCalled()
  })

  it('creates a waitlisted registration with position 1 when the session is full', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockFindUnique.mockResolvedValue({ ...mockSession, registered: 20 })
    const waitlistedRegistration = { ...mockRegistration, status: 'waitlisted' }
    mockRegistrationCreate.mockResolvedValue(waitlistedRegistration)
    mockRegistrationCount.mockResolvedValue(1)

    const result = await registerForSession(1, 'Jane Doe', 'jane@example.com')

    expect(result).toEqual({
      status: 'waitlisted',
      registration: waitlistedRegistration,
      position: 1,
    })
    expect(mockRegistrationCreate).toHaveBeenCalledWith({
      data: {
        trainingSessionId: 1,
        name: 'Jane Doe',
        email: 'jane@example.com',
        status: 'waitlisted',
      },
    })
    expect(mockRegistrationCount).toHaveBeenCalledWith({
      where: { trainingSessionId: 1, status: 'waitlisted' },
    })
  })

  it('returns the waitlist position unchanged from the count when others are already waitlisted', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockFindUnique.mockResolvedValue({ ...mockSession, registered: 20 })
    const waitlistedRegistration = { ...mockRegistration, id: 2, status: 'waitlisted' }
    mockRegistrationCreate.mockResolvedValue(waitlistedRegistration)
    mockRegistrationCount.mockResolvedValue(2)

    const result = await registerForSession(1, 'John Smith', 'john@example.com')

    expect(result).toEqual({
      status: 'waitlisted',
      registration: waitlistedRegistration,
      position: 2,
    })
  })
})

describe('cancelRegistration', () => {
  it('cancels a confirmed registration and decrements the session count', async () => {
    mockExecuteRaw.mockResolvedValue(1)
    const cancelledRegistration = { ...mockRegistration, status: 'cancelled' }
    mockRegistrationFindUniqueOrThrow.mockResolvedValue(cancelledRegistration)

    const result = await cancelRegistration(1, 1)

    expect(result).toEqual({ status: 'cancelled', registration: cancelledRegistration })
    expect(mockExecuteRaw).toHaveBeenCalledTimes(2)
  })

  it('returns not_found when the registration does not exist', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockRegistrationFindUnique.mockResolvedValue(null)

    const result = await cancelRegistration(1, 999)

    expect(result).toEqual({ status: 'not_found' })
  })

  it('returns not_found when the registration belongs to a different session', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockRegistrationFindUnique.mockResolvedValue({ ...mockRegistration, trainingSessionId: 2 })

    const result = await cancelRegistration(1, 1)

    expect(result).toEqual({ status: 'not_found' })
  })

  it('returns not_cancellable when the registration is already cancelled', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockRegistrationFindUnique.mockResolvedValue({ ...mockRegistration, status: 'cancelled' })

    const result = await cancelRegistration(1, 1)

    expect(result).toEqual({ status: 'not_cancellable' })
  })

  it('returns not_cancellable when the registration is waitlisted', async () => {
    mockExecuteRaw.mockResolvedValue(0)
    mockRegistrationFindUnique.mockResolvedValue({ ...mockRegistration, status: 'waitlisted' })

    const result = await cancelRegistration(1, 1)

    expect(result).toEqual({ status: 'not_cancellable' })
  })
})

describe('getRegistrationsForSession', () => {
  it('returns registrations partitioned into confirmed and waitlisted arrays', async () => {
    const confirmedRegistration = { ...mockRegistration, id: 1, status: 'confirmed' }
    const waitlistedRegistration = { ...mockRegistration, id: 2, status: 'waitlisted' }
    mockRegistrationFindMany.mockResolvedValue([confirmedRegistration, waitlistedRegistration])

    const result = await getRegistrationsForSession(1)

    expect(result).toEqual({
      confirmed: [confirmedRegistration],
      waitlisted: [waitlistedRegistration],
    })
    expect(mockRegistrationFindMany).toHaveBeenCalledWith({
      where: { trainingSessionId: 1, status: { in: ['confirmed', 'waitlisted'] } },
      orderBy: { createdAt: 'asc' },
    })
  })

  it('excludes cancelled registrations from both arrays', async () => {
    const confirmedRegistration = { ...mockRegistration, id: 1, status: 'confirmed' }
    mockRegistrationFindMany.mockResolvedValue([confirmedRegistration])

    const result = await getRegistrationsForSession(1)

    expect(result).toEqual({ confirmed: [confirmedRegistration], waitlisted: [] })
  })

  it('returns empty arrays for a session with no non-cancelled registrations', async () => {
    mockRegistrationFindMany.mockResolvedValue([])

    const result = await getRegistrationsForSession(1)

    expect(result).toEqual({ confirmed: [], waitlisted: [] })
  })
})
