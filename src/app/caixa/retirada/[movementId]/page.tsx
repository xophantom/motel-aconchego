import { Suspense } from 'react'
import { connection } from 'next/server'
import { notFound, redirect } from 'next/navigation'
import { withdrawalReceipt } from '@/server/data/shifts'
import { AutoPrint } from '@/app/caixa/turno/[shiftId]/auto-print'
import { PrintButton } from '@/app/caixa/turno/[shiftId]/print-button'
import { WithdrawalSlip } from './receipt'

export async function WithdrawalContent({ params, searchParams }: { params: Promise<{ movementId: string }>; searchParams: Promise<{ auto?: string }> }) {
  await connection()
  const { movementId } = await params
  const { auto } = await searchParams
  if (!/^\d+$/.test(movementId)) notFound()
  let data
  try { data = await withdrawalReceipt(BigInt(movementId)) }
  catch (e) { if (e instanceof Error && /forbidden/i.test(e.message)) redirect('/'); notFound() }
  if (!data) notFound()
  return (
    <div className="ticket-page">
      {auto === '1' && <AutoPrint />}
      <WithdrawalSlip data={data} />
      <div className="ticket-actions"><PrintButton /></div>
    </div>
  )
}

export default function WithdrawalPage({ params, searchParams }: { params: Promise<{ movementId: string }>; searchParams: Promise<{ auto?: string }> }) {
  return <Suspense fallback={null}><WithdrawalContent params={params} searchParams={searchParams} /></Suspense>
}
