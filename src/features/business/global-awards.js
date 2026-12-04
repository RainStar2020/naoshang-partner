import { sortByRecentMonth } from './chronology'

/** Backend window is about 36 periods; default pageSize is 20. */
export const GLOBAL_AWARDS_HISTORY_PAGE_SIZE = 36

export function currentLocalAwardMonth(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export function normalizeAwardMonth(value) {
  const text = String(value || '').trim()
  const match = text.match(/^(\d{4})[-/](\d{1,2})$/)
  if (!match) return ''
  const month = Number(match[2])
  if (month < 1 || month > 12) return ''
  return `${match[1]}-${String(month).padStart(2, '0')}`
}

export function isAccruedAwardItem(item) {
  if (!item || typeof item !== 'object') return false
  if (item.accrued === true || item.isAccrued === true) return true
  const tokens = [item.status, item.settlementStatus, item.source, item.kind, item.type, item.entryType]
  return tokens.some(value => {
    const text = String(value || '').trim().toLowerCase()
    return text === 'accrued' || text === 'accrual'
  })
}

export function mergeGlobalAwardItems(...lists) {
  const map = new Map()
  for (const list of lists) {
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || typeof item !== 'object') continue
      const month = normalizeAwardMonth(item.month)
      const key = month || item.id || ''
      if (!key) continue
      const previous = map.get(key)
      if (previous && isAccruedAwardItem(item) && !isAccruedAwardItem(previous)) continue
      const incoming = isAccruedAwardItem(previous) && !isAccruedAwardItem(item)
        ? { ...previous, ...item }
        : { ...previous, ...item }
      map.set(key, {
        ...incoming,
        month: month || item.month || previous?.month,
        id: (previous && !isAccruedAwardItem(previous) && previous.id) || item.id || previous?.id,
      })
    }
  }
  return sortByRecentMonth([...map.values()])
}

export function selectableAwardMonths(items, currentMonth) {
  const months = new Set()
  const current = normalizeAwardMonth(currentMonth)
  if (current) months.add(current)
  for (const item of Array.isArray(items) ? items : []) {
    const month = normalizeAwardMonth(item?.month)
    if (month) months.add(month)
  }
  return [...months].sort().reverse()
}

export function isSelectableAwardMonth(month, items, currentMonth) {
  const selected = normalizeAwardMonth(month)
  return !!selected && selectableAwardMonths(items, currentMonth).includes(selected)
}

export function mergeGlobalAwardReports(history, monthReport, selectedMonth) {
  const selected = normalizeAwardMonth(selectedMonth)
  const base = history && typeof history === 'object' ? history : { items: [], hasMore: false, nextCursor: null }
  const monthly = monthReport && typeof monthReport === 'object' ? monthReport : null
  const items = mergeGlobalAwardItems(base.items, monthly?.items)
  if (!monthly) {
    // History payload currentMonth/info/summary belong to the latest item month,
    // not the month selected in the header. Keep only list fields here.
    return {
      ...base,
      items,
      currentMonth: null,
      rights: null,
      info: null,
      eligibilityLabel: '',
      eligibilityNote: '',
      dividendRights: null,
      reportMonth: '',
    }
  }
  const currentMonth = monthly.currentMonth && typeof monthly.currentMonth === 'object'
    ? {
        ...monthly.currentMonth,
        month: normalizeAwardMonth(monthly.currentMonth.month) || selected,
      }
    : null
  return {
    ...base,
    ...monthly,
    currentMonth,
    items,
    columns: (monthly.columns && monthly.columns.length ? monthly.columns : base.columns) || monthly.columns,
    hasMore: base.hasMore === true,
    nextCursor: base.nextCursor || null,
    reportMonth: selected,
  }
}

export function globalAwardSummaryRow({ report, items, selectedMonth } = {}) {
  const selected = normalizeAwardMonth(selectedMonth)
  const current = report?.currentMonth
  if (report?.reportMonth === selected && current && (normalizeAwardMonth(current.month) === selected || !normalizeAwardMonth(current.month))) {
    return { ...current, month: normalizeAwardMonth(current.month) || selected }
  }
  const rows = Array.isArray(items) ? items : report?.items || []
  return rows.find(item => normalizeAwardMonth(item?.month) === selected) || { month: selected }
}
