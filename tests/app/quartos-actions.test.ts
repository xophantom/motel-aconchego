import { vi, describe, it, expect, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const session = vi.hoisted(() => ({ current: null as null | { id: number; name: string; role: string } }))
vi.mock('@/server/session', () => ({ getCurrentUser: async () => session.current }))

import { db } from '@/server/db'
import { checkInAction, setRoomStatusAction, addPrepaidAction, editCheckInAction, walkinSaleAction } from '@/app/quartos/actions'

beforeEach(async () => {
  await db.loyaltyRedemption.deleteMany()
  await db.cashMovement.deleteMany(); await db.stay.deleteMany(); await db.room.deleteMany()
  await db.rate.deleteMany(); await db.roomCategory.deleteMany(); await db.employee.deleteMany()
  await db.employee.create({ data: { id: 1, name: 'Boss', username: 'boss', role: 'reception', passwordHash: 'x' } })
  const cat = await db.roomCategory.create({ data: { code: 'C', description: 'Rust', billing: 'motel', maxPeriodMin: 720, includedGuests: 2 } })
  await db.rate.create({ data: { categoryId: cat.id, day: 'normal', minPeriodMin: 180, basePrice: 75, excessPrice30m: 15, overnightPrice: 160, extraGuestPrice: 25 } })
  await db.room.create({ data: { number: '01', status: 'free', categoryId: cat.id } })
  session.current = { id: 1, name: 'Boss', role: 'reception' }
})

function form(o: Record<string, string>) { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }

describe('quartos actions', () => {
  it('checkInAction occupies the room', async () => {
    const res = await checkInAction({ ok: false }, form({ roomNumber: '01', day: 'normal', guests: '2', prepaidAmount: '0' }))
    expect(res.ok).toBe(true)
    expect((await db.room.findUniqueOrThrow({ where: { number: '01' } })).status).toBe('occupied')
  })
  it('setRoomStatusAction maintenance requires reason', async () => {
    const res = await setRoomStatusAction({ ok: false }, form({ number: '01', status: 'maintenance' }))
    expect(res.ok).toBe(false)
  })
  it('checkInAction treats an empty entry time as now', async () => {
    const res = await checkInAction({ ok: false }, form({ roomNumber: '01', day: 'normal', guests: '2', prepaidAmount: '0', checkInTime: '' }))
    expect(res.ok).toBe(true)
  })
  it('addPrepaidAction requires a positive amount', async () => {
    await checkInAction({ ok: false }, form({ roomNumber: '01', day: 'normal', guests: '2', prepaidAmount: '0' }))
    expect((await addPrepaidAction('01', { ok: false }, form({ amount: '0' }))).ok).toBe(false)
    expect((await addPrepaidAction('01', { ok: false }, form({ amount: '25' }))).ok).toBe(true)
  })
  it('editCheckInAction rejects a malformed time', async () => {
    await checkInAction({ ok: false }, form({ roomNumber: '01', day: 'normal', guests: '2', prepaidAmount: '0' }))
    const res = await editCheckInAction('01', { ok: false }, form({ checkInTime: '99:99' }))
    expect(res).toEqual({ ok: false, error: 'Informe o horário (HH:MM).' })
  })
})

describe('walkinSaleAction', () => {
  it('returns the sale id, so the dialog prints its receipt', async () => {
    await db.product.upsert({ where: { code: 'CLA' }, update: {}, create: { code: 'CLA', description: 'Cerveja', price: 10 } })
    await db.room.create({ data: { number: '99', status: 'free' } }) // walk-ins hang on room 99
    const f = new FormData(); f.set('items', JSON.stringify([{ productCode: 'CLA', qty: 2 }]))
    const res = await walkinSaleAction({ ok: false }, f)
    expect(res.ok).toBe(true)
    const sale = await db.stay.findUniqueOrThrow({ where: { id: BigInt(res.stayId!) } })
    expect(sale.type).toBe('walkin')
    expect(Number(sale.consumptionAmount)).toBe(20)
  })
})
