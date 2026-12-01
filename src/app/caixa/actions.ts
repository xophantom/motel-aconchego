'use server'
import { revalidatePath } from 'next/cache'
import { closeShiftSchema, cashMovementSchema } from '@/lib/validation/shift'
import * as shifts from '@/server/data/shifts'
import { updateCashPolicy } from '@/server/data/cash-policy'

export type ActionState = { ok: boolean; error?: string }
// Carries the id of the shift that was closed: the revalidation below re-renders
// the page, which auto-opens the next shift and swaps the form's `shiftId` prop
// to it, so redirecting by the prop would print the new (empty, open) shift.
export type CloseShiftState = ActionState & { closedShiftId?: string }
// A withdrawal returns its id, so the form prints the slip for the envelope.
export type MovementState = ActionState & { withdrawalId?: string }

function mapErr(e: unknown): string {
  if (e instanceof Error) {
    if (/forbidden/i.test(e.message)) return 'Sem permissão.'
    if (/já aberto/i.test(e.message)) return 'Caixa já está aberto.'
    if (/já fechado/i.test(e.message)) return 'Caixa já fechado neste período.'
    if (/senha/i.test(e.message)) return 'Senha incorreta.'
    // reopen refusals are already written for the operator
    if (/^(Só |O turno seguinte|Turno não está)/.test(e.message)) return `${e.message}.`
  }
  return 'Erro ao processar.'
}

export async function closeShiftAction(shiftId: string, _prev: CloseShiftState, fd: FormData): Promise<CloseShiftState> {
  const parsed = closeShiftSchema.safeParse({ finalWithdrawCash: fd.get('finalWithdrawCash') ?? 0, cardSlips: fd.getAll('cardSlip'), password: fd.get('password') ?? '' })
  if (!parsed.success) return { ok: false, error: 'Informe a senha para fechar.' }
  try { await shifts.closeShift(BigInt(shiftId), parsed.data) } catch (e) { return { ok: false, error: mapErr(e) } }
  revalidatePath('/caixa'); revalidatePath('/quartos')
  return { ok: true, closedShiftId: shiftId }
}

export async function cashMovementAction(_prev: MovementState, fd: FormData): Promise<MovementState> {
  const parsed = cashMovementSchema.safeParse({ type: fd.get('type'), amount: fd.get('amount'), method: fd.get('method') ?? undefined, description: fd.get('description') ?? undefined })
  if (!parsed.success) return { ok: false, error: 'Dados inválidos.' }
  let mov
  try { mov = await shifts.addCashMovement(parsed.data) } catch (e) { return { ok: false, error: mapErr(e) } }
  revalidatePath('/caixa'); revalidatePath('/quartos')
  return parsed.data.type === 'withdrawal' ? { ok: true, withdrawalId: String(mov.id) } : { ok: true }
}

export async function reopenShiftAction(shiftId: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const password = String(fd.get('password') ?? '')
  if (!password) return { ok: false, error: 'Informe a senha para reabrir.' }
  try { await shifts.reopenShift(BigInt(shiftId), password) } catch (e) { return { ok: false, error: mapErr(e) } }
  revalidatePath('/caixa'); revalidatePath('/quartos')
  return { ok: true }
}

export async function updateCashPolicyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const v = Number(fd.get('expectedOpeningBalance') ?? 0)
  if (!Number.isFinite(v) || v < 0) return { ok: false, error: 'Valor inválido.' }
  try { await updateCashPolicy(v) } catch (e) { return { ok: false, error: mapErr(e) } }
  revalidatePath('/caixa')
  return { ok: true }
}
