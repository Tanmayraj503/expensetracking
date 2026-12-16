import React, { useMemo, useState, useEffect } from 'react';
import { CalendarRange, ExternalLink, X } from 'lucide-react';
import { Expense, ExpenseCategory } from '../types';
import { formatCurrency, CURRENCY_SYMBOLS } from '../utils/formatters';
import { CATEGORY_COLORS } from '../data/sampleExpenses';

interface AnnualSpendingHeatmapProps {
  expenses: Expense[];
  selectedYearMonth: string;
  currency: string;
  dailyTarget?: number;
  onSelectYearMonth?: (yearMonth: string) => void;
}

type IntensityLevel = 0 | 1 | 2 | 3 | 4;

interface DayCell {
  dateStr: string;
  inYear: boolean;
  monthIndex: number; // 0..11
  dayOfMonth: number;
  weekday: number; // 0..6
  totalSpend: number;
  txCount: number;
  expenses: Expense[];
  level: IntensityLevel;
  levelLabel: string;
  formattedDate: string;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const TIER_CELL_CLASSES: Record<IntensityLevel, string> = {
  0: 'bg-slate-100 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-800',
  1: 'bg-emerald-200 dark:bg-emerald-950 border-emerald-300/80 dark:border-emerald-800/80',
  2: 'bg-emerald-400 dark:bg-emerald-800 border-emerald-500/80 dark:border-emerald-700',
  3: 'bg-emerald-600 dark:bg-emerald-600 border-emerald-700/80 dark:border-emerald-500',
  4: 'bg-emerald-800 dark:bg-emerald-400 border-emerald-900 dark:border-emerald-300',
};

interface HeatmapMatrixProps {
  weeks: DayCell[][];
  monthStarts: Array<{ monthIndex: number; label: string; weekIndex: number }>;
  selectedYear: number;
  selectedYearMonth: string;
  currency: string;
  inspectedDate: string | null;
  highlightedTier: IntensityLevel | null;
  onHoverCell: (cell: DayCell | null) => void;
  onSelectCell: (dateStr: string) => void;
  onSelectYearMonth?: (yearMonth: string) => void;
}

const HeatmapMatrix: React.FC<HeatmapMatrixProps> = React.memo(({
  weeks,
  monthStarts,
  selectedYear,
  selectedYearMonth,
  currency,
  inspectedDate,
  highlightedTier,
  onHoverCell,
  onSelectCell,
  onSelectYearMonth,
}) => {
  return (
    <div className="overflow-x-auto pb-1">
      <div className="inline-block min-w-full">
        {/* Month Labels Row */}
        <div className="flex items-center mb-1.5 pl-8">
          <div
            className="grid gap-[3px] flex-1"
            style={{
              gridTemplateColumns: `repeat(${weeks.length}, minmax(11px, 1fr))`,
            }}
          >
            {weeks.map((_, weekIdx) => {
              const monthStart = monthStarts.find((ms) => ms.weekIndex === weekIdx);
              if (!monthStart) {
                return <div key={`m-${weekIdx}`} className="h-4" />;
              }
              const targetYm = `${selectedYear}-${String(monthStart.monthIndex + 1).padStart(2, '0')}`;
              const isCurrentYm = targetYm === selectedYearMonth;

              return (
                <div key={`m-${weekIdx}`} className="relative h-4">
                  {onSelectYearMonth ? (
                    <button
                      type="button"
                      onClick={() => onSelectYearMonth(targetYm)}
                      title={`Jump to ${monthStart.label} ${selectedYear}`}
                      className={`absolute left-0 top-0 text-[10px] font-medium whitespace-nowrap ${
                        isCurrentYm
                          ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {monthStart.label}
                    </button>
                  ) : (
                    <span className="absolute left-0 top-0 text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {monthStart.label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Weekday Rail + Week Columns */}
        <div className="flex items-stretch gap-1.5">
          {/* Weekday Labels (Sun..Sat, labeled Mon/Wed/Fri like GitHub) */}
          <div className="grid grid-rows-7 gap-[3px] w-6 shrink-0 text-[10px] text-slate-400 dark:text-slate-500 font-mono select-none">
            <span className="leading-none flex items-center justify-end pr-0.5" />
            <span className="leading-none flex items-center justify-end pr-0.5">Mon</span>
            <span className="leading-none flex items-center justify-end pr-0.5" />
            <span className="leading-none flex items-center justify-end pr-0.5">Wed</span>
            <span className="leading-none flex items-center justify-end pr-0.5" />
            <span className="leading-none flex items-center justify-end pr-0.5">Fri</span>
            <span className="leading-none flex items-center justify-end pr-0.5" />
          </div>

          {/* 53 Week Columns x 7 Day Squares */}
          <div
            className="grid gap-[3px] flex-1"
            style={{
              gridTemplateColumns: `repeat(${weeks.length}, minmax(11px, 1fr))`,
              contain: 'layout style',
            }}
            onMouseLeave={() => onHoverCell(null)}
          >
            {weeks.map((week, wIdx) => (
              <div key={`w-${wIdx}`} className="grid grid-rows-7 gap-[3px]">
                {week.map((cell) => {
                  if (!cell.inYear) {
                    return (
                      <div
                        key={cell.dateStr}
                        className="w-full aspect-square min-w-[11px] min-h-[11px] rounded-[2px] bg-transparent"
                        aria-hidden="true"
                      />
                    );
                  }

                  const isSelected = inspectedDate === cell.dateStr;
                  const isDimmed = highlightedTier !== null && cell.level !== highlightedTier;
                  const isSelectedMonth = cell.dateStr.startsWith(selectedYearMonth);

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onMouseEnter={() => onHoverCell(cell)}
                      onFocus={() => onHoverCell(cell)}
                      onClick={() => onSelectCell(cell.dateStr)}
                      title={`${cell.formattedDate}: ${formatCurrency(cell.totalSpend, currency)} (${cell.txCount} txs)`}
                      aria-label={`${cell.formattedDate}, ${formatCurrency(cell.totalSpend, currency)}, ${cell.txCount} transactions`}
                      className={`w-full aspect-square min-w-[11px] min-h-[11px] rounded-[2px] border cursor-pointer ${
                        TIER_CELL_CLASSES[cell.level]
                      } ${
                        isSelected
                          ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-1 ring-offset-white dark:ring-offset-slate-950 z-10'
                          : isSelectedMonth && cell.level === 0
                          ? 'border-slate-300 dark:border-slate-700'
                          : ''
                      } ${isDimmed ? 'opacity-25' : 'opacity-100'}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

export const AnnualSpendingHeatmap: React.FC<AnnualSpendingHeatmapProps> = React.memo(({
  expenses,
  selectedYearMonth,
  currency,
  dailyTarget = 0,
  onSelectYearMonth,
}) => {
  const defaultYear = useMemo(() => {
    const parsed = parseInt(selectedYearMonth.split('-')[0], 10);
    return !isNaN(parsed) ? parsed : 2026;
  }, [selectedYearMonth]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<number>([defaultYear]);
    expenses.forEach((e) => {
      const y = parseInt(e.date.slice(0, 4), 10);
      if (!isNaN(y)) yearSet.add(y);
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [expenses, defaultYear]);

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [selectedCategory, setSelectedCategory] = useState<'all' | ExpenseCategory>('all');
  const [hoveredCell, setHoveredCell] = useState<DayCell | null>(null);
  const [selectedCellDate, setSelectedCellDate] = useState<string | null>(null);
  const [highlightedTier, setHighlightedTier] = useState<IntensityLevel | null>(null);

  useEffect(() => {
    setSelectedYear(defaultYear);
    setSelectedCellDate(null);
    setHoveredCell(null);
  }, [defaultYear]);

  const yearAnalytics = useMemo(() => {
    const yearPrefix = `${selectedYear}-`;
    const yearExpenses = expenses.filter((e) => e.date.startsWith(yearPrefix));

    const catMap = new Map<ExpenseCategory, number>();
    yearExpenses.forEach((e) => {
      catMap.set(e.category, (catMap.get(e.category) || 0) + e.amount);
    });
    const availableCategories = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat]) => cat);

    const filteredExpenses =
      selectedCategory === 'all'
        ? yearExpenses
        : yearExpenses.filter((e) => e.category === selectedCategory);

    const expensesByDate = new Map<string, Expense[]>();
    filteredExpenses.forEach((exp) => {
      const existing = expensesByDate.get(exp.date) || [];
      existing.push(exp);
      expensesByDate.set(exp.date, existing);
    });

    const totalDaysInYear = isLeapYear(selectedYear) ? 366 : 365;
    const jan1 = new Date(selectedYear, 0, 1);
    const dec31 = new Date(selectedYear, 11, 31);
    const startOffset = jan1.getDay(); // 0=Sun..6=Sat
    const totalCells = Math.ceil((startOffset + totalDaysInYear) / 7) * 7;

    // Gather non-zero daily totals inside the selected year to calibrate quartile / target thresholds
    const activeTotals: number[] = [];
    for (let m = 0; m < 12; m++) {
      const daysInM = new Date(selectedYear, m + 1, 0).getDate();
      for (let d = 1; d <= daysInM; d++) {
        const iso = `${selectedYear}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const list = expensesByDate.get(iso);
        if (list && list.length > 0) {
          const sum = Math.round(list.reduce((s, e) => s + e.amount, 0) * 100) / 100;
          if (sum > 0) activeTotals.push(sum);
        }
      }
    }
    activeTotals.sort((a, b) => a - b);

    const quantile = (sorted: number[], q: number) => {
      if (sorted.length === 0) return 0;
      const pos = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
      return sorted[pos];
    };

    const refDaily = selectedCategory === 'all' && dailyTarget > 0 ? dailyTarget : 0;
    const t1 = refDaily > 0 ? refDaily * 0.45 : quantile(activeTotals, 0.25);
    const t2 = refDaily > 0 ? refDaily * 0.95 : quantile(activeTotals, 0.55);
    const t3 = refDaily > 0 ? refDaily * 1.6 : quantile(activeTotals, 0.85);

    const getLevel = (amount: number): { level: IntensityLevel; label: string } => {
      if (amount <= 0) return { level: 0, label: 'No Spend' };
      if (activeTotals.length === 0) return { level: 1, label: 'Low' };
      if (t3 > 0 && amount >= t3) return { level: 4, label: 'Peak Intensity' };
      if (t2 > 0 && amount >= t2) return { level: 3, label: 'High Intensity' };
      if (t1 > 0 && amount >= t1) return { level: 2, label: 'Moderate Intensity' };
      return { level: 1, label: 'Low Intensity' };
    };

    const gridStart = new Date(selectedYear, 0, 1 - startOffset);
    const weeks: DayCell[][] = [];
    const monthStarts: Array<{ monthIndex: number; label: string; weekIndex: number }> = [];
    const seenMonths = new Set<number>();

    let annualTotal = 0;
    let activeDaysCount = 0;
    let totalTransactions = 0;
    let peakDay: DayCell | null = null;
    let currentZeroStreak = 0;
    let longestZeroStreak = 0;

    for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
      const weekIndex = Math.floor(cellIdx / 7);
      const weekday = cellIdx % 7;
      if (!weeks[weekIndex]) weeks[weekIndex] = [];

      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + cellIdx);
      const inYear = d >= jan1 && d <= dec31;
      const dateStr = toIsoDate(d);
      const dayExpenses = inYear
        ? [...(expensesByDate.get(dateStr) || [])].sort((a, b) => b.amount - a.amount)
        : [];
      const totalSpend =
        Math.round(dayExpenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
      const { level, label } = inYear
        ? getLevel(totalSpend)
        : { level: 0 as IntensityLevel, label: 'Outside Year' };

      const cell: DayCell = {
        dateStr,
        inYear,
        monthIndex: d.getMonth(),
        dayOfMonth: d.getDate(),
        weekday,
        totalSpend,
        txCount: dayExpenses.length,
        expenses: dayExpenses,
        level,
        levelLabel: label,
        formattedDate: d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
      };

      weeks[weekIndex].push(cell);

      if (inYear) {
        if (d.getDate() === 1 && !seenMonths.has(d.getMonth())) {
          seenMonths.add(d.getMonth());
          monthStarts.push({
            monthIndex: d.getMonth(),
            label: MONTH_LABELS[d.getMonth()],
            weekIndex,
          });
        }
        // Fallback if Jan 1 was already handled or a month's 1st is first cell
        if (!seenMonths.has(d.getMonth()) && cellIdx === startOffset) {
          seenMonths.add(d.getMonth());
          monthStarts.push({
            monthIndex: d.getMonth(),
            label: MONTH_LABELS[d.getMonth()],
            weekIndex,
          });
        }

        annualTotal += totalSpend;
        totalTransactions += dayExpenses.length;
        if (totalSpend > 0) {
          activeDaysCount += 1;
          currentZeroStreak = 0;
          if (!peakDay || totalSpend > peakDay.totalSpend) {
            peakDay = cell;
          }
        } else {
          currentZeroStreak += 1;
          if (currentZeroStreak > longestZeroStreak) {
            longestZeroStreak = currentZeroStreak;
          }
        }
      }
    }

    const activeDailyAvg =
      activeDaysCount > 0 ? Math.round((annualTotal / activeDaysCount) * 100) / 100 : 0;

    return {
      weeks,
      monthStarts,
      availableCategories,
      annualTotal: Math.round(annualTotal * 100) / 100,
      totalTransactions,
      activeDaysCount,
      totalDaysInYear,
      activeDailyAvg,
      peakDay,
      longestZeroStreak,
      thresholds: { t1, t2, t3 },
    };
  }, [expenses, selectedYear, selectedCategory, dailyTarget]);

  const inspectedCell = useMemo(() => {
    const targetDate = selectedCellDate || yearAnalytics.peakDay?.dateStr || null;
    if (!targetDate) return null;
    for (const week of yearAnalytics.weeks) {
      for (const cell of week) {
        if (cell.inYear && cell.dateStr === targetDate) return cell;
      }
    }
    return null;
  }, [selectedCellDate, yearAnalytics]);

  const tierCellClasses = TIER_CELL_CLASSES;

  const sym = CURRENCY_SYMBOLS[currency] || '$';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
      {/* Header & Year / Category Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
              <CalendarRange className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Annual Spending Activity Heatmap — {selectedYear}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400" aria-hidden="true">
              &middot;
            </span>
            <span className="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {yearAnalytics.activeDaysCount} active {yearAnalytics.activeDaysCount === 1 ? 'day' : 'days'}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Full-year daily expenditure intensity matrix ({yearAnalytics.totalTransactions}{' '}
            {yearAnalytics.totalTransactions === 1 ? 'transaction' : 'transactions'} totaling{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
              {formatCurrency(yearAnalytics.annualTotal, currency)}
            </span>
            ) — hover or click any day square to inspect
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Category Filter */}
          <select
            aria-label="Filter annual heatmap by category"
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value as 'all' | ExpenseCategory);
              setSelectedCellDate(null);
            }}
            className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 rounded-lg px-3 py-1.5 focus:outline-hidden focus:border-emerald-500 transition-colors"
          >
            <option value="all">All Categories</option>
            {yearAnalytics.availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {/* Year Switcher */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
            {availableYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  setSelectedYear(yr);
                  setSelectedCellDate(null);
                }}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors ${
                  selectedYear === yr
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {yr}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-Column Annual KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
            {selectedYear} Total Spend
          </span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
            {formatCurrency(yearAnalytics.annualTotal, currency)}
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
            {yearAnalytics.totalTransactions} logged entries
          </span>
        </div>

        <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
            Active Spend Avg
          </span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
            {formatCurrency(yearAnalytics.activeDailyAvg, currency)}
            <span className="text-xs font-normal text-slate-500">/day</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
            Across {yearAnalytics.activeDaysCount} of {yearAnalytics.totalDaysInYear} days
          </span>
        </div>

        <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
            Peak Day ({selectedYear})
          </span>
          {yearAnalytics.peakDay ? (
            <button
              type="button"
              onClick={() => setSelectedCellDate(yearAnalytics.peakDay!.dateStr)}
              className="text-left group w-full"
              title="Click to inspect peak spending day"
            >
              <span className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 group-hover:underline block">
                {formatCurrency(yearAnalytics.peakDay.totalSpend, currency)}
              </span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 block truncate">
                {yearAnalytics.peakDay.formattedDate}
              </span>
            </button>
          ) : (
            <>
              <span className="text-xl font-bold font-mono tabular-nums text-slate-400 block">—</span>
              <span className="text-[11px] text-slate-500 block">No activity</span>
            </>
          )}
        </div>

        <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
            Zero-Spend Days
          </span>
          <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
            {yearAnalytics.totalDaysInYear - yearAnalytics.activeDaysCount}
            <span className="text-xs font-normal text-slate-500 ml-1">days</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
            Longest quiet stretch: {yearAnalytics.longestZeroStreak}d
          </span>
        </div>
      </div>

      {/* GitHub-Style 53-Week Contribution Matrix */}
      <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/80 space-y-3">
        {/* Live Hover Status Bar + Interactive Intensity Legend */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs min-h-[24px]">
          <div className="flex items-center gap-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {hoveredCell && hoveredCell.inYear ? (
              <>
                <span
                  className={`w-2.5 h-2.5 rounded-[2px] border shrink-0 ${
                    tierCellClasses[hoveredCell.level]
                  }`}
                />
                <span className="font-semibold text-slate-950 dark:text-white">
                  {hoveredCell.formattedDate}:
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(hoveredCell.totalSpend, currency)}
                </span>
                <span className="text-slate-500 dark:text-slate-400 font-sans text-[11px]">
                  ({hoveredCell.txCount} {hoveredCell.txCount === 1 ? 'tx' : 'txs'} &middot;{' '}
                  {hoveredCell.levelLabel})
                </span>
              </>
            ) : (
              <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                Hover over any square to see daily spend, or click to view transactions
              </span>
            )}
          </div>

          {/* 5-Level GitHub Intensity Legend */}
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            <span>Less</span>
            {([0, 1, 2, 3, 4] as IntensityLevel[]).map((lvl) => {
              const tierNames: Record<IntensityLevel, string> = {
                0: 'No spend ($0)',
                1: 'Low intensity',
                2: 'Moderate intensity',
                3: 'High intensity',
                4: 'Peak intensity',
              };
              const isActiveHighlight = highlightedTier === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onMouseEnter={() => setHighlightedTier(lvl)}
                  onMouseLeave={() => setHighlightedTier(null)}
                  onClick={() =>
                    setHighlightedTier((prev) => (prev === lvl ? null : lvl))
                  }
                  title={`Filter highlight: ${tierNames[lvl]}`}
                  aria-label={tierNames[lvl]}
                  className={`w-3.5 h-3.5 rounded-[3px] border transition-transform ${
                    tierCellClasses[lvl]
                  } ${
                    isActiveHighlight
                      ? 'ring-2 ring-emerald-500 scale-110'
                      : 'hover:scale-110'
                  }`}
                />
              );
            })}
            <span>More</span>
          </div>
        </div>

        {/* Scrollable 53-Week Grid */}
        <HeatmapMatrix
          weeks={yearAnalytics.weeks}
          monthStarts={yearAnalytics.monthStarts}
          selectedYear={selectedYear}
          selectedYearMonth={selectedYearMonth}
          currency={currency}
          inspectedDate={inspectedCell?.dateStr || null}
          highlightedTier={highlightedTier}
          onHoverCell={setHoveredCell}
          onSelectCell={setSelectedCellDate}
          onSelectYearMonth={onSelectYearMonth}
        />
      </div>

      {/* Selected Day Drill-Down Panel */}
      {inspectedCell && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span
                className={`w-3 h-3 rounded-[3px] border shrink-0 ${
                  tierCellClasses[inspectedCell.level]
                }`}
              />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {inspectedCell.formattedDate}
              </h4>
              <span className="text-xs text-slate-400" aria-hidden="true">
                &middot;
              </span>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {inspectedCell.levelLabel}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrency(inspectedCell.totalSpend, currency)}
              </span>
              {onSelectYearMonth &&
                inspectedCell.dateStr.slice(0, 7) !== selectedYearMonth && (
                  <button
                    type="button"
                    onClick={() => onSelectYearMonth(inspectedCell.dateStr.slice(0, 7))}
                    className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors flex items-center gap-1"
                  >
                    <span>Inspect Month</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              {selectedCellDate && (
                <button
                  type="button"
                  onClick={() => setSelectedCellDate(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                  title="Reset selection to peak day"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {inspectedCell.expenses.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {inspectedCell.expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: CATEGORY_COLORS[exp.category]?.bar || '#10b981',
                      }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {exp.merchant}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {exp.category} &middot; {exp.paymentMethod}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-slate-950 dark:text-white shrink-0">
                    {sym}
                    {exp.amount.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No spending recorded on {inspectedCell.formattedDate}.
            </p>
          )}
        </div>
      )}
    </div>
  );
});
