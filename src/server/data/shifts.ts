import 'server-only'
import { db } from '@/server/db'
import { getCurrentUser } from '@/server/session'
import { can } from '@/lib/rbac'
import { shiftLabelFor } from '@/lib/shift'
import { logEvent } from '@/server/audit'
import { verifyPassword } from '@/server/password'
import type { CashMovementInput, CloseShiftInput } from '@/lib/validation/shift'
import { getCashPolicy } from '@/server/data/cash-policy'
import { todayCivil } from '@/lib/time'

async function requireCash() {
  const me = await getCurrentUser()
  if (!me || !can(me.role, 'cash:manage')) throw new Error('Forbidden')
  return me
}

const OPEN_SHIFT_LOCK = 7_190_719 // pg advisory lock key serializing the auto-open

type Client = Pick<typeof db, 'shift'>

// The current shift is the one still open — it runs until someone closes it,
// even past its window (a night shift closed at 07:05 is still the night shift).
// Open shifts left behind before the latest close are stale and never current.
async function findCurrentOpen(client: Client = db) {
  const lastClosed = await client.shift.findFirst({ where: { closedAt: { not: null } }, orderBy: { closedAt: 'desc' } })
  const open = await client.shift.findFirst({
    where: { closedAt: null, ...(lastClosed?.closedAt ? { openedAt: { gte: lastClosed.closedAt } } : {}) },
    orderBy: { openedAt: 'asc' },
  })
  return { open, lastClosed }
}

export async function getCurrentOpenShift() {
  return (await findCurrentOpen()).open
}

// Resolve the current shift, opening a new one when none is open (carrying the
// previous shift's closing balance), labeled with the window it is opened for.
export async function getOrOpenCurrentShift() {
  const me = await getCurrentUser()
  if (!me) throw new Error('Forbidden')
  const current = await getCurrentOpenShift()
  if (current) return current
  const { expectedOpeningBalance } = await getCashPolicy()
  const { shift, created } = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OPEN_SHIFT_LOCK})`
    const { open, lastClosed } = await findCurrentOpen(tx)
    if (open) return { shift: open, created: false }
    const now = new Date()
    const { period, businessDate } = shiftLabelFor(now)
    const openingBalance = lastClosed ? Number(lastClosed.closingBalance ?? 0) : expectedOpeningBalance
    const expected = period === 'day_07_19' ? expectedOpeningBalance : openingBalance
    const shift = await tx.shift.create({ data: { businessDate, period, employeeId: me.id, openedAt: now, openingBalance, expectedOpeningBalance: expected } })
    return { shift, created: true }
  })
  if (created) await logEvent({ type: 'shift.open', description: `Caixa aberto (auto) · saldo inicial R$ ${Number(shift.openingBalance).toFixed(2)}`, entity: 'shift', entityId: String(shift.id) })
  return shift
}

export async function closeShift(shiftId: bigint, input: CloseShiftInput): Promise<ShiftMetrics> {
  const me = await requireCash()
  const emp = await db.employee.findUniqueOrThrow({ where: { id: me.id } })
  if (!(await verifyPassword(input.password, emp.passwordHash))) throw new Error('Senha incorreta')
  const shift = await db.shift.findUniqueOrThrow({ where: { id: shiftId } })
  if (shift.closedAt) throw new Error('Caixa já fechado')
  const now = new Date()
  const finals: { method: 'cash' | 'card'; amount: number }[] = []
  if (input.finalWithdrawCash > 0) finals.push({ method: 'cash', amount: input.finalWithdrawCash })
  // one withdrawal per card/Pix receipt, so the shift report lists them
  for (const amount of input.cardSlips) finals.push({ method: 'card', amount })
  await db.cashMovement.createMany({
    data: finals.map((f) => ({ type: 'withdrawal' as const, method: f.method, amount: -Math.abs(f.amount), employeeId: me.id, shiftId, occurredAt: now, description: 'Retirada no fechamento' })),
  })
  const fresh = await db.shift.findUniqueOrThrow({ where: { id: shiftId } })
  const metrics = await shiftMetrics(fresh)
  await db.shift.update({ where: { id: shiftId }, data: { closedAt: now, closedById: me.id, closingBalance: metrics.saldo } })
  await logEvent({ type: 'shift.close', description: `Caixa fechado · saldo R$ ${metrics.saldo.toFixed(2)}`, entity: 'shift', entityId: String(shiftId) })
  return metrics
}

export async function addCashMovement(input: CashMovementInput) {
  const me = await requireCash()
  if (input.type === 'correction' && me.role !== 'manager') throw new Error('Forbidden')
  const now = new Date()
  const open = await getOrOpenCurrentShift()
  let amount = input.amount
  if (input.type === 'withdrawal') amount = -Math.abs(amount)
  if (input.type === 'supply') amount = Math.abs(amount)
  const mov = await db.cashMovement.create({
    data: { type: input.type, method: input.type === 'withdrawal' ? (input.method ?? null) : null, amount, employeeId: me.id, shiftId: open.id, occurredAt: now, description: input.description },
  })
  const label = input.type === 'withdrawal' ? 'Sangria' : input.type === 'supply' ? 'Suprimento' : 'Correção'
  await logEvent({ type: `cash.${input.type}`, description: `${label} R$ ${Math.abs(amount).toFixed(2)}${input.description ? ` · ${input.description}` : ''}`, entity: 'cash', entityId: String(mov.id) })
  return mov
}

// Undo a close made today, to fix it: only the latest closed shift, and only
// while the shift auto-opened after it is still untouched (no money, no stay).
// The withdrawals typed at the close are undone (re-typed at the next close)
// and the empty next shift is dropped, so this one is current again.
export async function reopenShift(shiftId: bigint, password: string) {
  const me = await requireCash()
  const emp = await db.employee.findUniqueOrThrow({ where: { id: me.id } })
  if (!(await verifyPassword(password, emp.passwordHash))) throw new Error('Senha incorreta')
  const now = new Date()
  const removed = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OPEN_SHIFT_LOCK})`
    const shift = await tx.shift.findUniqueOrThrow({ where: { id: shiftId } })
    if (!shift.closedAt) throw new Error('Turno não está fechado')
    const lastClosed = await tx.shift.findFirst({ where: { closedAt: { not: null } }, orderBy: { closedAt: 'desc' } })
    if (lastClosed?.id !== shift.id) throw new Error('Só o último turno fechado pode ser reaberto')
    if (todayCivil(shift.closedAt).getTime() !== todayCivil(now).getTime()) throw new Error('Só dá para reabrir turno fechado hoje')
    const next = await tx.shift.findMany({ where: { closedAt: null, openedAt: { gte: shift.closedAt } }, select: { id: true } })
    const nextIds = next.map((n) => n.id)
    const [movs, stays] = await Promise.all([
      tx.cashMovement.count({ where: { shiftId: { in: nextIds } } }),
      tx.stay.count({ where: { shiftId: { in: nextIds } } }),
    ])
    if (movs > 0 || stays > 0) throw new Error('O turno seguinte já tem movimento')
    const closing = await tx.cashMovement.findMany({ where: { shiftId, type: 'withdrawal', occurredAt: shift.closedAt, description: 'Retirada no fechamento' } })
    await tx.cashMovement.deleteMany({ where: { id: { in: closing.map((c) => c.id) } } })
    await tx.shift.deleteMany({ where: { id: { in: nextIds } } })
    await tx.shift.update({ where: { id: shiftId }, data: { closedAt: null, closedById: null, closingBalance: null } })
    return closing
  })
  const undone = removed.map((c) => `${c.method === 'card' ? 'cartão' : 'dinheiro'} R$ ${Math.abs(Number(c.amount)).toFixed(2)}`).join(', ')
  await logEvent({ type: 'shift.reopen', description: `Caixa reaberto${undone ? ` · retiradas do fechamento desfeitas: ${undone}` : ''}`, entity: 'shift', entityId: String(shiftId) })
}

// The shift that can still be reopened (closed today, latest), for the button.
export async function reopenableShift() {
  await requireCash()
  const last = await db.shift.findFirst({ where: { closedAt: { not: null } }, orderBy: { closedAt: 'desc' } })
  if (!last?.closedAt || todayCivil(last.closedAt).getTime() !== todayCivil().getTime()) return null
  return { id: String(last.id), period: last.period, closedAt: last.closedAt }
}

export type WithdrawalReceipt = {
  id: string; occurredAt: Date; method: 'cash' | 'card' | null; amount: number; description: string | null
  employeeName: string | null; shift: { period: string; businessDate: Date } | null
}

// One withdrawal, for the slip that goes in the envelope with the money.
export async function withdrawalReceipt(id: bigint): Promise<WithdrawalReceipt | null> {
  await requireCash()
  const m = await db.cashMovement.findUnique({ where: { id }, include: { employee: { select: { name: true } }, shift: { select: { period: true, businessDate: true } } } })
  if (!m || m.type !== 'withdrawal') return null
  return {
    id: String(m.id), occurredAt: m.occurredAt, method: m.method, amount: Math.abs(Number(m.amount)), description: m.description,
    employeeName: m.employee?.name ?? null, shift: m.shift,
  }
}

export type ShiftMetrics = {
  nAptos: number; totalEstadias: number; totalConsumo: number;
  totalSangrias: number; totalSuprimentos: number; totalCorrecoes: number;
  retiradoDinheiro: number; retiradoCartao: number; total: number; openingDifference: number;
  ticketMedio: number; saldo: number;
  // money from guests that entered this shift's cash (prepaids, checkouts, walk-ins)
  recebidoNoTurno: number;
  // of the stays closed here, what was paid earlier (prepaid in another shift):
  // it counts in the totals but went with that shift's cash
  pagoTurnoAnterior: number;
}

type ShiftLike = { id: bigint; openedAt: Date; closedAt: Date | null; openingBalance: unknown; expectedOpeningBalance?: unknown }

export async function shiftMetrics(shift: ShiftLike): Promise<ShiftMetrics> {
  // Stays are attributed to the shift they were closed in (stay.shiftId, set at
  // checkout), consistent with how cash movements are attributed. This avoids the
  // time-window overlap of unbounded open shifts.
  const stayWhere = { status: 'closed' as const, shiftId: shift.id }
  const [roomAgg, consumoAgg, movs, earlierAgg] = await Promise.all([
    db.stay.aggregate({ where: { ...stayWhere, type: 'room' }, _count: { _all: true }, _sum: { stayAmount: true } }),
    db.stay.aggregate({ where: stayWhere, _sum: { consumptionAmount: true } }),
    db.cashMovement.findMany({ where: { shiftId: shift.id }, select: { type: true, amount: true, method: true } }),
    db.cashMovement.aggregate({ where: paidElsewhere(shift.id), _sum: { amount: true } }),
  ])
  const nAptos = roomAgg._count._all
  const totalEstadias = Number(roomAgg._sum.stayAmount ?? 0)
  const totalConsumo = Number(consumoAgg._sum.consumptionAmount ?? 0)
  const sum = (t: string) => movs.filter((m) => m.type === t).reduce((a, m) => a + Number(m.amount), 0)
  const sumMethod = (mth: string) => movs.filter((m) => m.type === 'withdrawal' && m.method === mth).reduce((a, m) => a + Math.abs(Number(m.amount)), 0)
  const round2 = (n: number) => Math.round(n * 100) / 100
  const expected = Number(shift.expectedOpeningBalance ?? shift.openingBalance)
  const saldo = Number(shift.openingBalance) + movs.reduce((a, m) => a + Number(m.amount), 0)
  return {
    nAptos,
    totalEstadias: round2(totalEstadias),
    totalConsumo: round2(totalConsumo),
    totalSangrias: round2(sum('withdrawal')),
    totalSuprimentos: round2(sum('supply')),
    totalCorrecoes: round2(sum('correction')),
    retiradoDinheiro: round2(sumMethod('cash')),
    retiradoCartao: round2(sumMethod('card')),
    total: round2(totalEstadias + totalConsumo),
    openingDifference: round2(Number(shift.openingBalance) - expected),
    ticketMedio: nAptos > 0 ? round2(totalEstadias / nAptos) : 0,
    saldo: round2(saldo),
    recebidoNoTurno: round2(sum('stay') + sum('consumption')),
    pagoTurnoAnterior: round2(Number(earlierAgg._sum.amount ?? 0)),
  }
}

// Stay payments of the stays closed in `shiftId` that entered another shift's cash.
function paidElsewhere(shiftId: bigint, stayIds?: bigint[]) {
  return {
    type: 'stay' as const,
    stay: { status: 'closed' as const, shiftId },
    ...(stayIds ? { stayId: { in: stayIds } } : {}),
    OR: [{ shiftId: { not: shiftId } }, { shiftId: null }],
  }
}

export async function currentShiftSummary() {
  await requireCash()
  const shift = await getOrOpenCurrentShift()
  const [movements, metrics] = await Promise.all([
    db.cashMovement.findMany({ where: { shiftId: shift.id }, orderBy: { occurredAt: 'desc' } }),
    shiftMetrics(shift),
  ])
  return { shift, movements, metrics }
}

export async function listClosedShifts(limit = 30) {
  await requireCash()
  const shifts = await db.shift.findMany({ where: { closedAt: { not: null } }, orderBy: { openedAt: 'desc' }, take: limit })
  return Promise.all(shifts.map(async (s) => ({ shift: s, metrics: await shiftMetrics(s) })))
}

export type ShiftReportLine = { room: string; walkin?: boolean; checkIn: Date; checkOut: Date | null; stayAmount: number; consumptionAmount: number; paidEarlier: number }
export type ShiftReport = {
  shift: { id: string; period: string; businessDate: Date; openedAt: Date; closedAt: Date | null; openingBalance: number }
  metrics: ShiftMetrics; closedByName: string | null; lines: ShiftReportLine[]
  cardWithdrawals: number[] // each card withdrawal (receipt), in entry order
}

// Stays (and walk-in sales) closed in the shift, in checkout order.
async function linesOf(shiftId: bigint): Promise<ShiftReportLine[]> {
  const stays = await db.stay.findMany({ where: { status: 'closed', shiftId }, orderBy: { checkOut: 'asc' } })
  const earlier = await db.cashMovement.groupBy({ by: ['stayId'], where: paidElsewhere(shiftId, stays.map((s) => s.id)), _sum: { amount: true } })
  const earlierBy = new Map(earlier.map((e) => [String(e.stayId), Number(e._sum.amount ?? 0)]))
  return stays.map((s) => ({
    room: s.roomNumber ?? '—', walkin: s.type === 'walkin', checkIn: s.checkIn, checkOut: s.checkOut,
    stayAmount: Number(s.stayAmount ?? 0), consumptionAmount: Number(s.consumptionAmount),
    paidEarlier: earlierBy.get(String(s.id)) ?? 0,
  }))
}

export async function shiftLines(shiftId: bigint): Promise<ShiftReportLine[]> {
  await requireCash()
  return linesOf(shiftId)
}

export async function shiftReport(shiftId: bigint): Promise<ShiftReport> {
  await requireCash()
  const shift = await db.shift.findUniqueOrThrow({ where: { id: shiftId }, include: { closedBy: true } })
  const [lines, metrics, cards] = await Promise.all([
    linesOf(shiftId), shiftMetrics(shift),
    db.cashMovement.findMany({ where: { shiftId, type: 'withdrawal', method: 'card' }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }], select: { amount: true } }),
  ])
  return {
    shift: { id: String(shift.id), period: shift.period, businessDate: shift.businessDate, openedAt: shift.openedAt, closedAt: shift.closedAt, openingBalance: Number(shift.openingBalance) },
    metrics, closedByName: shift.closedBy?.name ?? null, lines,
    cardWithdrawals: cards.map((c) => Math.abs(Number(c.amount))),
  }
}
