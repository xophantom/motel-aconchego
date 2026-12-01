'use client'
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { cashMovementAction, type MovementState } from './actions'
import { printPage } from '@/lib/print-page'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/money-input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

function Submit({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus()
  return <Button size="sm" disabled={pending}>{pending ? '…' : children}</Button>
}

// Retirada com método (dinheiro/cartão); suprimento/correção sem método.
export function MovementForm({ type, label, canUse }: { type: 'withdrawal' | 'supply' | 'correction'; label: string; canUse: boolean }) {
  const [state, action] = useActionState<MovementState, FormData>(async (prev, fd) => {
    const res = await cashMovementAction(prev, fd)
    // withdrawals print a slip for the envelope
    if (res.withdrawalId) printPage(`/caixa/retirada/${res.withdrawalId}?auto=1`)
    return res
  }, { ok: false })
  if (!canUse) return null
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="type" value={type} />
      {type === 'withdrawal' && (
        <div className="grid gap-1"><Label htmlFor="method">Método</Label>
          <NativeSelect id="method" name="method" defaultValue="cash" className="w-32">
            <NativeSelectOption value="cash">Dinheiro</NativeSelectOption>
            <NativeSelectOption value="card">Cartão</NativeSelectOption>
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-1"><Label htmlFor={`amt-${type}`}>{label}</Label><MoneyInput id={`amt-${type}`} name="amount" optional required allowNegative={type === 'correction'} className={type === 'correction' ? 'w-40' : 'w-32'} /></div>
      <Input name="description" placeholder="motivo" className="w-40" />
      <Submit>{label}</Submit>
      {state.error && <span className="text-destructive text-sm">{state.error}</span>}
    </form>
  )
}
