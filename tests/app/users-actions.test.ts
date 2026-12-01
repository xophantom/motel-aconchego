import { vi, describe, it, expect, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
const session = vi.hoisted(() => ({ current: null as null | { id: number; name: string; role: string } }))
vi.mock('@/server/session', () => ({ getCurrentUser: async () => session.current }))

import { db } from '@/server/db'
import { createUserAction, updateUserAction } from '@/app/(admin)/users/actions'
import { hashPassword, verifyPassword } from '@/server/password'

beforeEach(async () => {
  await db.employee.deleteMany()
  session.current = { id: 1, name: 'Boss', role: 'manager' }
})

function form(obj: Record<string, string>) {
  const f = new FormData()
  for (const [k, v] of Object.entries(obj)) f.set(k, v)
  return f
}

describe('createUserAction', () => {
  it('creates on valid input', async () => {
    const res = await createUserAction({ ok: false }, form({ name: 'Estela', username: 'estela', role: 'reception', password: 'abcdef' }))
    expect(res.ok).toBe(true)
    expect(await db.employee.count()).toBe(1)
  })
  it('returns field error on short password', async () => {
    const res = await createUserAction({ ok: false }, form({ name: 'X', username: 'x', role: 'reception', password: '123' }))
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/senha/i)
  })
  it('rejects duplicate username', async () => {
    await db.employee.create({ data: { name: 'A', username: 'estela', role: 'reception', passwordHash: 'x' } })
    const res = await createUserAction({ ok: false }, form({ name: 'B', username: 'estela', role: 'reception', password: 'abcdef' }))
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/já existe|exists/i)
  })
})

describe('updateUserAction', () => {
  it('renames, trimming spaces', async () => {
    const e = await db.employee.create({ data: { name: 'Administrador', username: 'admin', role: 'manager', passwordHash: 'x' } })
    const res = await updateUserAction(e.id, { ok: false }, form({ name: '  Lúcio  ', role: 'manager', active: 'on' }))
    expect(res.ok).toBe(true)
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).name).toBe('Lúcio')
  })
  it('rejects a blank name', async () => {
    const e = await db.employee.create({ data: { name: 'Administrador', username: 'admin', role: 'manager', passwordHash: 'x' } })
    const res = await updateUserAction(e.id, { ok: false }, form({ name: '   ', role: 'manager', active: 'on' }))
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/nome/i)
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).name).toBe('Administrador')
  })
})

describe('updateUserAction · nova senha no mesmo Salvar', () => {
  const pwdOf = async (id: number) => (await db.employee.findUniqueOrThrow({ where: { id } })).passwordHash
  it('changes the password when filled in', async () => {
    await db.employee.create({ data: { id: 1, name: 'Boss', username: 'boss', role: 'manager', passwordHash: 'x' } }) // the audit row points at the session
    const e = await db.employee.create({ data: { name: 'Priscila', username: 'Priscila', role: 'reception', passwordHash: await hashPassword('antiga1') } })
    const res = await updateUserAction(e.id, { ok: false }, form({ name: 'Priscila', role: 'reception', active: 'on', password: 'nova123' }))
    expect(res.ok).toBe(true)
    expect(await verifyPassword('nova123', await pwdOf(e.id))).toBe(true)
    expect(await db.eventLog.count({ where: { type: 'user.reset', entityId: String(e.id) } })).toBe(1)
  })
  it('keeps the current password when left blank', async () => {
    const e = await db.employee.create({ data: { name: 'Priscila', username: 'Priscila', role: 'reception', passwordHash: await hashPassword('antiga1') } })
    const res = await updateUserAction(e.id, { ok: false }, form({ name: 'Priscila', role: 'reception', active: 'on', password: '' }))
    expect(res.ok).toBe(true)
    expect(await verifyPassword('antiga1', await pwdOf(e.id))).toBe(true)
  })
  it('rejects a short password and saves nothing', async () => {
    const e = await db.employee.create({ data: { name: 'Priscila', username: 'Priscila', role: 'reception', passwordHash: await hashPassword('antiga1') } })
    const res = await updateUserAction(e.id, { ok: false }, form({ name: 'Outro nome', role: 'reception', active: 'on', password: '123' }))
    expect(res).toEqual({ ok: false, error: 'Senha precisa de ao menos 6 caracteres.' })
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).name).toBe('Priscila')
    expect(await verifyPassword('antiga1', await pwdOf(e.id))).toBe(true)
  })
})
