'use client'
import { useEffect, useState } from 'react'
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { computeStayAmount } from '@/lib/billing'
import { dayReasonLabel, type DayReason } from '@/lib/tariff-day'
import { formatHm, resolveEntryTime } from '@/lib/time'
import { CodenameInput } from '@/components/codename-input'
import { MoneyInput } from '@/components/money-input'
import { CloseTurnoButton } from './close-turno'
import { RetiradaButton } from './retirada'
import { printPage } from '@/lib/print-page'
import { checkInAction, checkOutAction, setRoomStatusAction, addConsumptionAction, removeConsumptionAction, walkinSaleAction, applyLoyaltyAction, removeLoyaltyAction, setPlateAction, setCodenameAction, cancelCheckInAction, cancelCheckOutAction, addPrepaidAction, type ActionState } from './actions'

type Product = { code: string; description: string; price: number }
type ConsItem = { id: string; description: string; qty: number; unitPrice: number }
type Pricing = { billing: 'motel' | 'hotel'; minPeriodMin: number; maxPeriodMin: number; includedGuests: number; basePrice: number; excessPrice30m: number; overnightPrice: number; extraGuestPrice: number }
type DayTariff = { base: number; overnight: number }
type Tariff = { normal: DayTariff; special: DayTariff }
type Stay = { id: string; checkIn: string; guests: number; day: 'normal' | 'special'; chargeMode: 'period' | 'overnight'; prepaid: number; consumptionAmount: number; discountPercent: number; plate: string | null }
type Loyalty = { codename: string; paidVisits: number; available: number; everyVisits: number; rewardPercent: number; nextIn: number; appliedDiscount: number }
type Room = {
  number: string
  status: 'free' | 'occupied' | 'cleaning' | 'maintenance'
  maintenanceReason: string | null
  category: { code: string; description: string } | null
  currentStay: Stay | null
  pricing: Pricing | null
  tariff: Tariff | null
  consumption: ConsItem[]
  loyalty: Loyalty | null
  lastClosedStayId: string | null
}

const STATUS_LABEL: Record<Room['status'], string> = { free: 'Livre', occupied: 'Ocupado', cleaning: 'Limpeza', maintenance: 'Manutenção' }
const STATUS_TILE: Record<Room['status'], string> = {
  free: 'var(--room-free)', occupied: 'var(--room-occupied)', cleaning: 'var(--room-cleaning)', maintenance: 'var(--room-maintenance)',
}
const money = (n: number) => `R$ ${n.toFixed(2)}`
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!active) return; const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, [active])
  return now
}
function elapsedLabel(checkIn: string, now: number) {
  const min = Math.max(0, Math.round((now - new Date(checkIn).getTime()) / 60000))
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
}
function estimateStay(stay: Stay, pricing: Pricing, now: number): number {
  const base = computeStayAmount({
    billing: pricing.billing, chargeMode: stay.chargeMode, minPeriodMin: pricing.minPeriodMin, maxPeriodMin: pricing.maxPeriodMin,
    includedGuests: pricing.includedGuests, rate: { basePrice: pricing.basePrice, excessPrice30m: pricing.excessPrice30m, overnightPrice: pricing.overnightPrice, extraGuestPrice: pricing.extraGuestPrice },
    checkIn: new Date(stay.checkIn), checkOut: new Date(now), guests: stay.guests,
  })
  return base * (1 - stay.discountPercent / 100)
}

// canOps (stay:manage) = reception/manager: check-in, checkout, prepaid,
// loyalty… Without it (housekeeper) the room dialog only launches consumption on
// occupied rooms and moves rooms between free and cleaning.
export function RoomGrid({ rooms, products, canOps, canCancel, suggestedDay, suggestedReason, currentShiftId, canCash, shiftSaldo, retiradoDinheiro, retiradoCartao }: { rooms: Room[]; products: Product[]; canOps: boolean; canCancel: boolean; suggestedDay: 'normal' | 'special'; suggestedReason: DayReason; currentShiftId: string | null; canCash: boolean; shiftSaldo: number; retiradoDinheiro: number; retiradoCartao: number }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Legend />
        <div className="flex flex-wrap items-center gap-2">
          {canCash && currentShiftId && (
            <>
              <Button asChild variant="outline"><a href={`/caixa/turno/${currentShiftId}`}>Caixa do turno</a></Button>
              <RetiradaButton saldo={shiftSaldo} />
              <CloseTurnoButton shiftId={currentShiftId} saldo={shiftSaldo} retiradoDinheiro={retiradoDinheiro} retiradoCartao={retiradoCartao} />
            </>
          )}
          <Button asChild variant="outline"><a href="/quartos/status?auto=1" target="_blank" rel="noopener">Imprimir status</a></Button>
          {canOps && <VendaAvulsa products={products} />}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
        {rooms.map((r) => <RoomCard key={r.number} room={r} products={products} canOps={canOps} canCancel={canCancel} suggestedDay={suggestedDay} suggestedReason={suggestedReason} />)}
      </div>
    </div>
  )
}

function Legend() {
  const items: [Room['status'], string][] = [['free', 'Livre'], ['occupied', 'Ocupado'], ['cleaning', 'Limpeza'], ['maintenance', 'Manutenção']]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {items.map(([s, label]) => (
        <span key={s} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: STATUS_TILE[s], boxShadow: `0 0 8px ${STATUS_TILE[s]}` }} />
          {label}
        </span>
      ))}
    </div>
  )
}

function RoomCard({ room, products, canOps, canCancel, suggestedDay, suggestedReason }: { room: Room; products: Product[]; canOps: boolean; canCancel: boolean; suggestedDay: 'normal' | 'special'; suggestedReason: DayReason }) {
  const [open, setOpen] = useState(false)
  const occupied = room.status === 'occupied' && room.currentStay
  const now = useNow(!!occupied)
  let total: number | null = null
  if (occupied && room.pricing && room.currentStay) total = estimateStay(room.currentStay, room.pricing, now) + room.currentStay.consumptionAmount
  // While the dialog is open, freeze the room snapshot it renders (status +
  // currentStay). Otherwise a revalidation that flips the room mid-action
  // (free→occupied on check-in, occupied→cleaning on checkout) swaps the panel
  // out and unmounts its onDone effect, leaving the modal stuck open on the
  // next step. Consumption/pricing stay live (spread) so the list still
  // updates in place while the modal is open.
  const [view, setView] = useState(room.status)
  const [dialogStay, setDialogStay] = useState(room.currentStay)
  useEffect(() => { if (!open) { setView(room.status); setDialogStay(room.currentStay) } }, [open, room.status, room.currentStay])
  // Same stay still on the room → show its live data (prepaid/entry-time edits).
  const sameStay = room.currentStay && dialogStay && room.currentStay.id === dialogStay.id
  const dialogRoom = { ...room, status: view, currentStay: sameStay ? room.currentStay : dialogStay }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setView(room.status); setDialogStay(room.currentStay) } setOpen(o) }}>
      <DialogTrigger asChild>
        <button
          style={{ '--tile': STATUS_TILE[room.status] } as React.CSSProperties}
          className="group relative overflow-hidden rounded-2xl border bg-card p-3.5 text-left transition duration-200 border-[color-mix(in_oklab,var(--tile)_28%,var(--border))] hover:-translate-y-1 hover:border-[color-mix(in_oklab,var(--tile)_55%,transparent)] hover:shadow-[0_12px_36px_-16px_var(--tile)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tile)]"
        >
          <span className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-[var(--tile)] opacity-80" aria-hidden />
          <div className="flex items-start justify-between gap-2">
            <span className="tnum font-display text-3xl font-extrabold leading-none tracking-tight text-[var(--tile)] [text-shadow:0_0_22px_color-mix(in_oklab,var(--tile)_45%,transparent)]">{room.number}</span>
            <span className="flex items-center gap-1 rounded-full bg-[color-mix(in_oklab,var(--tile)_16%,transparent)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--tile)]">
              <span className={`size-1.5 rounded-full bg-[var(--tile)] ${occupied ? 'animate-pulse' : ''}`} aria-hidden />
              {STATUS_LABEL[room.status]}
            </span>
          </div>
          <div className="mt-1.5 truncate text-xs text-muted-foreground">{room.category?.description ?? '—'}</div>
          {occupied && room.currentStay && (
            <div className="tnum mt-2.5 flex items-center gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
              <span>⏱ {elapsedLabel(room.currentStay.checkIn, now)}</span>
              <span>👤 {room.currentStay.guests}</span>
              {room.loyalty && room.loyalty.available > 0 && room.loyalty.appliedDiscount === 0 && <span title="Benefício de fidelidade disponível">🎁</span>}
              {total != null && <span className="ml-auto font-semibold text-foreground">{money(total)}</span>}
            </div>
          )}
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8 font-display">
            Quarto {room.number}
            {room.category && <span className="text-sm font-normal text-muted-foreground">· {room.category.description}</span>}
            <Badge variant="secondary" className="ml-auto mr-2">{STATUS_LABEL[dialogRoom.status]}</Badge>
          </DialogTitle>
        </DialogHeader>
        {dialogRoom.status === 'free' && (canOps
          ? <FreeActions room={dialogRoom} onDone={() => setOpen(false)} suggestedDay={suggestedDay} suggestedReason={suggestedReason} />
          : <SimpleStatus number={room.number} status="cleaning" label="Colocar em limpeza" onDone={() => setOpen(false)} />)}
        {dialogRoom.status === 'occupied' && dialogRoom.currentStay && (canOps
          ? <OccupiedPanel room={dialogRoom} products={products} canCancel={canCancel} onDone={() => setOpen(false)} />
          : <ConsumptionSection stayId={dialogRoom.currentStay.id} items={dialogRoom.consumption} products={products} canRemove={false} />)}
        {dialogRoom.status === 'cleaning' && <SimpleStatus number={room.number} status="free" label="Liberar (limpo)" onDone={() => setOpen(false)} />}
        {dialogRoom.status === 'maintenance' && (
          <div className="grid gap-2">
            <p className="text-sm text-muted-foreground">Motivo: {room.maintenanceReason}</p>
            <SimpleStatus number={room.number} status="free" label="Voltar de manutenção" onDone={() => setOpen(false)} />
          </div>
        )}
        {canCancel && (dialogRoom.status === 'free' || dialogRoom.status === 'cleaning') && room.lastClosedStayId && (
          <CancelExit roomNumber={room.number} onDone={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Submit({ children, className, variant }: { children: React.ReactNode; className?: string; variant?: 'outline' }) {
  const { pending } = useFormStatus()
  return <Button disabled={pending} className={className} variant={variant}>{pending ? '…' : children}</Button>
}

function Section({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-muted/20 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

export function FreeActions({ room, onDone, suggestedDay, suggestedReason }: { room: Room; onDone: () => void; suggestedDay: 'normal' | 'special'; suggestedReason: DayReason }) {
  const [state, action] = useActionState<ActionState, FormData>(checkInAction, { ok: false })
  const [day, setDay] = useState<'normal' | 'special'>(suggestedDay)
  // The entry time shows the clock and follows it until the operator types one
  // (null = untouched). Untouched submits empty, so the server stamps the exact
  // instant instead of a minute-truncated HH:MM.
  const [entryTime, setEntryTime] = useState<string | null>(null)
  const now = useNow(entryTime === null)
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  const t = room.tariff?.[day]
  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-3">
        <input type="hidden" name="roomNumber" value={room.number} />
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1">
            <Label htmlFor="chargeMode">Modo</Label>
            <NativeSelect id="chargeMode" name="chargeMode" defaultValue="period">
              <NativeSelectOption value="period">Período (por tempo)</NativeSelectOption>
              <NativeSelectOption value="overnight">Pernoite (valor fixo)</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="day">Tabela</Label>
            <NativeSelect id="day" name="day" value={day} onChange={(e) => setDay(e.target.value as 'normal' | 'special')}>
              <NativeSelectOption value="normal">Semana</NativeSelectOption>
              <NativeSelectOption value="special">Fim de semana</NativeSelectOption>
            </NativeSelect>
            <span className="text-[11px] text-muted-foreground">sugerido pela data: {dayReasonLabel(suggestedReason)}</span>
          </div>
        </div>
        {t && (
          <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary/[0.04] px-3 py-2 text-sm">
            <span className="text-muted-foreground">Valor do quarto</span>
            <span className="tnum font-medium">Período {money(t.base)} · Pernoite {money(t.overnight)}</span>
          </div>
        )}
        <div className="grid gap-1">
          <Label htmlFor="codename">Codinome (fidelidade)</Label>
          <CodenameInput id="codename" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1"><Label htmlFor="plate">Placa (opcional)</Label><Input id="plate" name="plate" placeholder="ABC1D23" className="uppercase" /></div>
          <div className="grid gap-1">
            <Label htmlFor="checkInTime">Horário de entrada</Label>
            <Input id="checkInTime" type="time" value={entryTime ?? formatHm(new Date(now))} onChange={(e) => setEntryTime(e.target.value || null)} />
            <input type="hidden" name="checkInTime" value={entryTime ?? ''} />
            <span className="text-[11px] text-muted-foreground">{entryTime === null ? 'agora · altere se esqueceu de dar entrada' : 'horário informado · apague para voltar a agora'}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1"><Label htmlFor="guests">Hóspedes</Label><Input id="guests" name="guests" type="number" min="1" defaultValue="2" /></div>
          <div className="grid gap-1"><Label htmlFor="prepaidAmount">Antecipado</Label><MoneyInput id="prepaidAmount" name="prepaidAmount" /></div>
        </div>
        <Submit className="w-full">Fazer entrada</Submit>
        {state.error && <p className="text-destructive text-sm">{state.error}</p>}
      </form>
      <MaintenanceForm number={room.number} onDone={onDone} />
      <SimpleStatus number={room.number} status="cleaning" label="Colocar em limpeza" variant="outline" onDone={onDone} />
    </div>
  )
}

// Items on the room and the form to launch more. Removing an item is for
// reception/manager only (canRemove); housekeepers just launch.
function ConsumptionSection({ stayId, items, products, canRemove }: { stayId: string; items: ConsItem[]; products: Product[]; canRemove: boolean }) {
  const consumoTotal = items.reduce((a, c) => a + c.unitPrice * c.qty, 0)
  return (
    <Section title="Consumo" right={<span className="tnum text-sm font-medium">{money(consumoTotal)}</span>}>
      <div className="grid gap-1.5">
        {items.length === 0 && <p className="text-xs text-muted-foreground">Nenhum item lançado.</p>}
        {items.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <span className="tnum rounded-md bg-secondary px-1.5 py-0.5 text-xs font-semibold">{c.qty}×</span>
              {c.description}
            </span>
            <span className="flex items-center gap-1">
              <span className="tnum text-muted-foreground">{money(c.unitPrice * c.qty)}</span>
              {canRemove && <RemoveItem id={c.id} />}
            </span>
          </div>
        ))}
      </div>
      <AddConsumption stayId={stayId} products={products} />
    </Section>
  )
}

// The exit time follows the clock until typed (checkout registered late): the
// estimate and the server's billing then run until it. Same HH:MM resolution as
// the server (most recent such time not after now).
function exitInstant(exitTime: string | null, now: number): number {
  if (!exitTime) return now
  try { return resolveEntryTime(exitTime, new Date(now)).getTime() } catch { return now }
}

function OccupiedPanel({ room, products, canCancel, onDone }: { room: Room; products: Product[]; canCancel: boolean; onDone: () => void }) {
  const stay = room.currentStay!
  const now = useNow(true)
  const [exitTime, setExitTime] = useState<string | null>(null)
  const exitAt = exitInstant(exitTime, now)
  const exitBeforeEntry = exitAt < new Date(stay.checkIn).getTime()
  const consumoTotal = room.consumption.reduce((a, c) => a + c.unitPrice * c.qty, 0)
  const estadia = room.pricing ? estimateStay(stay, room.pricing, exitAt) : null
  const total = estadia != null ? estadia + consumoTotal - stay.prepaid : null
  return (
    <div className="grid gap-3">
      <ConsumptionSection stayId={stay.id} items={room.consumption} products={products} canRemove />
      <LoyaltySection roomNumber={room.number} loyalty={room.loyalty} />
      <Section title="Pagamento antecipado" right={<span className="tnum text-sm font-medium">{money(stay.prepaid)}</span>}>
        <AddPrepaid roomNumber={room.number} />
      </Section>
      <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Fechamento · {stay.chargeMode === 'overnight' ? 'Pernoite' : 'Período'} · entrada {formatHm(new Date(stay.checkIn))} · ⏱ {elapsedLabel(stay.checkIn, exitAt)}
        </div>
        <div className="mb-2 grid gap-1">
          <Label htmlFor="checkOutTime" className="text-xs">Horário de saída</Label>
          <Input id="checkOutTime" type="time" value={exitTime ?? formatHm(new Date(now))} onChange={(e) => setExitTime(e.target.value || null)} className="h-8 w-32" />
          <span className={`text-[11px] ${exitBeforeEntry ? 'text-destructive' : 'text-muted-foreground'}`}>
            {exitBeforeEntry ? 'antes da entrada: confira o horário' : exitTime === null ? 'agora · altere se esqueceu de dar a saída na hora' : 'horário informado · a estadia é cobrada até ele'}
          </span>
        </div>
        <Row label="Estadia (estimada)" value={estadia != null ? money(estadia) : '—'} />
        <Row label="Consumo" value={money(consumoTotal)} />
        <Row label="Antecipado" value={`− ${money(stay.prepaid)}`} />
        <div className="mt-2 flex items-baseline justify-between border-t pt-2">
          <span className="text-sm font-semibold">Total a receber</span>
          <span className="tnum font-display text-2xl font-bold text-primary">{total != null ? money(total) : '—'}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Valor final confirmado no servidor.</p>
      </div>
      <CheckOut roomNumber={room.number} exitTime={exitTime} onDone={onDone} />
      <EditPlate roomNumber={room.number} plate={stay.plate} />
      {canCancel && <CancelEntry roomNumber={room.number} onDone={onDone} />}
    </div>
  )
}

function AddPrepaid({ roomNumber }: { roomNumber: string }) {
  const action = addPrepaidAction.bind(null, roomNumber)
  const [state, formAction] = useActionState<ActionState, FormData>(action, { ok: false })
  return (
    <form action={formAction} className="flex items-end gap-2">
      <div className="grid gap-1"><Label htmlFor="prepaidMore" className="text-xs">Valor recebido</Label><MoneyInput id="prepaidMore" name="amount" optional required className="h-8 w-32" /></div>
      <Button size="sm" variant="outline" type="submit">Lançar antecipado</Button>
      {state.error && <span className="text-destructive text-xs">{state.error}</span>}
    </form>
  )
}

function CancelEntry({ roomNumber, onDone }: { roomNumber: string; onDone: () => void }) {
  const [state, action] = useActionState<ActionState, FormData>(
    (prev, fd) => cancelCheckInAction(roomNumber, prev, fd), { ok: false })
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  return (
    <details className="rounded-xl border border-destructive/40 p-3">
      <summary className="cursor-pointer text-sm font-medium text-destructive">Cancelar entrada</summary>
      <p className="mt-1 text-xs text-muted-foreground">Isto desfaz o check-in e estorna o antecipado.</p>
      <form action={action} className="mt-2 flex gap-2">
        <Input name="reason" placeholder="motivo" required />
        <Button variant="outline" type="submit" className="border-destructive/50 text-destructive">Confirmar</Button>
      </form>
      {state.error && <p className="mt-1 text-destructive text-xs">{state.error}</p>}
    </details>
  )
}

function CancelExit({ roomNumber, onDone }: { roomNumber: string; onDone: () => void }) {
  const [state, action] = useActionState<ActionState, FormData>(
    (prev, fd) => cancelCheckOutAction(roomNumber, prev, fd), { ok: false })
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  return (
    <details className="rounded-xl border border-destructive/40 p-3">
      <summary className="cursor-pointer text-sm font-medium text-destructive">Cancelar última saída</summary>
      <p className="mt-1 text-xs text-muted-foreground">Reabre a estadia e estorna o saldo cobrado na saída.</p>
      <form action={action} className="mt-2 flex gap-2">
        <Input name="reason" placeholder="motivo" required />
        <Button variant="outline" type="submit" className="border-destructive/50 text-destructive">Confirmar</Button>
      </form>
      {state.error && <p className="mt-1 text-destructive text-xs">{state.error}</p>}
    </details>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between text-sm"><span className="text-muted-foreground">{label}</span><span className="tnum">{value}</span></div>
}

function AddConsumption({ stayId, products }: { stayId: string; products: Product[] }) {
  const action = addConsumptionAction.bind(null, stayId)
  const [state, formAction] = useActionState<ActionState, FormData>(action, { ok: false })
  return (
    <form action={formAction} className="flex items-end gap-2 border-t pt-2">
      <div className="grid gap-1">
        <Label htmlFor="productCode" className="text-xs">Produto</Label>
        <NativeSelect id="productCode" name="productCode" className="h-8 w-40" defaultValue="" required>
          <NativeSelectOption value="" disabled>Selecione…</NativeSelectOption>
          {products.map((p) => <NativeSelectOption key={p.code} value={p.code}>{p.description}</NativeSelectOption>)}
        </NativeSelect>
      </div>
      <div className="grid gap-1"><Label htmlFor="qty" className="text-xs">Qtd</Label><Input id="qty" name="qty" type="number" min="1" defaultValue="1" className="h-8 w-16" /></div>
      <Button size="sm" variant="outline" type="submit">Lançar</Button>
      {state.error && <span className="text-destructive text-xs">{state.error}</span>}
    </form>
  )
}

function RemoveItem({ id }: { id: string }) {
  const [, action] = useActionState<ActionState, FormData>(async () => removeConsumptionAction(id), { ok: false })
  return <form action={action}><Button size="icon" variant="ghost" type="submit" className="size-6 text-muted-foreground hover:text-destructive" aria-label="Remover item">×</Button></form>
}

// No ticket printed on checkout (Lúcio, 2026-11-13); the modal just closes.
function CheckOut({ roomNumber, exitTime, onDone }: { roomNumber: string; exitTime: string | null; onDone: () => void }) {
  const action = checkOutAction.bind(null, roomNumber)
  const [state, formAction] = useActionState<ActionState, FormData>(action, { ok: false })
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  return (
    <form action={formAction} className="grid gap-2">
      <input type="hidden" name="checkOutTime" value={exitTime ?? ''} />
      <Submit className="w-full">Confirmar saída</Submit>
      {state.error && <p className="mt-1 text-destructive text-sm">{state.error}</p>}
    </form>
  )
}

const rewardLabel = (pct: number) => (pct >= 100 ? 'estadia grátis' : `${pct}% na estadia`)

// Recurring loyalty: progress toward the next benefit, apply/undo it, and the
// codename (picked at check-in, or added/changed here while the stay is open).
function LoyaltySection({ roomNumber, loyalty: l }: { roomNumber: string; loyalty: Loyalty | null }) {
  if (!l) {
    return (
      <Section title="Fidelidade">
        <p className="text-xs text-muted-foreground">Sem codinome — informe para contar esta visita.</p>
        <CodenameForm roomNumber={roomNumber} />
      </Section>
    )
  }
  const done = l.everyVisits - l.nextIn
  return (
    <Section title={`Fidelidade · ${l.codename}`} right={<span className="tnum text-xs text-muted-foreground">{l.paidVisits} {l.paidVisits === 1 ? 'visita paga' : 'visitas pagas'}</span>}>
      <div className="grid gap-2">
        {l.appliedDiscount > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-[var(--room-free)]">🎁 Benefício aplicado: {rewardLabel(l.appliedDiscount)}</p>
            <LoyaltyButton action={() => removeLoyaltyAction(roomNumber)} label="Remover" variant="ghost" />
          </div>
        ) : l.available > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">🎁 {l.available} {l.available === 1 ? 'benefício disponível' : 'benefícios disponíveis'}</p>
            <LoyaltyButton action={() => applyLoyaltyAction(roomNumber)} label={`Aplicar ${rewardLabel(l.rewardPercent)}`} variant="secondary" />
          </div>
        ) : null}
        <div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(done / l.everyVisits) * 100}%` }} /></div>
          <p className="tnum mt-1 text-xs text-muted-foreground">{done}/{l.everyVisits} · faltam {l.nextIn} {l.nextIn === 1 ? 'visita' : 'visitas'} para o próximo benefício ({rewardLabel(l.rewardPercent)})</p>
        </div>
        {l.appliedDiscount === 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Trocar codinome</summary>
            <CodenameForm roomNumber={roomNumber} defaultValue={l.codename} />
          </details>
        )}
      </div>
    </Section>
  )
}

function LoyaltyButton({ action, label, variant }: { action: () => Promise<ActionState>; label: string; variant: 'secondary' | 'ghost' }) {
  const [state, formAction] = useActionState<ActionState, FormData>(async () => action(), { ok: false })
  return (
    <form action={formAction} className="flex items-center gap-2">
      <Button size="sm" variant={variant} type="submit">{label}</Button>
      {state.error && <span className="text-destructive text-xs">{state.error}</span>}
    </form>
  )
}

function CodenameForm({ roomNumber, defaultValue }: { roomNumber: string; defaultValue?: string }) {
  const action = setCodenameAction.bind(null, roomNumber)
  const [state, formAction] = useActionState<ActionState, FormData>(action, { ok: false })
  return (
    <form action={formAction} className="mt-2 flex items-start gap-2">
      <div className="flex-1"><CodenameInput key={defaultValue} defaultValue={defaultValue} className="h-8" /></div>
      <Button size="sm" variant="outline" type="submit">Salvar codinome</Button>
      {state.error && <span className="text-destructive text-xs">{state.error}</span>}
    </form>
  )
}

// The plate is a record of the visit (loyalty goes by codename): typed at
// check-in, or added/fixed here while the stay is open.
function EditPlate({ roomNumber, plate }: { roomNumber: string; plate: string | null }) {
  const action = setPlateAction.bind(null, roomNumber)
  const [state, formAction] = useActionState<ActionState, FormData>(action, { ok: false })
  return (
    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer text-sm font-medium">Placa <span className="tnum text-muted-foreground">({plate ?? 'não informada'})</span></summary>
      <form action={formAction} className="mt-2 flex gap-2">
        <Input key={plate} name="plate" placeholder="ABC1D23" defaultValue={plate ?? ''} className="w-32 uppercase" />
        <Button variant="outline" type="submit">Salvar placa</Button>
      </form>
      {state.error && <p className="mt-1 text-destructive text-xs">{state.error}</p>}
    </details>
  )
}

function SimpleStatus({ number, status, label, onDone, variant }: { number: string; status: 'free' | 'cleaning'; label: string; onDone: () => void; variant?: 'outline' }) {
  const [state, action] = useActionState<ActionState, FormData>(setRoomStatusAction, { ok: false })
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  return (
    <form action={action}>
      <input type="hidden" name="number" value={number} /><input type="hidden" name="status" value={status} />
      <Submit variant={variant}>{label}</Submit>{state.error && <p className="text-destructive text-sm">{state.error}</p>}
    </form>
  )
}

function MaintenanceForm({ number, onDone }: { number: string; onDone: () => void }) {
  const [state, action] = useActionState<ActionState, FormData>(setRoomStatusAction, { ok: false })
  useEffect(() => { if (state.ok) onDone() }, [state.ok, onDone])
  return (
    <form action={action} className="grid gap-2 border-t pt-3">
      <input type="hidden" name="number" value={number} /><input type="hidden" name="status" value="maintenance" />
      <Label htmlFor="reason" className="text-xs">Pôr em manutenção (motivo)</Label>
      <div className="flex gap-2"><Input id="reason" name="reason" placeholder="motivo" /><Button variant="outline" type="submit">Manutenção</Button></div>
      {state.error && <p className="text-destructive text-sm">{state.error}</p>}
    </form>
  )
}

function VendaAvulsa({ products }: { products: Product[] }) {
  const [open, setOpen] = useState(false)
  const [cart, setCart] = useState<{ productCode: string; qty: number }[]>([])
  const [state, action] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const res = await walkinSaleAction(prev, fd)
    if (res.stayId) printPage(`/ticket/${res.stayId}?auto=1`)
    if (res.ok) { setCart([]); setOpen(false) }
    return res
  }, { ok: false })
  const total = cart.reduce((a, i) => a + (products.find((p) => p.code === i.productCode)?.price ?? 0) * i.qty, 0)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline">Venda avulsa</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle className="font-display">Venda avulsa (Pedido Casa)</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <AddToCart products={products} onAdd={(productCode, qty) => setCart((c) => [...c, { productCode, qty }])} />
          <ul className="grid gap-1.5 text-sm">
            {cart.length === 0 && <li className="text-xs text-muted-foreground">Carrinho vazio. Adicione itens acima.</li>}
            {cart.map((i, idx) => {
              const p = products.find((pp) => pp.code === i.productCode)
              return (
                <li key={idx} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <span className="tnum rounded-md bg-secondary px-1.5 py-0.5 text-xs font-semibold">{i.qty}×</span>
                    {p?.description}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="tnum text-muted-foreground">{money((p?.price ?? 0) * i.qty)}</span>
                    <Button type="button" size="icon" variant="ghost" className="size-6 text-muted-foreground hover:text-destructive" aria-label="Remover" onClick={() => setCart((c) => c.filter((_, x) => x !== idx))}>×</Button>
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="flex items-baseline justify-between border-t pt-2">
            <span className="text-sm font-semibold">Total</span>
            <span className="tnum font-display text-xl font-bold">{money(total)}</span>
          </div>
          <form action={action}>
            <input type="hidden" name="items" value={JSON.stringify(cart)} />
            <Submit className="w-full">Registrar e imprimir</Submit>
            {state.error && <p className="mt-1 text-destructive text-sm">{state.error}</p>}
          </form>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function AddToCart({ products, onAdd }: { products: Product[]; onAdd: (code: string, qty: number) => void }) {
  const [code, setCode] = useState('')
  const [qty, setQty] = useState(1)
  return (
    <div className="flex items-end gap-2">
      <NativeSelect value={code} onChange={(e) => setCode(e.target.value)} className="h-8 w-40">
        <NativeSelectOption value="">Selecione…</NativeSelectOption>
        {products.map((p) => <NativeSelectOption key={p.code} value={p.code}>{p.description}</NativeSelectOption>)}
      </NativeSelect>
      <Input type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} className="h-8 w-16" />
      <Button type="button" size="sm" variant="outline" onClick={() => code && onAdd(code, qty)}>Adicionar</Button>
    </div>
  )
}
