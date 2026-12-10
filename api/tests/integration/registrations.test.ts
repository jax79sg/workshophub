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

describe('DELETE /api/training-sessions/:id/registrations/:registrationId', () => {
  it('returns 200 and decrements the registered count when cancelling a confirmed registration', async () => {
    const session = await createSession(5)

    const created = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    const registrationId = created.body.registration.id

    const response = await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/${registrationId}`
    )

    expect(response.status).toBe(200)
    expect(response.body).toEqual({
      status: 'cancelled',
      registration: expect.objectContaining({ id: registrationId, status: 'cancelled' }),
    })

    const sessionAfter = await request(app).get(`/api/training-sessions/${session.id}`)
    expect(sessionAfter.body.registered).toBe(session.registered)
  })

  it('returns 404 when the registration does not exist', async () => {
    const session = await createSession(5)

    const response = await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/999999`
    )

    expect(response.status).toBe(404)
    expect(response.body.error).toBeDefined()
  })

  it('returns 409 when cancelling the same registration twice', async () => {
    const session = await createSession(5)

    const created = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    const registrationId = created.body.registration.id

    const first = await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/${registrationId}`
    )
    expect(first.status).toBe(200)

    const second = await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/${registrationId}`
    )

    expect(second.status).toBe(409)
    expect(second.body.error).toBeDefined()
  })

  it('returns 404 when the registration belongs to a different session', async () => {
    const sessionA = await createSession(5)
    const sessionB = await createSession(5)

    const created = await request(app)
      .post(`/api/training-sessions/${sessionA.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    const registrationId = created.body.registration.id

    const response = await request(app).delete(
      `/api/training-sessions/${sessionB.id}/registrations/${registrationId}`
    )

    expect(response.status).toBe(404)
    expect(response.body.error).toBeDefined()
  })
})

describe('GET /api/training-sessions/:id/registrations', () => {
  it('returns 200 with correctly grouped confirmed and waitlisted arrays', async () => {
    const session = await createSession(1)

    const confirmedResponse = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    expect(confirmedResponse.status).toBe(201)

    const waitlistedResponse = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'John Smith', email: 'john@example.com' })
    expect(waitlistedResponse.status).toBe(202)

    const response = await request(app).get(`/api/training-sessions/${session.id}/registrations`)

    expect(response.status).toBe(200)
    expect(response.body.confirmed).toHaveLength(1)
    expect(response.body.confirmed[0]).toMatchObject({ name: 'Jane Doe', status: 'confirmed' })
    expect(response.body.waitlisted).toHaveLength(1)
    expect(response.body.waitlisted[0]).toMatchObject({ name: 'John Smith', status: 'waitlisted' })
  })

  it('does not include a cancelled registration in either array', async () => {
    const session = await createSession(5)

    const created = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    const registrationId = created.body.registration.id

    await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/${registrationId}`
    )

    const response = await request(app).get(`/api/training-sessions/${session.id}/registrations`)

    expect(response.status).toBe(200)
    expect(response.body.confirmed).toHaveLength(0)
    expect(response.body.waitlisted).toHaveLength(0)
  })

  it('returns 404 for a nonexistent session', async () => {
    const response = await request(app).get('/api/training-sessions/999999/registrations')

    expect(response.status).toBe(404)
    expect(response.body.error).toBeDefined()
  })

  it('returns 200 with both arrays empty for a session with only cancelled registrations', async () => {
    const session = await createSession(5)

    const created = await request(app)
      .post(`/api/training-sessions/${session.id}/registrations`)
      .send({ name: 'Jane Doe', email: 'jane@example.com' })
    const registrationId = created.body.registration.id

    await request(app).delete(
      `/api/training-sessions/${session.id}/registrations/${registrationId}`
    )

    const response = await request(app).get(`/api/training-sessions/${session.id}/registrations`)

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ confirmed: [], waitlisted: [] })
  })
})
