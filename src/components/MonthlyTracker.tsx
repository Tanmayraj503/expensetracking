import React, { useState, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  PieChart as LucidePieChart,
  Calendar,
  Layers,
  ArrowUpRight,
  Target,
  PiggyBank,
  Plus,
  Check,
  ShieldCheck,
  Sparkles,
  Zap,
  Activity,
  Tag,
  FileDown,
  Sliders,
  Repeat,
  ArrowLeftRight,
  Minus,
} from 'lucide-react';
import {
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { Expense, BudgetSettings, MonthSummary, SavingsGoal, EndOfMonthProjection, ExpenseCategory, RecurringRule } from '../types';
import {
  formatCurrency,
  formatMonthYear,
  getPreviousYearMonth,
  getNextYearMonth,
  calculateMonthSummary,
  calculateCategoryBreakdown,
  getDaysInMonth,
  CURRENCY_SYMBOLS,
  predictEndOfMonthSpend,
  calculateGoalSavings,
} from '../utils/formatters';
import { CATEGORY_COLORS, CATEGORIES } from '../data/sampleExpenses';

interface MonthlyTrackerProps {
  expenses: Expense[];
  selectedYearMonth: string;
  onSelectYearMonth: (ym: string) => void;
  budgetSettings: BudgetSettings;
  onOpenBudgetModal: (initialTab?: 'budget' | 'goals' | 'assistant') => void;
  onUpdateBudgetSettings?: (newSettings: BudgetSettings) => void;
  theme?: 'dark' | 'light';
  onOpenPdfExport?: (initialPeriod?: 'weekly' | 'monthly' | 'yearly', initialYearMonth?: string) => void;
  recurringRules?: RecurringRule[];
}

export const MonthlyTracker: React.FC<MonthlyTrackerProps> = ({
  expenses,
  selectedYearMonth,
  onSelectYearMonth,
  budgetSettings,
  onOpenBudgetModal,
  onUpdateBudgetSettings,
  theme = 'dark',
  onOpenPdfExport,
  recurringRules = [],
}) => {
  const [hoveredDayPoint, setHoveredDayPoint] = useState<{
    day: number;
    actual: number | null;
    planned: number;
    prev: number | null;
  } | null>(null);
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [categoryLimitFilter, setCategoryLimitFilter] = useState<'all' | 'capped' | 'attention'>('all');
  const [momShiftFilter, setMomShiftFilter] = useState<'all' | 'up' | 'down'>('all');

  const currency = budgetSettings.currency;
  const monthSummary = calculateMonthSummary(expenses, selectedYearMonth, budgetSettings);
  const eomProjection = predictEndOfMonthSpend(expenses, selectedYearMonth, budgetSettings);

  const prevYearMonth = getPreviousYearMonth(selectedYearMonth);
  const nextYearMonth = getNextYearMonth(selectedYearMonth);

  const monthExpenses = expenses.filter((e) => e.date.startsWith(selectedYearMonth));
  const categoryBreakdown = calculateCategoryBreakdown(
    monthExpenses,
    budgetSettings.categoryBudgets
  );

  const categoryLimitProgress = useMemo(() => {
    const spendMap = new Map<ExpenseCategory, { spent: number; count: number }>();

    monthExpenses.forEach((exp) => {
      const current = spendMap.get(exp.category) || { spent: 0, count: 0 };
      spendMap.set(exp.category, {
        spent: current.spent + exp.amount,
        count: current.count + 1,
      });
    });

    const items = CATEGORIES.map((category) => {
      const data = spendMap.get(category) || { spent: 0, count: 0 };
      const spent = Math.round(data.spent * 100) / 100;
      const rawLimit = budgetSettings.categoryBudgets?.[category];
      const hasLimit = typeof rawLimit === 'number' && !isNaN(rawLimit) && rawLimit >= 0;
      const limit = hasLimit ? rawLimit : null;

      let percentage: number | null = null;
      if (hasLimit && limit !== null) {
        if (limit > 0) {
          percentage = (spent / limit) * 100;
        } else {
          percentage = spent > 0 ? 100 : 0;
        }
      }

      const remaining = hasLimit && limit !== null ? Math.round((limit - spent) * 100) / 100 : null;
      const isOver = hasLimit && limit !== null && spent > limit + 0.005;
      const isNear = hasLimit && !isOver && percentage !== null && percentage >= 75;
      const status: 'over' | 'warning' | 'on-track' | 'unbudgeted' = !hasLimit
        ? 'unbudgeted'
        : isOver
        ? 'over'
        : isNear
        ? 'warning'
        : 'on-track';

      return {
        category,
        spent,
        txCount: data.count,
        limit,
        hasLimit,
        percentage,
        remaining,
        status,
        color: CATEGORY_COLORS[category]?.bar || '#10b981',
      };
    });

    const activeOrCapped = items
      .filter((item) => item.hasLimit || item.spent > 0)
      .sort((a, b) => {
        if (a.hasLimit !== b.hasLimit) return a.hasLimit ? -1 : 1;
        if (a.hasLimit && b.hasLimit) {
          return (b.percentage || 0) - (a.percentage || 0);
        }
        return b.spent - a.spent;
      });

    const cappedItems = items.filter((item) => item.hasLimit);
    const totalAssignedLimits =
      Math.round(cappedItems.reduce((sum, item) => sum + (item.limit || 0), 0) * 100) / 100;
    const totalSpentInCapped =
      Math.round(cappedItems.reduce((sum, item) => sum + item.spent, 0) * 100) / 100;
    const overallCappedPct =
      totalAssignedLimits > 0
        ? (totalSpentInCapped / totalAssignedLimits) * 100
        : totalSpentInCapped > 0
        ? 100
        : 0;

    const overLimitCount = cappedItems.filter((i) => i.status === 'over').length;
    const nearLimitCount = cappedItems.filter((i) => i.status === 'warning').length;
    const onTrackCount = cappedItems.filter((i) => i.status === 'on-track').length;
    const unbudgetedActiveCount = items.filter((i) => !i.hasLimit && i.spent > 0).length;

    return {
      items: activeOrCapped,
      cappedItems,
      totalAssignedLimits,
      totalSpentInCapped,
      overallCappedPct,
      overLimitCount,
      nearLimitCount,
      onTrackCount,
      unbudgetedActiveCount,
    };
  }, [monthExpenses, budgetSettings.categoryBudgets]);

  const doughnutData = categoryBreakdown.map((item) => ({
    name: item.category,
    value: item.amount,
    color: CATEGORY_COLORS[item.category]?.bar || '#64748b',
    percentage: item.percentage,
    count: item.count,
  }));

  const activeCategoryData = hoveredCategory
    ? doughnutData.find((d) => d.name === hoveredCategory)
    : null;

  // Top Merchants in this month
  const merchantMap: Record<string, { total: number; count: number; category: string }> = {};
  for (const exp of monthExpenses) {
    if (!merchantMap[exp.merchant]) {
      merchantMap[exp.merchant] = { total: 0, count: 0, category: exp.category };
    }
    merchantMap[exp.merchant].total += exp.amount;
    merchantMap[exp.merchant].count += 1;
  }
  const topMerchants = Object.entries(merchantMap)
    .map(([merchant, data]) => ({ merchant, ...data }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  // Payment method breakdown
  const paymentMethodMap: Record<string, number> = {};
  for (const exp of monthExpenses) {
    paymentMethodMap[exp.paymentMethod] = (paymentMethodMap[exp.paymentMethod] || 0) + exp.amount;
  }
  const paymentMethodsList = Object.entries(paymentMethodMap)
    .map(([method, amount]) => ({
      method,
      amount,
      percentage: monthSummary.totalSpent > 0 ? (amount / monthSummary.totalSpent) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Savings Goals calculations with tag-based auto tracking
  const savingsGoals = budgetSettings.savingsGoals || [];
  const goalsWithSavings = savingsGoals.map((g) => ({
    goal: g,
    savings: calculateGoalSavings(g, expenses),
  }));
  const totalSaved = goalsWithSavings.reduce((sum, item) => sum + item.savings.totalAmount, 0);
  const totalTarget = savingsGoals.reduce((sum, g) => sum + g.targetAmount, 0);
  const overallPercentage = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;
  const totalRemaining = Math.max(0, totalTarget - totalSaved);
  const completedGoalsCount = goalsWithSavings.filter((item) => item.savings.isCompleted).length;

  const handleQuickAddGoalSavings = (goalId: string, amount: number) => {
    if (!onUpdateBudgetSettings) {
      onOpenBudgetModal('goals');
      return;
    }
    const updatedGoals = savingsGoals.map((g) => {
      if (g.id === goalId) {
        return { ...g, currentAmount: Math.max(0, g.currentAmount + amount) };
      }
      return g;
    });
    onUpdateBudgetSettings({
      ...budgetSettings,
      savingsGoals: updatedGoals,
    });
  };

  // Build Cumulative Pacing Curves
  const daysInMonth = monthSummary.daysInMonth;
  const budget = monthSummary.budget;
  const dailyPlannedRate = budget / daysInMonth;

  // Actual cumulative spend by day
  const dailySpendMap: Record<number, number> = {};
  for (const exp of monthExpenses) {
    const day = parseInt(exp.date.split('-')[2], 10);
    dailySpendMap[day] = (dailySpendMap[day] || 0) + exp.amount;
  }

  // Previous month cumulative spend by day
  const prevMonthExpenses = expenses.filter((e) => e.date.startsWith(prevYearMonth));
  const prevDailySpendMap: Record<number, number> = {};
  for (const exp of prevMonthExpenses) {
    const day = parseInt(exp.date.split('-')[2], 10);
    prevDailySpendMap[day] = (prevDailySpendMap[day] || 0) + exp.amount;
  }

  const pacingData: Array<{
    day: number;
    planned: number;
    actual: number | null;
    prev: number | null;
  }> = [];

  let cumActual = 0;
  let cumPrev = 0;
  const maxElapsedDay = monthSummary.daysElapsed;

  for (let d = 1; d <= daysInMonth; d++) {
    const planned = dailyPlannedRate * d;
    cumPrev += prevDailySpendMap[d] || 0;
    const prevVal = prevMonthExpenses.length > 0 ? cumPrev : null;

    let actualVal: number | null = null;
    if (d <= maxElapsedDay) {
      cumActual += dailySpendMap[d] || 0;
      actualVal = cumActual;
    }

    pacingData.push({
      day: d,
      planned,
      actual: actualVal,
      prev: prevVal,
    });
  }

  // Month-over-Month (MoM) Comparison Metrics & Category Shifts
  const momComparison = useMemo(() => {
    const currentTotal =
      Math.round(monthExpenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
    const prevTotal =
      Math.round(prevMonthExpenses.reduce((sum, e) => sum + e.amount, 0) * 100) / 100;
    const absoluteDelta = Math.round((currentTotal - prevTotal) * 100) / 100;

    const percentChange =
      prevTotal > 0 ? ((currentTotal - prevTotal) / prevTotal) * 100 : null;

    const direction: 'up' | 'down' | 'flat' | 'no-baseline' =
      prevTotal === 0 && currentTotal > 0
        ? 'no-baseline'
        : Math.abs(absoluteDelta) < 0.01
        ? 'flat'
        : absoluteDelta > 0
        ? 'up'
        : 'down';

    const currentTxCount = monthExpenses.length;
    const prevTxCount = prevMonthExpenses.length;
    const currentAvgTx = currentTxCount > 0 ? currentTotal / currentTxCount : 0;
    const prevAvgTx = prevTxCount > 0 ? prevTotal / prevTxCount : 0;

    // Same-period Month-to-Date pace comparison when viewing an active partial month
    const paceDays =
      monthSummary.daysElapsed > 0 && monthSummary.daysElapsed < daysInMonth
        ? monthSummary.daysElapsed
        : daysInMonth;
    const isPartialMonth = paceDays < daysInMonth;

    const mtdCurrent =
      Math.round(
        monthExpenses
          .filter((e) => parseInt(e.date.split('-')[2], 10) <= paceDays)
          .reduce((sum, e) => sum + e.amount, 0) * 100
      ) / 100;
    const mtdPrev =
      Math.round(
        prevMonthExpenses
          .filter((e) => parseInt(e.date.split('-')[2], 10) <= paceDays)
          .reduce((sum, e) => sum + e.amount, 0) * 100
      ) / 100;
    const mtdDelta = Math.round((mtdCurrent - mtdPrev) * 100) / 100;
    const mtdPercentChange = mtdPrev > 0 ? ((mtdCurrent - mtdPrev) / mtdPrev) * 100 : null;

    // Category-level shifts
    const curCatMap = new Map<ExpenseCategory, number>();
    const prevCatMap = new Map<ExpenseCategory, number>();
    monthExpenses.forEach((e) => {
      curCatMap.set(e.category, (curCatMap.get(e.category) || 0) + e.amount);
    });
    prevMonthExpenses.forEach((e) => {
      prevCatMap.set(e.category, (prevCatMap.get(e.category) || 0) + e.amount);
    });

    const categoryShifts = CATEGORIES.map((category) => {
      const currentAmount = Math.round((curCatMap.get(category) || 0) * 100) / 100;
      const prevAmount = Math.round((prevCatMap.get(category) || 0) * 100) / 100;
      const delta = Math.round((currentAmount - prevAmount) * 100) / 100;
      const pctChange = prevAmount > 0 ? ((currentAmount - prevAmount) / prevAmount) * 100 : null;
      const shortName =
        category === 'Dining & Drinks'
          ? 'Dining'
          : category === 'Health & Fitness'
          ? 'Health'
          : category === 'Transportation'
          ? 'Transit'
          : category === 'Subscriptions'
          ? 'Subs'
          : category === 'Miscellaneous'
          ? 'Misc'
          : category === 'Entertainment'
          ? 'Entertain'
          : category;

      return {
        category,
        shortName,
        color: CATEGORY_COLORS[category]?.bar || '#64748b',
        currentAmount,
        prevAmount,
        delta,
        pctChange,
      };
    })
      .filter((row) => row.currentAmount > 0 || row.prevAmount > 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    const chartData = [...categoryShifts]
      .sort((a, b) => Math.max(b.currentAmount, b.prevAmount) - Math.max(a.currentAmount, a.prevAmount))
      .slice(0, 7);

    const prevDaysInMonth = getDaysInMonth(prevYearMonth);
    const currentDailyAvg =
      monthSummary.daysElapsed > 0 ? currentTotal / monthSummary.daysElapsed : 0;
    const prevDailyAvg = prevDaysInMonth > 0 ? prevTotal / prevDaysInMonth : 0;

    return {
      currentLabel: formatMonthYear(selectedYearMonth),
      prevLabel: formatMonthYear(prevYearMonth),
      currentTotal,
      prevTotal,
      absoluteDelta,
      percentChange,
      direction,
      currentTxCount,
      prevTxCount,
      currentAvgTx,
      prevAvgTx,
      paceDays,
      isPartialMonth,
      mtdCurrent,
      mtdPrev,
      mtdDelta,
      mtdPercentChange,
      currentDailyAvg,
      prevDailyAvg,
      categoryShifts,
      chartData,
    };
  }, [
    monthExpenses,
    prevMonthExpenses,
    selectedYearMonth,
    prevYearMonth,
    monthSummary.daysElapsed,
    daysInMonth,
  ]);

  // SVG Chart Dimensions
  const svgWidth = 700;
  const svgHeight = 220;
  const paddingLeft = 60;
  const paddingRight = 30;
  const paddingTop = 25;
  const paddingBottom = 35;
  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;

  const maxChartValue = Math.max(
    budget * 1.15,
    monthSummary.projectedTotal * 1.1,
    cumActual * 1.1,
    cumPrev * 1.1,
    100
  );

  const getX = (day: number) => paddingLeft + ((day - 1) / (daysInMonth - 1)) * chartWidth;
  const getY = (val: number) => paddingTop + chartHeight - (val / maxChartValue) * chartHeight;

  // Build planned polyline points
  const plannedPoints = pacingData
    .map((p) => `${getX(p.day)},${getY(p.planned)}`)
    .join(' ');

  // Build prev month polyline points
  const prevPoints = pacingData
    .filter((p) => p.prev !== null)
    .map((p) => `${getX(p.day)},${getY(p.prev!)}`)
    .join(' ');

  // Build actual polyline points
  const actualPointsData = pacingData.filter((p) => p.actual !== null);
  const actualPoints = actualPointsData
    .map((p) => `${getX(p.day)},${getY(p.actual!)}`)
    .join(' ');

  // Area under actual curve
  let actualAreaPath = '';
  if (actualPointsData.length > 0) {
    const first = actualPointsData[0];
    const last = actualPointsData[actualPointsData.length - 1];
    actualAreaPath = `M ${getX(first.day)},${getY(first.actual!)} ` +
      actualPointsData.map((p) => `L ${getX(p.day)},${getY(p.actual!)}`).join(' ') +
      ` L ${getX(last.day)},${paddingTop + chartHeight} L ${getX(first.day)},${paddingTop + chartHeight} Z`;
  }

  return (
    <div className="space-y-6">
      {/* Month Navigation Control Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onSelectYearMonth(prevYearMonth)}
              className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded transition-colors flex items-center gap-1"
              title="Previous Month"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{formatMonthYear(prevYearMonth)}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectYearMonth(nextYearMonth)}
              className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded transition-colors flex items-center gap-1"
              title="Next Month"
            >
              <span className="hidden sm:inline">{formatMonthYear(nextYearMonth)}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              {formatMonthYear(selectedYearMonth)}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {monthExpenses.length} transactions recorded across {daysInMonth} days
            </p>
          </div>
        </div>

        {/* Quick Month Shortcuts */}
        <div className="flex items-center gap-2">
          {selectedYearMonth !== '2026-10' && (
            <button
              type="button"
              onClick={() => onSelectYearMonth('2026-10')}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-lg transition-colors whitespace-nowrap"
            >
              Jump to Current Month (Oct 2026)
            </button>
          )}

          {onOpenPdfExport && (
            <button
              type="button"
              onClick={() => onOpenPdfExport('monthly', selectedYearMonth)}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-2xs"
              title="Download Monthly Statement PDF"
            >
              <FileDown className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>Export Monthly PDF</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenBudgetModal('budget')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Adjust Budget Cap
          </button>
        </div>
      </div>

      {/* 4 Monthly KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Spend vs Budget */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Total Spent</span>
            <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
              {monthSummary.percentUsed.toFixed(1)}% of budget
            </span>
          </div>

          <div className="my-3">
            <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
              {formatCurrency(monthSummary.totalSpent, currency)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
              <span>Budget:</span>
              <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                {formatCurrency(monthSummary.budget, currency)}
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          <div>
            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  monthSummary.percentUsed > 100
                    ? 'bg-rose-500'
                    : monthSummary.percentUsed > 85
                    ? 'bg-amber-400'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, monthSummary.percentUsed)}%` }}
              />
            </div>
            <div className="flex justify-between items-center text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
              <span>{formatCurrency(0, currency)}</span>
              <span>{formatCurrency(monthSummary.budget, currency)}</span>
            </div>
          </div>
        </div>

        {/* KPI 2: Budget Remaining / Cushion */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Budget Remaining</span>
            {monthSummary.remaining >= 0 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            )}
          </div>

          <div className="my-3">
            <div
              className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums ${
                monthSummary.remaining >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(monthSummary.remaining, currency)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {monthSummary.remaining >= 0
                ? 'Under limit cushion available'
                : 'Deficit exceeding monthly cap'}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {monthSummary.daysElapsed < daysInMonth ? (
              <span>
                {(monthSummary.remaining / Math.max(1, daysInMonth - monthSummary.daysElapsed)).toFixed(2)}/day
                allowable for remaining {daysInMonth - monthSummary.daysElapsed} days
              </span>
            ) : (
              <span>Month fully concluded</span>
            )}
          </div>
        </div>

        {/* KPI 3: Projected EOM Spend */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Projected Month Total</span>
            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 text-[11px]">
              <Sparkles className="w-3 h-3" />
              <span>Run-Rate Model</span>
            </span>
          </div>

          <div className="my-3">
            <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
              {formatCurrency(eomProjection.predictedTotal, currency)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Historical pace: {formatCurrency(eomProjection.historicalDailyAverage, currency)}/day
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-mono tabular-nums">
            {eomProjection.predictedTotal <= eomProjection.budget ? (
              <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Under budget by{' '}
                {formatCurrency(eomProjection.budget - eomProjection.predictedTotal, currency)}
              </span>
            ) : (
              <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                Projected to exceed by{' '}
                {formatCurrency(eomProjection.predictedTotal - eomProjection.budget, currency)}
              </span>
            )}
          </div>
        </div>

        {/* KPI 4: Month-over-Month Delta */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">vs Previous Month</span>
            <span className="font-mono tabular-nums text-slate-500">
              {formatMonthYear(prevYearMonth).slice(0, 3)}
            </span>
          </div>

          <div className="my-3">
            {monthSummary.changePercentVsPrevMonth !== null ? (
              <>
                <div
                  className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums flex items-center gap-1 ${
                    monthSummary.changePercentVsPrevMonth <= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {monthSummary.changePercentVsPrevMonth <= 0 ? (
                    <TrendingDown className="w-6 h-6 stroke-[2.5]" />
                  ) : (
                    <TrendingUp className="w-6 h-6 stroke-[2.5]" />
                  )}
                  <span>
                    {Math.abs(monthSummary.changePercentVsPrevMonth).toFixed(1)}%
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {monthSummary.changePercentVsPrevMonth <= 0
                    ? 'Lower spending than last month'
                    : 'Higher spending than last month'}
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-400">
                  —
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  No prior month baseline
                </div>
              </>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Prev month total: {formatCurrency(monthSummary.previousMonthSpend, currency)}
          </div>
        </div>
      </div>

      {/* Month-over-Month Spending Comparison Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
              <ArrowLeftRight className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Month-over-Month Spending Comparison
                </h3>
                <span className="text-xs text-slate-400" aria-hidden="true">
                  &middot;
                </span>
                <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  {momComparison.currentLabel} vs {momComparison.prevLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Compare total expenditure, same-period pace, and category-level shifts against the previous month
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectYearMonth(prevYearMonth)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            Inspect {momComparison.prevLabel} &rarr;
          </button>
        </div>

        {/* 4-Column Comparison Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              {momComparison.currentLabel}
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {formatCurrency(momComparison.currentTotal, currency)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {momComparison.currentTxCount} {momComparison.currentTxCount === 1 ? 'tx' : 'txs'} &middot;{' '}
              {formatCurrency(momComparison.currentAvgTx, currency)} avg
            </span>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              {momComparison.prevLabel}
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {formatCurrency(momComparison.prevTotal, currency)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {momComparison.prevTxCount} {momComparison.prevTxCount === 1 ? 'tx' : 'txs'} &middot;{' '}
              {formatCurrency(momComparison.prevAvgTx, currency)} avg
            </span>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Net Spending Variance
            </span>
            <div className="flex items-center gap-1.5">
              {momComparison.direction === 'down' ? (
                <TrendingDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : momComparison.direction === 'up' ? (
                <TrendingUp className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : (
                <Minus className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span
                className={`text-xl font-bold font-mono tabular-nums ${
                  momComparison.direction === 'down'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : momComparison.direction === 'up'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {momComparison.percentChange !== null
                  ? `${momComparison.percentChange > 0 ? '+' : ''}${momComparison.percentChange.toFixed(1)}%`
                  : momComparison.direction === 'no-baseline'
                  ? 'New'
                  : '0.0%'}
              </span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {momComparison.direction === 'no-baseline'
                ? `No spend recorded in ${momComparison.prevLabel}`
                : `${momComparison.absoluteDelta > 0 ? '+' : momComparison.absoluteDelta < 0 ? '-' : ''}${formatCurrency(Math.abs(momComparison.absoluteDelta), currency)} (${
                    momComparison.direction === 'down'
                      ? 'less spent'
                      : momComparison.direction === 'up'
                      ? 'more spent'
                      : 'unchanged'
                  })`}
            </span>
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              {momComparison.isPartialMonth
                ? `Same-Day Pace (Days 1–${momComparison.paceDays})`
                : 'Daily Average Comparison'}
            </span>
            {momComparison.isPartialMonth ? (
              <>
                <span
                  className={`text-xl font-bold font-mono tabular-nums block ${
                    momComparison.mtdPercentChange === null
                      ? 'text-slate-950 dark:text-white'
                      : momComparison.mtdPercentChange <= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {momComparison.mtdPercentChange !== null
                    ? `${momComparison.mtdPercentChange > 0 ? '+' : ''}${momComparison.mtdPercentChange.toFixed(1)}%`
                    : formatCurrency(momComparison.mtdCurrent, currency)}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
                  {formatCurrency(momComparison.mtdCurrent, currency)} vs{' '}
                  {formatCurrency(momComparison.mtdPrev, currency)}
                </span>
              </>
            ) : (
              <>
                <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
                  {formatCurrency(momComparison.currentDailyAvg, currency)}
                  <span className="text-xs font-normal text-slate-500">/day</span>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
                  Prev avg: {formatCurrency(momComparison.prevDailyAvg, currency)}/day
                </span>
              </>
            )}
          </div>
        </div>

        {/* Grouped Bar Chart + Category Shift Breakdown */}
        {momComparison.categoryShifts.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-1">
            {/* Grouped Bar Chart */}
            <div className="lg:col-span-7 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Category Spend Comparison
                </span>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-600 inline-block" />
                    <span>{momComparison.prevLabel}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                    <span>{momComparison.currentLabel}</span>
                  </span>
                </div>
              </div>

              <div className="w-full h-56 select-none">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={momComparison.chartData}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    barGap={4}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={theme === 'light' ? '#e2e8f0' : '#1e293b'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortName"
                      stroke={theme === 'light' ? '#64748b' : '#94a3b8'}
                      fontSize={10}
                      tickLine={false}
                      axisLine={{ stroke: theme === 'light' ? '#cbd5e1' : '#334155' }}
                    />
                    <YAxis
                      stroke={theme === 'light' ? '#64748b' : '#94a3b8'}
                      fontSize={10}
                      tickLine={false}
                      axisLine={{ stroke: theme === 'light' ? '#cbd5e1' : '#334155' }}
                      tickFormatter={(val) => {
                        const sym = CURRENCY_SYMBOLS[currency] || '$';
                        return val >= 1000 ? `${sym}${(val / 1000).toFixed(1)}k` : `${sym}${val}`;
                      }}
                      width={52}
                    />
                    <RechartsTooltip
                      cursor={{
                        fill:
                          theme === 'light'
                            ? 'rgba(148,163,184,0.1)'
                            : 'rgba(148,163,184,0.08)',
                      }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const row = payload[0]?.payload;
                          if (!row) return null;
                          return (
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 rounded-xl shadow-xl text-xs font-mono space-y-1.5 min-w-[200px]">
                              <div className="font-sans font-bold text-slate-900 dark:text-white pb-1 border-b border-slate-100 dark:border-slate-800">
                                {row.category}
                              </div>
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-sans text-slate-500">
                                  {momComparison.prevLabel}:
                                </span>
                                <span className="tabular-nums text-slate-700 dark:text-slate-300">
                                  {formatCurrency(row.prevAmount, currency)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-sans text-slate-500">
                                  {momComparison.currentLabel}:
                                </span>
                                <span className="font-bold tabular-nums text-slate-950 dark:text-white">
                                  {formatCurrency(row.currentAmount, currency)}
                                </span>
                              </div>
                              <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                                <span className="font-sans text-slate-500">Delta:</span>
                                <span
                                  className={`font-bold tabular-nums ${
                                    row.delta <= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {row.delta > 0 ? '+' : row.delta < 0 ? '-' : ''}
                                  {formatCurrency(Math.abs(row.delta), currency)}
                                  {row.pctChange !== null
                                    ? ` (${row.pctChange > 0 ? '+' : ''}${row.pctChange.toFixed(1)}%)`
                                    : ''}
                                </span>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar
                      dataKey="prevAmount"
                      name={momComparison.prevLabel}
                      fill={theme === 'light' ? '#94a3b8' : '#475569'}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="currentAmount"
                      name={momComparison.currentLabel}
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Delta List */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Biggest Category Shifts
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'up', label: 'Higher' },
                      { id: 'down', label: 'Lower' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMomShiftFilter(f.id)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors ${
                        momShiftFilter === f.id
                          ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const filteredShifts = momComparison.categoryShifts
                  .filter((item) => {
                    if (momShiftFilter === 'up') return item.delta > 0.01;
                    if (momShiftFilter === 'down') return item.delta < -0.01;
                    return true;
                  })
                  .slice(0, 5);

                if (filteredShifts.length === 0) {
                  return (
                    <div className="p-6 text-center border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/60 dark:bg-slate-950/40 text-xs text-slate-500">
                      No categories with {momShiftFilter === 'up' ? 'increased' : 'decreased'} spending this month.
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/60 dark:bg-slate-950/40 overflow-hidden">
                    {filteredShifts.map((item) => (
                      <div
                        key={item.category}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {item.category}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5 pl-4">
                            {formatCurrency(item.prevAmount, currency)} &rarr;{' '}
                            {formatCurrency(item.currentAmount, currency)}
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0">
                          <span
                            className={`font-bold inline-flex items-center gap-1 ${
                              item.delta <= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.delta > 0 ? (
                              <TrendingUp className="w-3 h-3 shrink-0" />
                            ) : item.delta < 0 ? (
                              <TrendingDown className="w-3 h-3 shrink-0" />
                            ) : null}
                            <span>
                              {item.delta > 0 ? '+' : item.delta < 0 ? '-' : ''}
                              {formatCurrency(Math.abs(item.delta), currency)}
                            </span>
                          </span>
                          <div className="text-[10px] text-slate-500">
                            {item.pctChange !== null
                              ? `${item.pctChange > 0 ? '+' : ''}${item.pctChange.toFixed(1)}%`
                              : 'New'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        ) : (
          <div className="p-6 text-center bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
            No category transactions recorded across {momComparison.currentLabel} or{' '}
            {momComparison.prevLabel} to compare yet.
          </div>
        )}
      </div>

      {/* End-of-Month Predictive Run-Rate Forecast Intelligence Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
              <Sparkles className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  End-of-Month Predictive Run-Rate Forecast
                </h3>
                <span
                  className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded-full border ${
                    eomProjection.status === 'on-track'
                      ? 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                      : eomProjection.status === 'near-limit'
                      ? 'bg-amber-50 dark:bg-amber-950/80 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800'
                      : 'bg-rose-50 dark:bg-rose-950/80 text-rose-700 dark:text-rose-400 border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {eomProjection.status === 'on-track'
                    ? '● ON TRACK'
                    : eomProjection.status === 'near-limit'
                    ? '▲ NEAR BUDGET LIMIT'
                    : '✕ PROJECTED OVERRUN'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Statistical projection based on historical daily average run-rate, weekend/weekday velocity, and remaining runway
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs">
            <span className="text-slate-500">Runway:</span>
            <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-semibold tabular-nums">
              {eomProjection.daysRemaining} days remaining ({eomProjection.daysElapsed} elapsed)
            </span>
          </div>
        </div>

        {/* 4 Run-Rate Metrics Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Predicted Total */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Predicted Month-End Spend
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
              {formatCurrency(eomProjection.predictedTotal, currency)}
            </div>
            <div className="text-[11px] mt-1 font-mono tabular-nums">
              {eomProjection.varianceVsBudget <= 0 ? (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  -{formatCurrency(Math.abs(eomProjection.varianceVsBudget), currency)} under budget cap
                </span>
              ) : (
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  +{formatCurrency(eomProjection.varianceVsBudget, currency)} (+{eomProjection.variancePercent.toFixed(1)}%) over cap
                </span>
              )}
            </div>
          </div>

          {/* Card 2: Historical Run-Rate */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Historical Daily Average Pace
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
              {formatCurrency(eomProjection.historicalDailyAverage, currency)}
              <span className="text-xs text-slate-500 font-normal">/day</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              7-Day Velocity: {formatCurrency(eomProjection.recent7DayRunRate, currency)}/day
            </div>
          </div>

          {/* Card 3: Weekday vs Weekend Pace */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Weekday vs Weekend Run-Rate
            </span>
            <div className="flex items-baseline justify-between text-xs font-mono font-bold text-slate-950 dark:text-white pt-1.5">
              <span>Wkday: {formatCurrency(eomProjection.weekdayRunRate, currency)}</span>
              <span className="text-indigo-600 dark:text-indigo-400">Wkend: {formatCurrency(eomProjection.weekendRunRate, currency)}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
              Model adjusts remaining calendar days
            </div>
          </div>

          {/* Card 4: Allowable Daily Ceiling */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
              Allowable Daily Run-Rate
            </span>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrency(eomProjection.dailyAllowableToStayOnBudget, currency)}
              <span className="text-xs text-slate-500 font-normal">/day</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
              Maximum allowable to finish within limit
            </div>
          </div>
        </div>

        {/* Trajectory Range & Confidence Corridor */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1 font-mono tabular-nums">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Spend Trajectory & Confidence Corridor
            </span>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span>Low: <strong className="text-slate-700 dark:text-slate-300">{formatCurrency(eomProjection.confidenceBand.conservative, currency)}</strong></span>
              <span>Expected: <strong className="text-emerald-600 dark:text-emerald-400">{formatCurrency(eomProjection.confidenceBand.projected, currency)}</strong></span>
              <span>High: <strong className="text-slate-700 dark:text-slate-300">{formatCurrency(eomProjection.confidenceBand.high, currency)}</strong></span>
            </div>
          </div>

          {/* Visual Range Indicator Bar */}
          <div className="relative w-full h-4 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            {/* Current Spend */}
            <div
              className="absolute left-0 top-0 bottom-0 bg-emerald-500 rounded-l-full"
              style={{
                width: `${Math.min(100, (eomProjection.currentSpend / Math.max(eomProjection.budget, eomProjection.confidenceBand.high, 1)) * 100)}%`,
              }}
            />
            {/* Projected Remaining Span */}
            <div
              className="absolute top-0 bottom-0 bg-emerald-400/40 dark:bg-emerald-500/30"
              style={{
                left: `${Math.min(100, (eomProjection.currentSpend / Math.max(eomProjection.budget, eomProjection.confidenceBand.high, 1)) * 100)}%`,
                width: `${Math.min(
                  100 - (eomProjection.currentSpend / Math.max(eomProjection.budget, eomProjection.confidenceBand.high, 1)) * 100,
                  (eomProjection.remainingProjectedSpend / Math.max(eomProjection.budget, eomProjection.confidenceBand.high, 1)) * 100
                )}%`,
              }}
            />
          </div>

          <div className="flex justify-between items-center text-[10px] font-mono tabular-nums text-slate-500">
            <span>Spent to Date: {formatCurrency(eomProjection.currentSpend, currency)}</span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Budget Cap: {formatCurrency(eomProjection.budget, currency)}
            </span>
          </div>
        </div>

        {/* Executive Actionable Insight Message */}
        <div
          className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs leading-relaxed ${
            eomProjection.status === 'on-track'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-200'
              : eomProjection.status === 'near-limit'
              ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
              : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/80 text-rose-900 dark:text-rose-200'
          }`}
        >
          <Activity className="w-4 h-4 shrink-0 mt-0.5 text-current opacity-80" />
          <div className="flex-1">
            <span className="font-bold mr-1">Run-Rate Forecast:</span>
            <span>{eomProjection.insightMessage}</span>
          </div>
        </div>

        {/* Category Projections Strip */}
        {eomProjection.categoryProjections.length > 0 && (
          <div className="pt-1">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Top Category Projected Trajectories
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                Projected vs Monthly Caps
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
              {eomProjection.categoryProjections.slice(0, 4).map((cp) => (
                <div
                  key={cp.category}
                  className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {cp.category}
                    </span>
                    {cp.budgetLimit ? (
                      <span
                        className={`text-[10px] font-mono font-bold ${
                          cp.isOverLimit ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {cp.isOverLimit ? `+${formatCurrency(cp.varianceVsLimit, currency)}` : 'Under'}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-baseline justify-between mt-1 font-mono text-[11px] tabular-nums">
                    <span className="text-slate-900 dark:text-white font-bold">
                      {formatCurrency(cp.projectedTotal, currency)}
                    </span>
                    {cp.budgetLimit ? (
                      <span className="text-slate-500 text-[10px]">
                        Cap: {formatCurrency(cp.budgetLimit, currency)}
                      </span>
                    ) : (
                      <span className="text-slate-400 text-[10px]">No cap</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Cumulative Budget Pacing Curve Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Cumulative Spend Pacing vs Budget Line
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare your actual trajectory against the planned linear budget pace
            </p>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <span className="w-4 h-0.5 bg-emerald-500"></span>
              <span>Actual Spend</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span className="w-4 h-0.5 border-t border-dashed border-slate-400 dark:border-slate-500"></span>
              <span>Planned Pace</span>
            </div>
            {monthSummary.previousMonthSpend > 0 && (
              <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                <span className="w-4 h-0.5 border-t border-dotted border-indigo-500"></span>
                <span>Last Month</span>
              </div>
            )}
          </div>
        </div>

        {/* Hover Readout Box */}
        <div className="h-6 mt-2 flex items-center text-xs font-mono tabular-nums">
          {hoveredDayPoint ? (
            <div className="text-slate-700 dark:text-slate-300 flex items-center gap-3">
              <span className="text-slate-900 dark:text-white font-semibold">Day {hoveredDayPoint.day}:</span>
              {hoveredDayPoint.actual !== null && (
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                  Actual: {formatCurrency(hoveredDayPoint.actual, currency)}
                </span>
              )}
              <span className="text-slate-500 dark:text-slate-400">
                Planned: {formatCurrency(hoveredDayPoint.planned, currency)}
              </span>
              {hoveredDayPoint.prev !== null && (
                <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                  Last Mo: {formatCurrency(hoveredDayPoint.prev, currency)}
                </span>
              )}
            </div>
          ) : (
            <span className="text-slate-500 text-xs">
              Hover along curve to compare cumulative pacing day by day
            </span>
          )}
        </div>

        {/* SVG Curve Display */}
        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[600px] h-auto select-none overflow-visible"
          >
            {/* Grid Lines & Y-Axis Labels */}
            {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
              const val = maxChartValue * pct;
              const y = getY(val);
              return (
                <g key={`grid-${pct}`}>
                  <line
                    x1={paddingLeft}
                    y1={y}
                    x2={svgWidth - paddingRight}
                    y2={y}
                    stroke={theme === 'light' ? '#e2e8f0' : '#1e293b'}
                    strokeWidth="1"
                  />
                  <text
                    x={paddingLeft - 8}
                    y={y + 4}
                    fill={theme === 'light' ? '#64748b' : '#64748b'}
                    fontSize="10"
                    textAnchor="end"
                    fontFamily="monospace"
                  >
                    {formatCurrency(val, currency)}
                  </text>
                </g>
              );
            })}

            {/* Area Under Actual Spend */}
            {actualAreaPath && (
              <path
                d={actualAreaPath}
                fill="url(#actualGradient)"
                opacity={theme === 'light' ? '0.2' : '0.3'}
              />
            )}

            <defs>
              <linearGradient id="actualGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Planned Straight Pace Line (Dashed) */}
            <polyline
              points={plannedPoints}
              fill="none"
              stroke={theme === 'light' ? '#94a3b8' : '#64748b'}
              strokeWidth="2"
              strokeDasharray="4 4"
            />

            {/* Previous Month Curve (Dotted Indigo) */}
            {prevPoints && (
              <polyline
                points={prevPoints}
                fill="none"
                stroke="#6366f1"
                strokeWidth="1.5"
                strokeDasharray="2 3"
                opacity="0.8"
              />
            )}

            {/* Actual Spend Polyline (Bold Emerald) */}
            {actualPoints && (
              <polyline
                points={actualPoints}
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Interactive Points on actual curve */}
            {pacingData.map((p) => {
              const isHovered = hoveredDayPoint?.day === p.day;
              return (
                <g key={`point-${p.day}`}>
                  <rect
                    x={getX(p.day) - (chartWidth / daysInMonth) / 2}
                    y={paddingTop}
                    width={chartWidth / daysInMonth}
                    height={chartHeight}
                    fill="transparent"
                    onMouseEnter={() => setHoveredDayPoint(p)}
                    onMouseLeave={() => setHoveredDayPoint(null)}
                    className="cursor-pointer"
                  />

                  {p.actual !== null && (
                    <circle
                      cx={getX(p.day)}
                      cy={getY(p.actual)}
                      r={isHovered ? 5 : 2.5}
                      fill={isHovered ? '#10b981' : '#10b981'}
                      stroke={theme === 'light' ? '#ffffff' : '#0f172a'}
                      strokeWidth="2"
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}

            {/* X-Axis Tick Labels */}
            {[1, 5, 10, 15, 20, 25, daysInMonth].map((d) => (
              <text
                key={`lbl-x-${d}`}
                x={getX(d)}
                y={paddingTop + chartHeight + 20}
                fill="#64748b"
                fontSize="10"
                textAnchor="middle"
                fontFamily="monospace"
              >
                Day {d}
              </text>
            ))}
          </svg>
        </div>
      </div>

      {/* Long-Term Savings Goals & Progress Section */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
              <Target className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Long-Term Savings Goals & Progress
                </h3>
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                  {savingsGoals.length} {savingsGoals.length === 1 ? 'Goal' : 'Goals'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Track long-term capital milestones, category links, and dedicated reserve targets
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenBudgetModal('goals')}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Define New Goal</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenBudgetModal('goals')}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-lg transition-colors whitespace-nowrap"
            >
              Manage in Budget
            </button>
          </div>
        </div>

        {/* Aggregated Goals Metric Strip */}
        <div className="mt-4 p-4 bg-slate-50 dark:bg-slate-950/50 border border-slate-100 dark:border-slate-800/80 rounded-xl space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">
                Total Saved
              </span>
              <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrency(totalSaved, currency)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">
                Aggregated Target
              </span>
              <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(totalTarget, currency)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">
                Remaining to Fund
              </span>
              <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {formatCurrency(totalRemaining, currency)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">
                Goals Completed
              </span>
              <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {completedGoalsCount} <span className="text-xs text-slate-500 font-normal">of {savingsGoals.length}</span>
              </span>
            </div>
          </div>

          {/* Aggregated Progress Bar */}
          <div>
            <div className="flex justify-between items-center text-xs mb-1 font-mono tabular-nums">
              <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                Portfolio Funding Progress
              </span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 text-xs">
                {overallPercentage.toFixed(1)}% funded
              </span>
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, overallPercentage)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Goals Grid Cards */}
        {savingsGoals.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-5">
            {savingsGoals.map((goal) => {
              const savings = calculateGoalSavings(goal, expenses);
              const isAchieved = savings.isCompleted;
              const remaining = Math.max(0, goal.targetAmount - savings.totalAmount);
              const catColors = CATEGORY_COLORS[goal.category];
              const activeTag = goal.tag || goal.name;
              const linkedRule = goal.recurringRuleId
                ? recurringRules.find((r) => r.id === goal.recurringRuleId)
                : undefined;

              // Calculate this month's spending in this category to show connection
              const monthSpendInCat = monthExpenses
                .filter((e) => e.category === goal.category)
                .reduce((s, e) => s + e.amount, 0);
              const catCap = budgetSettings.categoryBudgets[goal.category];

              return (
                <div
                  key={goal.id}
                  className="bg-slate-50/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col justify-between space-y-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors shadow-2xs"
                >
                  {/* Top Bar of Card */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-950 dark:text-white truncate">
                            {goal.name}
                          </h4>
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                            <Tag className="w-2.5 h-2.5" />
                            #{activeTag}
                          </span>
                        </div>
                        {goal.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {goal.notes}
                          </p>
                        )}
                      </div>

                      {/* Category Badge */}
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${catColors?.bg || 'bg-slate-100'} ${catColors?.text || 'text-slate-700'} ${catColors?.border || 'border-slate-300'}`}
                      >
                        {goal.category}
                      </span>
                    </div>

                    {/* Deadline & Linked Recurring Rule Meta */}
                    {(goal.targetDate || linkedRule) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] font-mono">
                        {goal.targetDate && (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            Deadline: {goal.targetDate}
                          </span>
                        )}
                        {linkedRule && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                            <Repeat className="w-3 h-3" />
                            {linkedRule.merchant} · {formatCurrency(linkedRule.amount, currency)}/{linkedRule.frequency}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Amounts & Visual Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between font-mono tabular-nums text-xs">
                      <div>
                        <span className="text-base sm:text-lg font-bold text-slate-950 dark:text-white">
                          {formatCurrency(savings.totalAmount, currency)}
                        </span>
                        <span className="text-slate-500 text-[11px] ml-1">
                          / {formatCurrency(goal.targetAmount, currency)}
                        </span>
                      </div>

                      <span
                        className={`text-xs font-bold ${
                          isAchieved
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {savings.percentage.toFixed(1)}%
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, savings.percentage)}%`,
                          backgroundColor: catColors?.bar || '#10b981',
                        }}
                      />
                    </div>

                    {/* Breakdown & Remaining / Achieved Status */}
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 space-y-0.5 pt-0.5">
                      <div className="flex items-center justify-between">
                        {isAchieved ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <Check className="w-3 h-3 stroke-[2.5]" />
                            Goal Target Reached!
                          </span>
                        ) : (
                          <span>{formatCurrency(remaining, currency)} remaining</span>
                        )}
                        <span>
                          {catCap
                            ? `Mo. Cap: ${formatCurrency(catCap, currency)}`
                            : 'No category cap'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center justify-between">
                        <span>
                          {savings.matchingExpenses.length} tagged txs ({formatCurrency(savings.taggedAmount, currency)})
                        </span>
                        {savings.baseAmount > 0 && (
                          <span>Base: {formatCurrency(savings.baseAmount, currency)}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Category Context & Quick Deposit */}
                  <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                    <div className="text-[10px] text-slate-500 truncate min-w-0">
                      Spent this mo:{' '}
                      <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                        {formatCurrency(monthSpendInCat, currency)}
                      </span>
                      {goal.linkedToBudget !== false && (goal.monthlyContribution || 0) > 0 && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono ml-1.5">
                          · {formatCurrency(goal.monthlyContribution || 0, currency)}/mo linked
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleQuickAddGoalSavings(goal.id, 50)}
                        title={`Quick add +${CURRENCY_SYMBOLS[currency] || '$'}50 to ${goal.name}`}
                        className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                      >
                        +{CURRENCY_SYMBOLS[currency] || '$'}50
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAddGoalSavings(goal.id, 100)}
                        title={`Quick add +${CURRENCY_SYMBOLS[currency] || '$'}100 to ${goal.name}`}
                        className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                      >
                        +{CURRENCY_SYMBOLS[currency] || '$'}100
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-8 mt-4 text-center bg-slate-50 dark:bg-slate-950/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
            <PiggyBank className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              No long-term savings goals active
            </p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto">
              Define target amounts and link them to categories like Travel, Housing, or Shopping to track progress.
            </p>
            <button
              type="button"
              onClick={() => onOpenBudgetModal('goals')}
              className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Savings Goal</span>
            </button>
          </div>
        )}
      </div>

      {/* Category Monthly Budget Limits & Progress Section */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
              <Layers className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Category Budget Limits &amp; Progress
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {formatMonthYear(selectedYearMonth)} spending tracked against each category&apos;s monthly limit
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCategoryLimitFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  categoryLimitFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                All Active ({categoryLimitProgress.items.length})
              </button>
              <button
                type="button"
                onClick={() => setCategoryLimitFilter('capped')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  categoryLimitFilter === 'capped'
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                With Limits ({categoryLimitProgress.cappedItems.length})
              </button>
              <button
                type="button"
                onClick={() => setCategoryLimitFilter('attention')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  categoryLimitFilter === 'attention'
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Near / Over ({categoryLimitProgress.overLimitCount + categoryLimitProgress.nearLimitCount})
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenBudgetModal('budget')}
              className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Edit Category Limits</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Capped Categories
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {categoryLimitProgress.cappedItems.length}
              <span className="text-xs font-normal text-slate-500 ml-1">/ {CATEGORIES.length}</span>
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              {categoryLimitProgress.unbudgetedActiveCount} active without limit
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Combined Cap Utilization
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {categoryLimitProgress.cappedItems.length > 0
                ? `${categoryLimitProgress.overallCappedPct.toFixed(1)}%`
                : '—'}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {formatCurrency(categoryLimitProgress.totalSpentInCapped, currency)} of{' '}
              {formatCurrency(categoryLimitProgress.totalAssignedLimits, currency)}
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              On Track (&lt;75%)
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 block">
              {categoryLimitProgress.onTrackCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Within assigned limits
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Needs Attention
            </span>
            <span
              className={`text-xl font-bold font-mono tabular-nums block ${
                categoryLimitProgress.overLimitCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : categoryLimitProgress.nearLimitCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-950 dark:text-white'
              }`}
            >
              {categoryLimitProgress.overLimitCount + categoryLimitProgress.nearLimitCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              {categoryLimitProgress.overLimitCount} over limit &middot;{' '}
              {categoryLimitProgress.nearLimitCount} approaching
            </span>
          </div>
        </div>

        {/* Category Limit Progress Grid */}
        {(() => {
          const filteredCategoryItems = categoryLimitProgress.items.filter((item) => {
            if (categoryLimitFilter === 'capped') return item.hasLimit;
            if (categoryLimitFilter === 'attention') {
              return item.status === 'over' || item.status === 'warning';
            }
            return true;
          });

          if (filteredCategoryItems.length === 0) {
            return (
              <div className="p-6 text-center bg-slate-50 dark:bg-slate-950/40 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                {categoryLimitFilter === 'attention' && categoryLimitProgress.cappedItems.length > 0 ? (
                  <>
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      All capped categories are under 75% of their limits
                    </p>
                    <p className="text-[11px] text-slate-500">
                      No categories are approaching or exceeding their monthly limits in{' '}
                      {formatMonthYear(selectedYearMonth)}.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {categoryLimitFilter === 'capped'
                        ? 'No category monthly limits configured yet'
                        : `No category spending recorded for ${formatMonthYear(selectedYearMonth)}`}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenBudgetModal('budget')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors"
                    >
                      Configure Category Limits
                    </button>
                  </>
                )}
              </div>
            );
          }

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredCategoryItems.map((item) => {
                const pct = item.percentage ?? 0;
                const barWidth = item.spent === 0 ? 0 : Math.min(100, Math.max(2, pct));
                const barColorClass =
                  item.status === 'over'
                    ? 'bg-rose-500'
                    : item.status === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';

                return (
                  <div
                    key={item.category}
                    className="p-4 bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {item.category}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                          &middot; {item.txCount} {item.txCount === 1 ? 'tx' : 'txs'}
                        </span>
                      </div>

                      {item.status === 'over' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Over Limit</span>
                        </span>
                      )}
                      {item.status === 'warning' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Approaching Limit</span>
                        </span>
                      )}
                      {item.status === 'on-track' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>On Track</span>
                        </span>
                      )}
                      {item.status === 'unbudgeted' && (
                        <button
                          type="button"
                          onClick={() => onOpenBudgetModal('budget')}
                          className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                        >
                          + Set Limit
                        </button>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
                      <div>
                        <span className="font-bold text-slate-950 dark:text-white">
                          {formatCurrency(item.spent, currency)}
                        </span>
                        {item.hasLimit && item.limit !== null ? (
                          <span className="text-slate-500 dark:text-slate-400">
                            {' '}
                            / {formatCurrency(item.limit, currency)} limit
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 font-sans text-[11px]">
                            {' '}
                            spent &middot; no limit assigned
                          </span>
                        )}
                      </div>

                      {item.hasLimit && item.percentage !== null && (
                        <span
                          className={`font-bold ${
                            item.status === 'over'
                              ? 'text-rose-600 dark:text-rose-400'
                              : item.status === 'warning'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {item.percentage.toFixed(1)}%
                        </span>
                      )}
                    </div>

                    {item.hasLimit && item.limit !== null ? (
                      <div className="space-y-1">
                        <div
                          className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"
                          role="progressbar"
                          aria-label={`${item.category} monthly budget progress`}
                          aria-valuenow={Math.round(pct)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400 font-sans">
                            {item.status === 'over'
                              ? 'Exceeded monthly limit'
                              : item.status === 'warning'
                              ? 'High utilization'
                              : 'Budget headroom'}
                          </span>
                          <span
                            className={
                              item.status === 'over'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            {item.remaining !== null && item.remaining >= 0
                              ? `${formatCurrency(item.remaining, currency)} remaining`
                              : `${formatCurrency(Math.abs(item.remaining || 0), currency)} over`}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-1.5 bg-slate-200/70 dark:bg-slate-800/70 rounded-full overflow-hidden" />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Two Column Section: Category Distribution & Top Merchants */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Spending Breakdown */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Category Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Spending allocation and category budget caps
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenBudgetModal('budget')}
              className="text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 font-semibold"
            >
              Set Category Caps
            </button>
          </div>

          {categoryBreakdown.length > 0 ? (
            <div className="mt-4 space-y-6">
              {/* Recharts Doughnut Chart Visualizer */}
              <div className="relative flex flex-col items-center justify-center p-3 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/80 rounded-xl">
                <div className="w-full h-56 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <RechartsPieChart>
                      <RechartsTooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-lg shadow-xl text-xs font-mono">
                                <div className="text-slate-950 dark:text-white font-bold">{data.name}</div>
                                <div className="text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                                  {formatCurrency(data.value, currency)} ({data.percentage.toFixed(1)}%)
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 text-[11px] mt-0.5">
                                  {data.count} {data.count === 1 ? 'transaction' : 'transactions'}
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Pie
                        data={doughnutData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={88}
                        paddingAngle={3}
                        dataKey="value"
                        onMouseEnter={(_, index) =>
                          setHoveredCategory(doughnutData[index]?.name || null)
                        }
                        onMouseLeave={() => setHoveredCategory(null)}
                      >
                        {doughnutData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={entry.color}
                            stroke={hoveredCategory === entry.name ? '#10b981' : theme === 'light' ? '#ffffff' : '#0f172a'}
                            strokeWidth={hoveredCategory === entry.name ? 2 : 1}
                            className="transition-all cursor-pointer"
                          />
                        ))}
                      </Pie>
                    </RechartsPieChart>
                  </ResponsiveContainer>

                  {/* Centered Readout inside Doughnut */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate max-w-[120px]">
                      {activeCategoryData ? activeCategoryData.name : 'Total Month'}
                    </span>
                    <span className="text-base font-bold font-mono tabular-nums text-slate-950 dark:text-white truncate max-w-[130px]">
                      {activeCategoryData
                        ? formatCurrency(activeCategoryData.value, currency)
                        : formatCurrency(monthSummary.totalSpent, currency)}
                    </span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-medium">
                      {activeCategoryData
                        ? `${activeCategoryData.percentage.toFixed(1)}% of spend`
                        : `${categoryBreakdown.length} categories`}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 font-mono text-center pb-1">
                  Hover or tap segments to inspect category proportion
                </div>
              </div>

              {/* Category Breakdown Progress Bars & Spending Caps */}
              <div className="space-y-4 max-h-64 overflow-y-auto pr-1">
                {categoryBreakdown.map((item) => {
                  const colors = CATEGORY_COLORS[item.category];
                  const hasBudget = item.budgetLimit && item.budgetLimit > 0;
                  const percentOfCatBudget = hasBudget
                    ? (item.amount / item.budgetLimit!) * 100
                    : null;
                  const isHovered = hoveredCategory === item.category;

                  return (
                    <div
                      key={item.category}
                      onMouseEnter={() => setHoveredCategory(item.category)}
                      onMouseLeave={() => setHoveredCategory(null)}
                      className={`space-y-1.5 p-1 rounded-lg transition-colors ${
                        isHovered ? 'bg-slate-100 dark:bg-slate-800/40' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: colors?.bar || '#94a3b8' }}
                          />
                          <span className={`font-semibold ${isHovered ? 'text-slate-950 dark:text-white' : 'text-slate-800 dark:text-slate-200'}`}>
                            {item.category}
                          </span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            ({item.count})
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {item.percentage.toFixed(1)}%
                          </span>
                          <span className="font-bold font-mono tabular-nums text-slate-950 dark:text-white">
                            {formatCurrency(item.amount, currency)}
                          </span>
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${item.percentage}%`,
                            backgroundColor: colors?.bar || '#94a3b8',
                          }}
                        />
                      </div>

                      {/* Category Budget Status if specified */}
                      {hasBudget && percentOfCatBudget !== null && (
                        <div className="flex justify-between items-center text-[11px] text-slate-500 font-mono tabular-nums">
                          <span>Cap: {formatCurrency(item.budgetLimit!, currency)}</span>
                          <span
                            className={
                              percentOfCatBudget > 100
                                ? 'text-rose-600 dark:text-rose-400 font-medium'
                                : percentOfCatBudget > 85
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {percentOfCatBudget.toFixed(0)}% used
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              No transactions logged for this month.
            </div>
          )}
        </div>

        {/* Top Merchants & Payment Method Share */}
        <div className="space-y-6">
          {/* Top Merchants */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-100 dark:border-slate-800">
              Top Merchants This Month
            </h3>

            {topMerchants.length > 0 ? (
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
                {topMerchants.map((item, idx) => (
                  <div
                    key={item.merchant}
                    className="py-2.5 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-slate-400 dark:text-slate-500 font-mono text-[11px] w-4 shrink-0">
                        0{idx + 1}.
                      </span>
                      <div className="min-w-0 truncate">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {item.merchant}
                        </div>
                        <div className="text-slate-500 text-[11px] truncate">
                          {item.category} · {item.count} {item.count === 1 ? 'order' : 'orders'}
                        </div>
                      </div>
                    </div>

                    <div className="font-bold font-mono tabular-nums text-slate-950 dark:text-white shrink-0 ml-3">
                      {formatCurrency(item.total, currency)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">
                No merchant data for this month.
              </div>
            )}
          </div>

          {/* Payment Method Distribution */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-100 dark:border-slate-800">
              Payment Method Breakdown
            </h3>

            <div className="mt-3 space-y-2.5">
              {paymentMethodsList.map((p) => (
                <div key={p.method} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 font-semibold">{p.method}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white font-medium">
                      {formatCurrency(p.amount, currency)}{' '}
                      <span className="text-slate-500">({p.percentage.toFixed(0)}%)</span>
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full transition-all"
                      style={{ width: `${p.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Spending by Custom Label / Tag */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs">
            <h3 className="text-base font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-100 dark:border-slate-800">
              Spending by Custom Tag / Label
            </h3>

            {(() => {
              const tagMap: Record<string, { total: number; count: number }> = {};
              for (const exp of monthExpenses) {
                if (exp.tags && exp.tags.length > 0) {
                  for (const t of exp.tags) {
                    if (!tagMap[t]) tagMap[t] = { total: 0, count: 0 };
                    tagMap[t].total += exp.amount;
                    tagMap[t].count += 1;
                  }
                }
              }
              const tagList = Object.entries(tagMap)
                .map(([tag, data]) => ({
                  tag,
                  amount: data.total,
                  count: data.count,
                  percentage: monthSummary.totalSpent > 0 ? (data.total / monthSummary.totalSpent) * 100 : 0,
                }))
                .sort((a, b) => b.amount - a.amount);

              if (tagList.length === 0) {
                return (
                  <div className="py-6 text-center text-xs text-slate-500">
                    No tagged transactions this month. Add tags like #Work or #Personal to track custom groupings.
                  </div>
                );
              }

              return (
                <div className="mt-3 space-y-2.5">
                  {tagList.map((t) => (
                    <div key={t.tag} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold font-mono">
                          #{t.tag}{' '}
                          <span className="text-slate-500 font-normal">
                            ({t.count} {t.count === 1 ? 'item' : 'items'})
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-950 dark:text-white font-medium">
                          {formatCurrency(t.amount, currency)}{' '}
                          <span className="text-slate-500">({t.percentage.toFixed(0)}%)</span>
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full rounded-full transition-all"
                          style={{ width: `${t.percentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
