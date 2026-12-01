import { vi, describe, it, expect, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
import { db } from '@/server/db'
import { authorizeCredentials } from '@/server/auth'
import { hashPassword } from '@/server/password'

beforeEach(async () => { await db.employee.deleteMany() })

describe('authorizeCredentials', () => {
  it('returns user for valid active credentials', async () => {
    await db.employee.create({ data: { name: 'Estela', username: 'estela', role: 'reception', passwordHash: await hashPassword('abcdef'), active: true } })
    const u = await authorizeCredentials('estela', 'abcdef')
    expect(u).toMatchObject({ name: 'Estela', role: 'reception' })
  })
  it('returns null for wrong password', async () => {
    await db.employee.create({ data: { name: 'E', username: 'e', role: 'reception', passwordHash: await hashPassword('abcdef'), active: true } })
    expect(await authorizeCredentials('e', 'nope')).toBeNull()
  })
  it('returns null for inactive user', async () => {
    await db.employee.create({ data: { name: 'E', username: 'gone', role: 'reception', passwordHash: await hashPassword('abcdef'), active: false } })
    expect(await authorizeCredentials('gone', 'abcdef')).toBeNull()
  })
})

describe('authorizeCredentials · username as typed on the tablet', () => {
  it('ignores case and surrounding spaces', async () => {
    await db.employee.create({ data: { name: 'Vanessa', username: 'Vanessa França', role: 'reception', passwordHash: await hashPassword('abcdef') } })
    expect(await authorizeCredentials('vanessa frança ', 'abcdef')).toMatchObject({ name: 'Vanessa' })
    expect(await authorizeCredentials('  VANESSA FRANÇA', 'abcdef')).toMatchObject({ name: 'Vanessa' })
  })
  it('an exact match wins when two usernames differ only by case', async () => {
    await db.employee.create({ data: { name: 'Upper', username: 'Ana', role: 'reception', passwordHash: await hashPassword('upper1') } })
    await db.employee.create({ data: { name: 'Lower', username: 'ana', role: 'reception', passwordHash: await hashPassword('lower1') } })
    expect(await authorizeCredentials('ana', 'lower1')).toMatchObject({ name: 'Lower' })
    expect(await authorizeCredentials('Ana', 'upper1')).toMatchObject({ name: 'Upper' })
    expect(await authorizeCredentials('ANA', 'lower1')).toBeNull() // ambiguous
  })
})
