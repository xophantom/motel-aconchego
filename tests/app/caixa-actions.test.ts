import { vi, describe, it, expect, beforeEach } from 'vitest'
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const addCashMovement = vi.hoisted(() => vi.fn(async () => ({ id: BigInt(42) })))
const closeShift = vi.hoisted(() => vi.fn(async () => ({})))
const reopenShift = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/server/data/shifts', () => ({ addCashMovement, closeShift, reopenShift, openShift: vi.fn() }))
import { cashMovementAction, closeShiftAction, reopenShiftAction } from '@/app/caixa/actions'

function fd(obj: Record<string, string>) { const f = new FormData(); for (const [k, v] of Object.entries(obj)) f.set(k, v); return f }
beforeEach(() => { addCashMovement.mockClear(); closeShift.mockClear(); reopenShift.mockReset() })

describe('caixa actions', () => {
  it('passes method on withdrawal', async () => {
    const out = await cashMovementAction({ ok: false }, fd({ type: 'withdrawal', amount: '100', method: 'card' }))
    expect(addCashMovement).toHaveBeenCalledWith(expect.objectContaining({ type: 'withdrawal', amount: 100, method: 'card' }))
    // the form prints the slip for this withdrawal
    expect(out).toEqual({ ok: true, withdrawalId: '42' })
  })
  it('only withdrawals return an id to print', async () => {
    expect(await cashMovementAction({ ok: false }, fd({ type: 'supply', amount: '20' }))).toEqual({ ok: true })
  })
  it('rejects withdrawal without method', async () => {
    const out = await cashMovementAction({ ok: false }, fd({ type: 'withdrawal', amount: '100' }))
    expect(addCashMovement).not.toHaveBeenCalled()
    expect(out.ok).toBe(false)
  })
  it('closes with final withdrawals and the operator password', async () => {
    const form = fd({ finalWithdrawCash: '50', password: 'senha1' })
    form.append('cardSlip', '87.00'); form.append('cardSlip', '45.50')
    const out = await closeShiftAction('7', { ok: false }, form)
    expect(closeShift).toHaveBeenCalledWith(7n, { finalWithdrawCash: 50, cardSlips: [87, 45.5], password: 'senha1' })
    // the form prints this id: the page re-render after close already swapped its prop to the next shift
    expect(out).toEqual({ ok: true, closedShiftId: '7' })
  })
  it('refuses to close without a password', async () => {
    const out = await closeShiftAction('7', { ok: false }, fd({ finalWithdrawCash: '50' }))
    expect(closeShift).not.toHaveBeenCalled()
    expect(out.ok).toBe(false)
  })
  it('reopens with the operator password', async () => {
    const out = await reopenShiftAction('7', { ok: false }, fd({ password: 'senha1' }))
    expect(reopenShift).toHaveBeenCalledWith(BigInt(7), 'senha1')
    expect(out).toEqual({ ok: true })
  })
  it('refuses to reopen without a password', async () => {
    const out = await reopenShiftAction('7', { ok: false }, fd({}))
    expect(reopenShift).not.toHaveBeenCalled()
    expect(out.ok).toBe(false)
  })
  it('shows why a reopen was refused', async () => {
    reopenShift.mockRejectedValueOnce(new Error('O turno seguinte já tem movimento'))
    const out = await reopenShiftAction('7', { ok: false }, fd({ password: 'senha1' }))
    expect(out).toEqual({ ok: false, error: 'O turno seguinte já tem movimento.' })
  })
})
