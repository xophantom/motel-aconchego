'use client'
import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { MoneyInput } from '@/components/money-input'
import { cashMovementAction, type MovementState } from '@/app/caixa/actions'
import { printPage } from '@/lib/print-page'

const money = (n: number) => `R$ ${n.toFixed(2)}`

function Submit() {
  const { pending } = useFormStatus()
  return <Button className="w-full" disabled={pending}>{pending ? '…' : 'Registrar e imprimir'}</Button>
}

// Withdrawal during the shift, without closing it (the close keeps its own final
// withdrawals). Prints a slip for the envelope.
export function RetiradaButton({ saldo }: { saldo: number }) {
  const [open, setOpen] = useState(false)
  const [state, action] = useActionState<MovementState, FormData>(async (prev, fd) => {
    const res = await cashMovementAction(prev, fd)
    if (res.withdrawalId) printPage(`/caixa/retirada/${res.withdrawalId}?auto=1`)
    if (res.ok) setOpen(false)
    return res
  }, { ok: false })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline">Retirada</Button></DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle className="font-display">Retirada do caixa</DialogTitle></DialogHeader>
        <div className="flex items-baseline justify-between rounded-xl border bg-muted/30 p-3">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">Saldo atual no caixa</span>
          <span className="tnum font-display text-xl font-bold">{money(saldo)}</span>
        </div>
        <form action={action} className="grid gap-3">
          <input type="hidden" name="type" value="withdrawal" />
          <div className="grid gap-1"><Label htmlFor="ret-method">Método</Label>
            <NativeSelect id="ret-method" name="method" defaultValue="cash">
              <NativeSelectOption value="cash">Dinheiro</NativeSelectOption>
              <NativeSelectOption value="card">Cartão</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="grid gap-1"><Label htmlFor="ret-amount">Valor</Label><MoneyInput id="ret-amount" name="amount" optional required /></div>
          <div className="grid gap-1"><Label htmlFor="ret-desc">Motivo</Label><Input id="ret-desc" name="description" placeholder="ex.: sangria, pagamento de fornecedor" /></div>
          <Submit />
          <p className="text-[11px] text-muted-foreground">O turno continua aberto. Para fechar, use “Fechar turno”.</p>
          {state.error && <p className="text-destructive text-sm">{state.error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
