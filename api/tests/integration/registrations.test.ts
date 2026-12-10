import request from 'supertest'
import app from '../../src/app'
import prisma from '../../src/lib/prisma'

async function createSession(capacity: number) {
  return prisma.trainingSession.create({
    data: {
      title: 'Registration Test Session',
      description: 'Created for registration integration tests.',
      date: new Date('2026-09-01T09:00:00Z'),
      capacity,
      registered: 0,
      location: 'Test Room',
      deliveryMode: 'in-person',
      status: 'active',
    },
  })
}

afterEach(async () => {
  await prisma.registration.deleteMany({
    where: { trainingSession: { title: 'Registration Test Session' } },
  })
  await prisma.trainingSession.deleteMany({ where: { title: 'Registration Test Session' } })
})

describe('POST /api/training-sessions/:id/registrations', () => {
  it('returns 201 with registration details and an incremented registered count', async () => {
    const session = await createSession(5)

    const response = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })

    expect(response.status).toBe(201)
    expect(response.body.registration).toMatchObject({
      trainingSessionId: session.id,
      name: 'Jane Doe',
      email: 'jane@example.com',
      status: 'confirmed',
    })
    expect(response.body.session.registered).toBe(session.registered + 1)
  })

  it('returns 400 when required fields are missing', async () => {
    const session = await createSession(5)

    const response = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({})

    expect(response.status).toBe(400)
    expect(response.body.error).toBeDefined()
  })

  it('returns 404 when the session does not exist', async () => {
    const response = await request(app)
      .post('/api/training-sessions/999999/registrations')
      .send({ name: 'Jane Doe', email: 'jane@example.com' })

    expect(response.status).toBe(404)
    expect(response.body.error).toBeDefined()
  })

  it('returns 202 with waitlisted status and position 1 when the session is full', async () => {
    const session = await createSession(1)

    const first = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'First Person', email: 'first@example.com' })
    expect(first.status).toBe(201)

    const second = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Second Person', email: 'second@example.com' })

    expect(second.status).toBe(202)
    expect(second.body.status).toBe('waitlisted')
    expect(second.body.position).toBe(1)
  })

  it('returns position 2 for the second waitlisted registration', async () => {
    const session = await createSession(1)

    await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'First Person', email: 'first@example.com' })

    const secondWaitlisted = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Second Person', email: 'second@example.com' })
    expect(secondWaitlisted.body.position).toBe(1)

    const thirdWaitlisted = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Third Person', email: 'third@example.com' })

    expect(thirdWaitlisted.status).toBe(202)
    expect(thirdWaitlisted.body.status).toBe('waitlisted')
    expect(thirdWaitlisted.body.position).toBe(2)
  })
})
