'use client'
import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { reopenShiftAction, type ActionState } from './actions'

function Submit() {
  const { pending } = useFormStatus()
  return <Button className="w-full" disabled={pending}>{pending ? '…' : 'Reabrir turno'}</Button>
}

// Reopen the shift closed today (latest close), to fix a wrong close.
export function ReopenShiftButton({ shiftId, label }: { shiftId: string; label: string }) {
  const [open, setOpen] = useState(false)
  const [state, action] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const res = await reopenShiftAction(shiftId, prev, fd)
    if (res.ok) setOpen(false)
    return res
  }, { ok: false })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">Reabrir turno anterior</Button></DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-display">Reabrir turno</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          O turno volta a ficar aberto. As retiradas lançadas no fechamento são desfeitas: lance-as de novo quando fechar.
          Só funciona se ainda não houve nenhum movimento depois do fechamento.
        </p>
        <form action={action} className="grid gap-3">
          <div className="grid gap-1"><Label htmlFor="reopenPwd">Sua senha</Label><Input id="reopenPwd" name="password" type="password" autoComplete="current-password" placeholder="senha do operador" /></div>
          <Submit />
          {state.error && <p className="text-destructive text-sm">{state.error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
