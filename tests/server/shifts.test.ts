import { vi, describe, it, expect, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
const session = vi.hoisted(() => ({ current: null as null | { id: number; name: string; role: string } }))
vi.mock('@/server/session', () => ({ getCurrentUser: async () => session.current }))

import { db } from '@/server/db'
import { getOrOpenCurrentShift, closeShift, addCashMovement, currentShiftSummary, getCurrentOpenShift, shiftReport, reopenShift, reopenableShift, withdrawalReceipt } from '@/server/data/shifts'
import { hashPassword } from '@/server/password'

beforeEach(async () => {
  await db.eventLog.deleteMany()
  await db.loyaltyRedemption.deleteMany()
  await db.cashMovement.deleteMany(); await db.stay.deleteMany(); await db.shift.deleteMany(); await db.employee.deleteMany()
  await db.employee.create({ data: { id: 1, name: 'Boss', username: 'boss', role: 'reception', passwordHash: await hashPassword('boss123') } })
  session.current = { id: 1, name: 'Boss', role: 'reception' }
})

describe('shifts DAL', () => {
  it('records sangria as negative and supply as positive, attached to the open shift', async () => {
    const s = await getOrOpenCurrentShift()
    const w = await addCashMovement({ type: 'withdrawal', amount: 40, method: 'cash' })
    const sup = await addCashMovement({ type: 'supply', amount: 25 })
    expect(Number(w.amount)).toBe(-40)
    expect(Number(sup.amount)).toBe(25)
    expect(w.shiftId).toBe(s.id)
  })

  it('correction is manager-only', async () => {
    await getOrOpenCurrentShift()
    await expect(addCashMovement({ type: 'correction', amount: 10 })).rejects.toThrow(/forbidden/i)
    session.current = { id: 1, name: 'Boss', role: 'manager' }
    const c = await addCashMovement({ type: 'correction', amount: -10 })
    expect(Number(c.amount)).toBe(-10)
  })

  it('computes metrics by shiftId: nAptos, totals, ticket médio, saldo', async () => {
    const s = await getOrOpenCurrentShift() // opening 150 (no prior shift, default fundo)
    const t = new Date()
    // two stays closed in THIS shift, one closed under another shift (must be ignored)
    await db.stay.create({ data: { type: 'room', checkIn: t, checkOut: t, status: 'closed', day: 'normal', guests: 2, stayAmount: 75, consumptionAmount: 10, shiftId: s.id } })
    await db.stay.create({ data: { type: 'room', checkIn: t, checkOut: t, status: 'closed', day: 'normal', guests: 2, stayAmount: 85, consumptionAmount: 0, shiftId: s.id } })
    await db.stay.create({ data: { type: 'room', checkIn: t, checkOut: t, status: 'closed', day: 'normal', guests: 2, stayAmount: 999, consumptionAmount: 500, shiftId: null } })
    await db.cashMovement.create({ data: { type: 'stay', amount: 75, employeeId: 1, shiftId: s.id, occurredAt: t } })
    await db.cashMovement.create({ data: { type: 'stay', amount: 85, employeeId: 1, shiftId: s.id, occurredAt: t } })
    await addCashMovement({ type: 'withdrawal', amount: 50, method: 'cash' })

    const { metrics } = await currentShiftSummary()
    expect(metrics!.nAptos).toBe(2)
    expect(metrics!.totalEstadias).toBe(160)
    expect(metrics!.totalConsumo).toBe(10)
    expect(metrics!.totalSangrias).toBe(-50)
    expect(metrics!.retiradoDinheiro).toBe(50)
    expect(metrics!.ticketMedio).toBe(80)
    expect(metrics!.saldo).toBe(260) // 150 + 160 - 50
  })

  it('closeShift closes; the next shift opens right away carrying the saldo', async () => {
    const s = await getOrOpenCurrentShift()
    await addCashMovement({ type: 'supply', amount: 50 })
    await closeShift(s.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    expect(await getCurrentOpenShift()).toBeNull()
    const next = await getOrOpenCurrentShift()
    expect(next.id).not.toBe(s.id)
    expect(Number(next.openingBalance)).toBe(200) // 150 + 50
  })

  it('closeShift rejects a wrong operator password and leaves the shift open', async () => {
    const s = await getOrOpenCurrentShift()
    await expect(closeShift(s.id, { finalWithdrawCash: 0, cardSlips: [], password: 'wrong' })).rejects.toThrow(/senha/i)
    expect(await getCurrentOpenShift()).not.toBeNull()
  })

  it('shiftReport lists only the stays closed in that shift', async () => {
    const s = await getOrOpenCurrentShift()
    const t = new Date()
    await db.stay.create({ data: { type: 'room', checkIn: t, checkOut: t, status: 'closed', day: 'normal', guests: 2, stayAmount: 120, consumptionAmount: 0, shiftId: s.id } })
    await db.stay.create({ data: { type: 'room', checkIn: t, checkOut: t, status: 'closed', day: 'normal', guests: 2, stayAmount: 999, consumptionAmount: 0, shiftId: null } })
    const rep = await shiftReport(s.id)
    expect(rep.lines).toHaveLength(1)
    expect(rep.lines[0].stayAmount).toBe(120)
  })
})

describe('audit trail', () => {
  it('auto-open writes shift.open', async () => {
    const shift = await getOrOpenCurrentShift()
    const ev = await db.eventLog.findMany({ where: { type: 'shift.open' } })
    expect(ev).toHaveLength(1)
    expect(ev[0].entityId).toBe(String(shift.id))
  })

  it('addCashMovement writes cash.<type>', async () => {
    await getOrOpenCurrentShift()
    await addCashMovement({ type: 'withdrawal', amount: 20, method: 'cash', description: 'Troco' })
    const ev = await db.eventLog.findMany({ where: { type: 'cash.withdrawal' } })
    expect(ev).toHaveLength(1)
    expect(ev[0].entity).toBe('cash')
  })

  it('closeShift writes shift.close', async () => {
    const shift = await getOrOpenCurrentShift()
    await closeShift(shift.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    const ev = await db.eventLog.findMany({ where: { type: 'shift.close' } })
    expect(ev).toHaveLength(1)
    expect(ev[0].entityId).toBe(String(shift.id))
  })
})

describe('money paid in an earlier shift', () => {
  it('stays prepaid in a previous shift count in the totals but not in what this shift received', async () => {
    const night = await getOrOpenCurrentShift()
    const t = new Date()
    // prepaid 160 at the entry, during the night
    const stay = await db.stay.create({ data: { type: 'room', checkIn: t, status: 'open', day: 'normal', guests: 2, prepaidAmount: 160 } })
    await db.cashMovement.create({ data: { type: 'stay', stayId: stay.id, amount: 160, employeeId: 1, shiftId: night.id, occurredAt: t } })
    await closeShift(night.id, { finalWithdrawCash: 0, cardSlips: [160], password: 'boss123' })
    const day = await getOrOpenCurrentShift()
    // checkout in the day shift: 160 + 10 consumption, 10 left to pay
    await db.stay.update({ where: { id: stay.id }, data: { status: 'closed', checkOut: t, stayAmount: 160, consumptionAmount: 10, shiftId: day.id } })
    await db.cashMovement.create({ data: { type: 'stay', stayId: stay.id, amount: 10, employeeId: 1, shiftId: day.id, occurredAt: t } })

    const { metrics } = await currentShiftSummary()
    expect(metrics.total).toBe(170)
    expect(metrics.pagoTurnoAnterior).toBe(160)
    expect(metrics.recebidoNoTurno).toBe(10)
    expect(metrics.saldo).toBe(160) // 150 + 10
    const rep = await shiftReport(day.id)
    expect(rep.lines[0].paidEarlier).toBe(160)
  })
})

describe('reopenShift', () => {
  const closingWithdrawals = (shiftId: bigint) => db.cashMovement.findMany({ where: { shiftId, description: 'Retirada no fechamento' } })

  it('reopens the shift closed today: undoes the close withdrawals and drops the empty next shift', async () => {
    const s = await getOrOpenCurrentShift()
    await addCashMovement({ type: 'supply', amount: 50 })
    await closeShift(s.id, { finalWithdrawCash: 30, cardSlips: [20], password: 'boss123' })
    const next = await getOrOpenCurrentShift()
    expect(await reopenableShift()).toMatchObject({ id: String(s.id) })

    await reopenShift(s.id, 'boss123')
    expect((await getCurrentOpenShift())?.id).toBe(s.id)
    expect(await db.shift.findUnique({ where: { id: next.id } })).toBeNull()
    expect(await closingWithdrawals(s.id)).toHaveLength(0)
    expect((await currentShiftSummary()).metrics.saldo).toBe(200) // 150 + 50, as before the close
    expect(await db.eventLog.count({ where: { type: 'shift.reopen', entityId: String(s.id) } })).toBe(1)

    // closes again with the right withdrawals
    await closeShift(s.id, { finalWithdrawCash: 50, cardSlips: [], password: 'boss123' })
    expect(Number((await getOrOpenCurrentShift()).openingBalance)).toBe(150)
  })

  it('refuses once the next shift has movement', async () => {
    const s = await getOrOpenCurrentShift()
    await closeShift(s.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    await getOrOpenCurrentShift()
    await addCashMovement({ type: 'supply', amount: 10 })
    await expect(reopenShift(s.id, 'boss123')).rejects.toThrow(/turno seguinte/)
    expect(await db.shift.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ closedAt: expect.any(Date) })
  })

  it('only the latest closed shift', async () => {
    const s1 = await getOrOpenCurrentShift()
    await closeShift(s1.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    const s2 = await getOrOpenCurrentShift()
    await closeShift(s2.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    await expect(reopenShift(s1.id, 'boss123')).rejects.toThrow(/último/)
  })

  it('only a shift closed today', async () => {
    const s = await getOrOpenCurrentShift()
    await closeShift(s.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    await db.shift.update({ where: { id: s.id }, data: { closedAt: new Date(Date.now() - 36 * 3600_000) } })
    expect(await reopenableShift()).toBeNull()
    await expect(reopenShift(s.id, 'boss123')).rejects.toThrow(/hoje/)
  })

  it('asks for the operator password', async () => {
    const s = await getOrOpenCurrentShift()
    await closeShift(s.id, { finalWithdrawCash: 0, cardSlips: [], password: 'boss123' })
    await expect(reopenShift(s.id, 'wrong')).rejects.toThrow(/senha/i)
  })
})

describe('withdrawalReceipt', () => {
  it('reads a withdrawal for the envelope slip', async () => {
    const s = await getOrOpenCurrentShift()
    const w = await addCashMovement({ type: 'withdrawal', amount: 60, method: 'cash', description: 'Envelope' })
    expect(await withdrawalReceipt(w.id)).toMatchObject({ amount: 60, method: 'cash', description: 'Envelope', employeeName: 'Boss', shift: { period: s.period } })
  })
  it('is null for anything but a withdrawal', async () => {
    await getOrOpenCurrentShift()
    const sup = await addCashMovement({ type: 'supply', amount: 10 })
    expect(await withdrawalReceipt(sup.id)).toBeNull()
  })
})
