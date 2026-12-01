import type { WithdrawalReceipt } from '@/server/data/shifts'
import { MOTEL_NAME } from '@/lib/config'
import { formatDayHm } from '@/lib/time'

const brl = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const periodLabel = (p: string) => (p === 'day_07_19' ? 'Diurno (07–19)' : 'Noturno (19–07)')
const METHOD: Record<string, string> = { cash: 'Dinheiro', card: 'Cartão' }

// Slip that goes in the envelope with the money withdrawn.
export function WithdrawalSlip({ data }: { data: WithdrawalReceipt }) {
  return (
    <div id="ticket" className="ticket">
      <div className="t-center t-bold">{MOTEL_NAME}</div>
      <div className="t-center">Comprovante de retirada</div>
      {data.shift && (
        <div className="t-center t-small">
          {periodLabel(data.shift.period)} · {data.shift.businessDate.toLocaleDateString('pt-BR', { timeZone: 'UTC' })}
        </div>
      )}
      <div className="t-sep" />
      <div className="t-row"><span>Data/hora</span><span>{formatDayHm(data.occurredAt)}</span></div>
      <div className="t-row"><span>Método</span><span>{data.method ? METHOD[data.method] : '—'}</span></div>
      <div className="t-row"><span>Motivo</span><span>{data.description || '—'}</span></div>
      <div className="t-row"><span>Operador</span><span>{data.employeeName ?? '—'}</span></div>
      <div className="t-sep" />
      <div className="t-row t-bold t-total"><span>VALOR</span><span className="tnum">R$ {brl(data.amount)}</span></div>
      <div className="t-sep" />
      <div className="t-small" style={{ marginTop: 18 }}>Assinatura: ______________________</div>
    </div>
  )
}
