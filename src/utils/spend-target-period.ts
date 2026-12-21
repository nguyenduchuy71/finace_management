import { format } from 'date-fns'
import type { CreditCard } from '@/types/creditCard'
import { computeCurrentCycle } from './billingCycle'
import { toVietnamDate } from './dates'

/** Kỳ của mục tiêu cà thẻ: nửa mở `[startISO, endISO)`, mốc là 00:00 giờ VN (17:00 UTC hôm trước). */
export interface SpendTargetPeriod {
  startISO: string
  endISO: string
  /** Ngày VN đầu kỳ `yyyy-MM-dd` — khoá `period_start` của trạng thái kỳ / xác nhận hoàn tiền. */
  key: string
  /** Số ngày (làm tròn lên) từ `now` tới cuối kỳ, cùng cách tính với `computeCurrentCycle`. */
  daysUntilClose: number
}

type PeriodCard = Pick<CreditCard, 'statementDate' | 'targetPeriod'>

const DAY_MS = 86_400_000

/** 00:00 VN ngày 1 của tháng (y, m) = 17:00 UTC ngày cuối tháng trước. `m` tràn (12, -1) được Date.UTC tự xử lý. */
function vnMonthStartUTC(y: number, m: number): Date {
  return new Date(Date.UTC(y, m, 0, 17, 0, 0))
}

function periodKey(startISO: string): string {
  return format(toVietnamDate(startISO), 'yyyy-MM-dd')
}

/** Kỳ mục tiêu chứa `nowISO` của thẻ: kỳ sao kê (`computeCurrentCycle`) hoặc tháng dương lịch theo lịch VN. */
export function targetPeriod(card: PeriodCard, nowISO: string): SpendTargetPeriod {
  let startISO: string
  let endISO: string
  if (card.targetPeriod === 'calendar_month') {
    const vn = toVietnamDate(nowISO)
    startISO = vnMonthStartUTC(vn.getFullYear(), vn.getMonth()).toISOString()
    endISO = vnMonthStartUTC(vn.getFullYear(), vn.getMonth() + 1).toISOString()
  } else {
    const cycle = computeCurrentCycle(card.statementDate, nowISO)
    startISO = cycle.startISO
    endISO = cycle.endISO
  }
  return {
    startISO,
    endISO,
    key: periodKey(startISO),
    daysUntilClose: Math.ceil((Date.parse(endISO) - Date.parse(nowISO)) / DAY_MS),
  }
}

/** Kỳ ngay trước kỳ hiện tại (để hỏi "đã nhận hoàn tiền kỳ trước chưa"). */
export function previousTargetPeriod(card: PeriodCard, nowISO: string): SpendTargetPeriod {
  const current = targetPeriod(card, nowISO)
  // 1ms trước mốc đầu kỳ hiện tại thuộc kỳ trước; daysUntilClose tính lại theo now thật (âm = đã đóng).
  const prev = targetPeriod(card, new Date(Date.parse(current.startISO) - 1).toISOString())
  return { ...prev, daysUntilClose: Math.ceil((Date.parse(prev.endISO) - Date.parse(nowISO)) / DAY_MS) }
}
