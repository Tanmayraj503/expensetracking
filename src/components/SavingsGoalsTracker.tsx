import React, { useMemo, useState } from 'react';
import {
  Target,
  Plus,
  PiggyBank,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  Trash2,
  X,
  Check,
  Repeat,
  ChevronDown,
  ChevronUp,
  Search,
  Wallet,
  Flag,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  BudgetSettings,
  Expense,
  ExpenseCategory,
  GoalAllocation,
  PaymentMethod,
  RecurrenceFrequency,
  RecurringRule,
  SavingsGoal,
} from '../types';
import { CATEGORIES, CATEGORY_COLORS, PAYMENT_METHODS } from '../data/sampleExpenses';
import {
  calculateGoalBudgetMetrics,
  calculateGoalSavings,
  CURRENCY_SYMBOLS,
  formatCurrency,
  formatMonthYear,
  getRecurringMonthlyEquivalent,
  getTodayDateStr,
} from '../utils/formatters';

interface SavingsGoalsTrackerProps {
  expenses: Expense[];
  budgetSettings: BudgetSettings;
  onUpdateBudgetSettings: (settings: BudgetSettings) => void;
  selectedYearMonth: string;
  recurringRules?: RecurringRule[];
  onSaveRecurringRule?: (
    rule: Omit<RecurringRule, 'id' | 'createdAt'>,
    existingId?: string
  ) => RecurringRule | void;
  theme?: 'dark' | 'light';
}

type GoalFilterStatus = 'all' | 'active' | 'completed';
type GoalSortBy = 'progress' | 'deadline' | 'target' | 'recent';

const MILESTONE_THRESHOLDS = [25, 50, 75, 100] as const;

function addMonthsToYearMonth(yearMonth: string, monthsToAdd: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (isNaN(y) || isNaN(m)) return yearMonth;
  const dt = new Date(y, m - 1 + monthsToAdd, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export const SavingsGoalsTracker: React.FC<SavingsGoalsTrackerProps> = React.memo(({
  expenses,
  budgetSettings,
  onUpdateBudgetSettings,
  selectedYearMonth,
  recurringRules = [],
  onSaveRecurringRule,
}) => {
  const currency = budgetSettings.currency;
  const sym = CURRENCY_SYMBOLS[currency] || '$';
  const savingsGoals = budgetSettings.savingsGoals || [];

  // Toolbar filter & sort state
  const [statusFilter, setStatusFilter] = useState<GoalFilterStatus>('all');
  const [sortBy, setSortBy] = useState<GoalSortBy>('progress');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit Goal modal state
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalName, setGoalName] = useState('');
  const [goalTag, setGoalTag] = useState('');
  const [isTagUserEdited, setIsTagUserEdited] = useState(false);
  const [goalTargetAmount, setGoalTargetAmount] = useState('');
  const [goalCurrentAmount, setGoalCurrentAmount] = useState('0');
  const [goalCategory, setGoalCategory] = useState<ExpenseCategory>('Housing');
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [goalMonthlyContribution, setGoalMonthlyContribution] = useState('150');
  const [goalLinkedToBudget, setGoalLinkedToBudget] = useState(true);
  const [goalNotes, setGoalNotes] = useState('');
  const [goalRecurringMode, setGoalRecurringMode] = useState<'none' | 'existing' | 'create'>('none');
  const [goalRecurringRuleId, setGoalRecurringRuleId] = useState('');
  const [newRuleMerchant, setNewRuleMerchant] = useState('');
  const [newRuleAmount, setNewRuleAmount] = useState('150');
  const [newRuleFrequency, setNewRuleFrequency] = useState<RecurrenceFrequency>('monthly');
  const [newRuleStartDate, setNewRuleStartDate] = useState(() => getTodayDateStr());
  const [newRulePaymentMethod, setNewRulePaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [goalFormError, setGoalFormError] = useState<string | null>(null);

  // Allocate / Withdraw modal state
  const [allocatingGoalId, setAllocatingGoalId] = useState<string | null>(null);
  const [allocationType, setAllocationType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [allocationAmount, setAllocationAmount] = useState('');
  const [allocationDate, setAllocationDate] = useState(() => getTodayDateStr());
  const [allocationNote, setAllocationNote] = useState('');
  const [allocationError, setAllocationError] = useState<string | null>(null);

  // Current month budget headroom for "Allocate from Monthly Surplus"
  const monthSpent = useMemo(() => {
    return expenses
      .filter((e) => e.date.startsWith(selectedYearMonth))
      .reduce((sum, e) => sum + e.amount, 0);
  }, [expenses, selectedYearMonth]);

  const monthlyBudgetHeadroom = Math.max(
    0,
    Math.round((budgetSettings.monthlyBudget - monthSpent) * 100) / 100
  );

  // Compute enriched goal metrics
  const enrichedGoals = useMemo(() => {
    return savingsGoals.map((goal) => {
      const savings = calculateGoalSavings(goal, expenses);
      const budgetMetrics = calculateGoalBudgetMetrics(
        goal,
        expenses,
        budgetSettings.categoryBudgets,
        selectedYearMonth
      );
      const linkedRule = goal.recurringRuleId
        ? recurringRules.find((r) => r.id === goal.recurringRuleId)
        : undefined;

      const reachedMilestones = MILESTONE_THRESHOLDS.filter((m) => savings.percentage >= m);
      const nextMilestonePct =
        MILESTONE_THRESHOLDS.find((m) => savings.percentage < m) ?? null;
      const nextMilestoneTargetAmt =
        nextMilestonePct !== null ? (goal.targetAmount * nextMilestonePct) / 100 : null;
      const amountToNextMilestone =
        nextMilestoneTargetAmt !== null
          ? Math.max(0, Math.round((nextMilestoneTargetAmt - savings.totalSaved) * 100) / 100)
          : 0;

      const monthlyPlan = budgetMetrics.monthlyContribution;
      const estimatedMonthsToFinish =
        !savings.isCompleted && monthlyPlan > 0
          ? Math.ceil(savings.remainingAmount / monthlyPlan)
          : null;
      const estimatedFinishMonth =
        estimatedMonthsToFinish !== null
          ? addMonthsToYearMonth(selectedYearMonth, estimatedMonthsToFinish)
          : null;

      return {
        goal,
        savings,
        budgetMetrics,
        linkedRule,
        reachedMilestones,
        nextMilestonePct,
        amountToNextMilestone,
        estimatedMonthsToFinish,
        estimatedFinishMonth,
      };
    });
  }, [savingsGoals, expenses, budgetSettings.categoryBudgets, selectedYearMonth, recurringRules]);

  // Portfolio totals
  const portfolioStats = useMemo(() => {
    const totalSaved = enrichedGoals.reduce((s, item) => s + item.savings.totalSaved, 0);
    const totalDirectFunds = enrichedGoals.reduce((s, item) => s + item.savings.baseAmount, 0);
    const totalTaggedFunds = enrichedGoals.reduce((s, item) => s + item.savings.taggedAmount, 0);
    const totalTarget = enrichedGoals.reduce((s, item) => s + item.goal.targetAmount, 0);
    const totalRemaining = Math.max(0, totalTarget - totalSaved);
    const overallPct = totalTarget > 0 ? Math.min(100, (totalSaved / totalTarget) * 100) : 0;
    const completedCount = enrichedGoals.filter((item) => item.savings.isCompleted).length;
    const totalMilestonesHit = enrichedGoals.reduce(
      (s, item) => s + item.reachedMilestones.length,
      0
    );
    const totalMilestonesPossible = enrichedGoals.length * MILESTONE_THRESHOLDS.length;
    const totalMonthlyCommitment = enrichedGoals.reduce(
      (s, item) => s + (item.goal.linkedToBudget !== false ? item.budgetMetrics.monthlyContribution : 0),
      0
    );

    return {
      totalSaved: Math.round(totalSaved * 100) / 100,
      totalDirectFunds: Math.round(totalDirectFunds * 100) / 100,
      totalTaggedFunds: Math.round(totalTaggedFunds * 100) / 100,
      totalTarget: Math.round(totalTarget * 100) / 100,
      totalRemaining: Math.round(totalRemaining * 100) / 100,
      overallPct: Math.round(overallPct * 10) / 10,
      completedCount,
      totalMilestonesHit,
      totalMilestonesPossible,
      totalMonthlyCommitment: Math.round(totalMonthlyCommitment * 100) / 100,
    };
  }, [enrichedGoals]);

  // Filtered and sorted goals list
  const displayedGoals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedGoals.filter((item) => {
      if (statusFilter === 'active' && item.savings.isCompleted) return false;
      if (statusFilter === 'completed' && !item.savings.isCompleted) return false;
      if (q) {
        const hay = `${item.goal.name} ${item.goal.category} ${item.goal.tag || ''} ${item.goal.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'progress') {
        return b.savings.percentage - a.savings.percentage;
      }
      if (sortBy === 'deadline') {
        const da = a.goal.targetDate || '9999-12-31';
        const db = b.goal.targetDate || '9999-12-31';
        return da.localeCompare(db);
      }
      if (sortBy === 'target') {
        return b.goal.targetAmount - a.goal.targetAmount;
      }
      // recent
      return (b.goal.createdAt || '').localeCompare(a.goal.createdAt || '');
    });
  }, [enrichedGoals, statusFilter, searchQuery, sortBy]);

  // Chart data for Goal Target vs. Funded Comparison
  const chartData = useMemo(() => {
    return enrichedGoals.map((item) => ({
      name:
        item.goal.name.length > 16
          ? `${item.goal.name.slice(0, 15)}…`
          : item.goal.name,
      fullName: item.goal.name,
      saved: Math.round(Math.min(item.savings.totalSaved, item.goal.targetAmount) * 100) / 100,
      remaining: Math.round(item.savings.remainingAmount * 100) / 100,
      target: item.goal.targetAmount,
      pct: item.savings.percentage,
    }));
  }, [enrichedGoals]);

  // Handlers: Goal Create / Edit / Delete
  const handleOpenCreateGoal = () => {
    setEditingGoalId(null);
    setGoalName('');
    setGoalTag('');
    setIsTagUserEdited(false);
    setGoalTargetAmount('');
    setGoalCurrentAmount('0');
    setGoalCategory('Housing');
    setGoalTargetDate('2027-06-30');
    setGoalMonthlyContribution('150');
    setGoalLinkedToBudget(true);
    setGoalNotes('');
    setGoalRecurringMode('none');
    setGoalRecurringRuleId('');
    setNewRuleMerchant('');
    setNewRuleAmount('150');
    setNewRuleFrequency('monthly');
    setNewRuleStartDate(getTodayDateStr());
    setNewRulePaymentMethod('Bank Transfer');
    setGoalFormError(null);
    setIsGoalModalOpen(true);
  };

  const handleOpenEditGoal = (goal: SavingsGoal) => {
    setEditingGoalId(goal.id);
    setGoalName(goal.name);
    setGoalTag(goal.tag || goal.name);
    setIsTagUserEdited(true);
    setGoalTargetAmount(goal.targetAmount.toString());
    setGoalCurrentAmount(goal.currentAmount.toString());
    setGoalCategory(goal.category);
    setGoalTargetDate(goal.targetDate || '');
    setGoalMonthlyContribution(
      goal.monthlyContribution !== undefined ? goal.monthlyContribution.toString() : '150'
    );
    setGoalLinkedToBudget(goal.linkedToBudget !== false);
    setGoalNotes(goal.notes || '');
    const matchedRule = goal.recurringRuleId
      ? recurringRules.find((r) => r.id === goal.recurringRuleId)
      : undefined;
    if (matchedRule) {
      setGoalRecurringMode('existing');
      setGoalRecurringRuleId(matchedRule.id);
    } else {
      setGoalRecurringMode('none');
      setGoalRecurringRuleId('');
    }
    setNewRuleMerchant(`${goal.name} Auto-Save`);
    setNewRuleAmount(
      goal.monthlyContribution !== undefined ? goal.monthlyContribution.toString() : '150'
    );
    setNewRuleFrequency('monthly');
    setNewRuleStartDate(getTodayDateStr());
    setNewRulePaymentMethod('Bank Transfer');
    setGoalFormError(null);
    setIsGoalModalOpen(true);
  };

  const handleSaveGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalName.trim()) {
      setGoalFormError('Please enter a goal name.');
      return;
    }
    const target = parseFloat(goalTargetAmount);
    if (isNaN(target) || target <= 0) {
      setGoalFormError('Target amount must be greater than zero.');
      return;
    }
    const current = Math.max(0, Math.round((parseFloat(goalCurrentAmount) || 0) * 100) / 100);
    let monthlyContrib = Math.max(
      0,
      Math.round((parseFloat(goalMonthlyContribution) || 0) * 100) / 100
    );
    const chosenTag = (goalTag.trim() || goalName.trim()).replace(/^#/, '');

    let resolvedRecurringRuleId: string | undefined = undefined;
    if (goalRecurringMode === 'existing') {
      if (!goalRecurringRuleId) {
        setGoalFormError('Please select a recurring rule or choose None.');
        return;
      }
      resolvedRecurringRuleId = goalRecurringRuleId;
      const matched = recurringRules.find((r) => r.id === goalRecurringRuleId);
      if (matched && monthlyContrib === 0) {
        monthlyContrib = getRecurringMonthlyEquivalent(matched);
      }
    } else if (goalRecurringMode === 'create') {
      if (!onSaveRecurringRule) {
        setGoalFormError('Recurring rule creation is currently unavailable.');
        return;
      }
      const ruleAmt = parseFloat(newRuleAmount);
      if (isNaN(ruleAmt) || ruleAmt <= 0) {
        setGoalFormError('Recurring contribution amount must be greater than zero.');
        return;
      }
      const createdRule = onSaveRecurringRule({
        merchant: newRuleMerchant.trim() || `${goalName.trim()} Auto-Save`,
        amount: Math.round(ruleAmt * 100) / 100,
        category: goalCategory,
        frequency: newRuleFrequency,
        startDate: newRuleStartDate || getTodayDateStr(),
        paymentMethod: newRulePaymentMethod,
        isActive: true,
        tags: [chosenTag],
        notes: `Recurring contribution for ${goalName.trim()}`,
      });
      if (createdRule) {
        resolvedRecurringRuleId = createdRule.id;
        monthlyContrib = getRecurringMonthlyEquivalent(createdRule);
      }
    }

    let updatedGoals: SavingsGoal[];
    if (editingGoalId) {
      updatedGoals = savingsGoals.map((g) =>
        g.id === editingGoalId
          ? {
              ...g,
              name: goalName.trim(),
              tag: chosenTag,
              targetAmount: Math.round(target * 100) / 100,
              currentAmount: current,
              category: goalCategory,
              targetDate: goalTargetDate || undefined,
              notes: goalNotes.trim() || undefined,
              monthlyContribution: monthlyContrib,
              linkedToBudget: goalLinkedToBudget,
              recurringRuleId: resolvedRecurringRuleId,
            }
          : g
      );
    } else {
      const initialAllocations: GoalAllocation[] =
        current > 0
          ? [
              {
                id: `alloc-${Date.now()}`,
                amount: current,
                date: getTodayDateStr(),
                type: 'deposit',
                note: 'Initial allocated reserve',
              },
            ]
          : [];
      const newGoal: SavingsGoal = {
        id: `goal-${Date.now()}`,
        name: goalName.trim(),
        tag: chosenTag,
        targetAmount: Math.round(target * 100) / 100,
        currentAmount: current,
        category: goalCategory,
        targetDate: goalTargetDate || undefined,
        notes: goalNotes.trim() || undefined,
        createdAt: new Date().toISOString().slice(0, 10),
        monthlyContribution: monthlyContrib,
        linkedToBudget: goalLinkedToBudget,
        recurringRuleId: resolvedRecurringRuleId,
        allocations: initialAllocations,
      };
      updatedGoals = [newGoal, ...savingsGoals];
    }

    onUpdateBudgetSettings({
      ...budgetSettings,
      savingsGoals: updatedGoals,
    });
    setIsGoalModalOpen(false);
    setEditingGoalId(null);
  };

  const handleDeleteGoal = (goalId: string) => {
    const updatedGoals = savingsGoals.filter((g) => g.id !== goalId);
    onUpdateBudgetSettings({
      ...budgetSettings,
      savingsGoals: updatedGoals,
    });
    setConfirmDeleteId(null);
    if (expandedGoalId === goalId) {
      setExpandedGoalId(null);
    }
  };

  // Handlers: Fund Allocation (Quick & Custom)
  const applyFundAllocation = (
    goalId: string,
    amount: number,
    type: 'deposit' | 'withdrawal',
    date: string,
    note?: string
  ) => {
    const cleanAmt = Math.round(amount * 100) / 100;
    if (cleanAmt <= 0) return;

    const updatedGoals = savingsGoals.map((g) => {
      if (g.id !== goalId) return g;
      const nextCurrent =
        type === 'deposit'
          ? Math.round((g.currentAmount + cleanAmt) * 100) / 100
          : Math.max(0, Math.round((g.currentAmount - cleanAmt) * 100) / 100);

      const entry: GoalAllocation = {
        id: `alloc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        amount: cleanAmt,
        date,
        type,
        note: note?.trim() || (type === 'deposit' ? 'Manual fund allocation' : 'Fund withdrawal'),
      };

      return {
        ...g,
        currentAmount: nextCurrent,
        allocations: [entry, ...(g.allocations || [])].slice(0, 30),
      };
    });

    onUpdateBudgetSettings({
      ...budgetSettings,
      savingsGoals: updatedGoals,
    });
  };

  const handleOpenAllocateModal = (goalId: string) => {
    setAllocatingGoalId(goalId);
    setAllocationType('deposit');
    setAllocationAmount('100');
    setAllocationDate(getTodayDateStr());
    setAllocationNote('');
    setAllocationError(null);
  };

  const allocatingItem = useMemo(
    () => enrichedGoals.find((item) => item.goal.id === allocatingGoalId) || null,
    [enrichedGoals, allocatingGoalId]
  );

  const allocationPreview = useMemo(() => {
    if (!allocatingItem) return null;
    const raw = parseFloat(allocationAmount);
    const delta = !isNaN(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
    const signedDelta = allocationType === 'deposit' ? delta : -delta;
    const nextDirect = Math.max(
      0,
      Math.round((allocatingItem.goal.currentAmount + signedDelta) * 100) / 100
    );
    const nextTotal = Math.round((nextDirect + allocatingItem.savings.taggedAmount) * 100) / 100;
    const target = Math.max(1, allocatingItem.goal.targetAmount);
    const nextPct = Math.min(100, Math.round((nextTotal / target) * 1000) / 10);

    const crossedMilestones = MILESTONE_THRESHOLDS.filter(
      (m) => allocatingItem.savings.percentage < m && nextPct >= m
    );

    return {
      delta,
      nextDirect,
      nextTotal,
      nextPct,
      crossedMilestones,
    };
  }, [allocatingItem, allocationAmount, allocationType]);

  const handleAllocationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocatingItem) return;
    const amt = parseFloat(allocationAmount);
    if (isNaN(amt) || amt <= 0) {
      setAllocationError('Enter a valid amount greater than zero.');
      return;
    }
    if (allocationType === 'withdrawal' && amt > allocatingItem.goal.currentAmount) {
      setAllocationError(
        `Withdrawal cannot exceed direct allocated funds (${formatCurrency(allocatingItem.goal.currentAmount, currency)}).`
      );
      return;
    }

    applyFundAllocation(
      allocatingItem.goal.id,
      amt,
      allocationType,
      allocationDate || getTodayDateStr(),
      allocationNote
    );
    setAllocatingGoalId(null);
  };

  const gridStroke = 'var(--chart-grid)';
  const tickColor = 'var(--chart-axis)';

  return (
    <div className="space-y-6">
      {/* Page Header & Action Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs transition-colors">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
                <Target className="w-4 h-4" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Savings Goals &amp; Milestone Tracker
              </h2>
              <span className="text-xs text-slate-400" aria-hidden="true">
                &middot;
              </span>
              <span className="text-xs font-mono font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                {savingsGoals.length} {savingsGoals.length === 1 ? 'goal' : 'goals'} &middot;{' '}
                {portfolioStats.completedCount} completed
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5">
              Set target amounts, allocate direct or surplus funds, and track checkpoint milestones across your financial goals
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 px-3 py-1.5 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap">
              <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{formatMonthYear(selectedYearMonth)} headroom:</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatCurrency(monthlyBudgetHeadroom, currency)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleOpenCreateGoal}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>New Savings Goal</span>
            </button>
          </div>
        </div>

        {/* 4-Column Portfolio Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Total Allocated &amp; Saved
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 block">
              {formatCurrency(portfolioStats.totalSaved, currency)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {formatCurrency(portfolioStats.totalDirectFunds, currency)} direct &middot;{' '}
              {formatCurrency(portfolioStats.totalTaggedFunds, currency)} tagged
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Combined Target
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {formatCurrency(portfolioStats.totalTarget, currency)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {formatCurrency(portfolioStats.totalRemaining, currency)} remaining to fund
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Portfolio Progress
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {portfolioStats.overallPct.toFixed(1)}%
            </span>
            <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden mt-1">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, portfolioStats.overallPct)}%` }}
              />
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 rounded-xl space-y-1">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              Milestones Reached
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-slate-950 dark:text-white block">
              {portfolioStats.totalMilestonesHit}
              <span className="text-xs font-normal text-slate-500 ml-1">
                / {portfolioStats.totalMilestonesPossible} checkpoints
              </span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 block">
              {formatCurrency(portfolioStats.totalMonthlyCommitment, currency)}/mo planned pace
            </span>
          </div>
        </div>
      </div>

      {/* Filter, Search & Sort Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
          {(
            [
              { id: 'all', label: `All (${savingsGoals.length})` },
              {
                id: 'active',
                label: `In Progress (${savingsGoals.length - portfolioStats.completedCount})`,
              },
              { id: 'completed', label: `Completed (${portfolioStats.completedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search goals, tags, notes..."
              aria-label="Search savings goals"
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as GoalSortBy)}
            aria-label="Sort savings goals"
            className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 transition-colors"
          >
            <option value="progress">Sort: Closest to Goal</option>
            <option value="deadline">Sort: Nearest Deadline</option>
            <option value="target">Sort: Highest Target</option>
            <option value="recent">Sort: Recently Created</option>
          </select>
        </div>
      </div>

      {/* Comparative Target vs. Funded Progress Chart */}
      {chartData.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Goal Funding vs. Remaining Target
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Visual comparison of funded reserves against remaining target balance
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                Saved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-700 inline-block" />
                Remaining
              </span>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickFormatter={(v) => `${sym}${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={120}
                  tick={{ fill: tickColor, fontSize: 11 }}
                />
                <RechartsTooltip
                  formatter={(value: any, name: any) => [
                    formatCurrency(Number(value) || 0, currency),
                    name === 'saved' ? 'Saved' : 'Remaining',
                  ]}
                  contentStyle={{
                    backgroundColor: 'var(--chart-dot-stroke)',
                    borderColor: 'var(--chart-grid)',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="saved" stackId="goal" fill="#10b981" radius={[0, 0, 0, 0]} isAnimationActive={false} />
                <Bar
                  dataKey="remaining"
                  stackId="goal"
                  fill="var(--chart-axis-line)"
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Goals Grid */}
      {displayedGoals.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {displayedGoals.map((item) => {
            const {
              goal,
              savings,
              budgetMetrics,
              linkedRule,
              reachedMilestones,
              nextMilestonePct,
              amountToNextMilestone,
              estimatedMonthsToFinish,
              estimatedFinishMonth,
            } = item;
            const catColors = CATEGORY_COLORS[goal.category];
            const isExpanded = expandedGoalId === goal.id;
            const isConfirmingDelete = confirmDeleteId === goal.id;
            const activeTag = goal.tag || goal.name;

            return (
              <div
                key={goal.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-4 transition-colors"
              >
                {/* Card Header & Unboxed Metadata */}
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-slate-950 dark:text-white truncate">
                          {goal.name}
                        </h3>
                        {savings.isCompleted ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Target Reached</span>
                          </span>
                        ) : !budgetMetrics.isOnPace && budgetMetrics.requiredMonthlyPace !== null ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Needs Pace Boost</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <Flag className="w-3.5 h-3.5 shrink-0" />
                            <span>On Track</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-1">
                        <span>{goal.category}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span className="font-mono">#{activeTag}</span>
                        {goal.targetDate && (
                          <>
                            <span aria-hidden="true">&middot;</span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Calendar className="w-3 h-3" />
                              Target {goal.targetDate}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEditGoal(goal)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                        title="Edit Goal"
                        aria-label={`Edit ${goal.name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1 text-xs">
                          <button
                            type="button"
                            onClick={() => handleDeleteGoal(goal.id)}
                            className="font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                          >
                            Confirm
                          </button>
                          <span className="text-slate-400">/</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-600 dark:text-slate-300 hover:underline"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(goal.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                          title="Delete Goal"
                          aria-label={`Delete ${goal.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {goal.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">{goal.notes}</p>
                  )}
                </div>

                {/* Progress Amounts & 4-Checkpoint Milestone Track */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <div>
                      <span className="text-xl font-bold text-slate-950 dark:text-white">
                        {formatCurrency(savings.totalSaved, currency)}
                      </span>
                      <span className="text-xs text-slate-500 ml-1.5">
                        of {formatCurrency(goal.targetAmount, currency)}
                      </span>
                    </div>
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      {savings.percentage.toFixed(1)}%
                    </span>
                  </div>

                  {/* Progress Track */}
                  <div className="relative w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, savings.percentage)}%`,
                        backgroundColor: catColors?.bar || '#10b981',
                      }}
                    />
                  </div>

                  {/* Milestone Checkpoints Row */}
                  <div className="grid grid-cols-4 gap-2 pt-0.5">
                    {MILESTONE_THRESHOLDS.map((milestonePct) => {
                      const reached = savings.percentage >= milestonePct;
                      const milestoneValue = (goal.targetAmount * milestonePct) / 100;
                      return (
                        <div
                          key={milestonePct}
                          className={`text-[11px] font-mono tabular-nums flex items-center gap-1 ${
                            reached
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {reached ? (
                            <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />
                          ) : (
                            <span className="w-3 text-center shrink-0">&middot;</span>
                          )}
                          <span className="truncate">
                            {milestonePct}% ({formatCurrency(milestoneValue, currency)})
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Next Milestone & Pace Info */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
                    <span className="font-mono tabular-nums">
                      {savings.isCompleted
                        ? `All ${MILESTONE_THRESHOLDS.length} milestones completed`
                        : `${formatCurrency(amountToNextMilestone, currency)} to ${nextMilestonePct}% milestone (${formatCurrency(savings.remainingAmount, currency)} left)`}
                    </span>

                    {!savings.isCompleted && (
                      <span className="font-mono tabular-nums">
                        {budgetMetrics.requiredMonthlyPace !== null
                          ? `Required: ${formatCurrency(budgetMetrics.requiredMonthlyPace, currency)}/mo`
                          : estimatedFinishMonth
                          ? `Est. completion: ${formatMonthYear(estimatedFinishMonth)} (${estimatedMonthsToFinish} mo)`
                          : 'No deadline set'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Funding Sources & Recurring Summary */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">
                      Direct Funds
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-200">
                      {formatCurrency(savings.baseAmount, currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">
                      Tagged / Auto
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-200">
                      {formatCurrency(savings.taggedAmount, currency)} ({savings.matchingCount})
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">
                      Monthly Plan
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-200">
                      {formatCurrency(budgetMetrics.monthlyContribution, currency)}/mo
                    </span>
                  </div>
                </div>

                {linkedRule && (
                  <div className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 font-mono tabular-nums">
                    <Repeat className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Linked rule: {linkedRule.merchant} ({formatCurrency(linkedRule.amount, currency)}/{linkedRule.frequency})
                    </span>
                  </div>
                )}

                {/* Action Footer: Allocate Funds & Expand History */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        applyFundAllocation(goal.id, 50, 'deposit', getTodayDateStr(), 'Quick deposit')
                      }
                      className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                    >
                      +{sym}50
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyFundAllocation(goal.id, 100, 'deposit', getTodayDateStr(), 'Quick deposit')
                      }
                      className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                    >
                      +{sym}100
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenAllocateModal(goal.id)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 transition-colors flex items-center gap-1 whitespace-nowrap"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Allocate Funds</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpandedGoalId(isExpanded ? null : goal.id)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white flex items-center gap-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <span>
                      Activity ({(goal.allocations?.length || 0) + savings.matchingExpenses.length})
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Expandable Allocation & Transaction Activity Log */}
                {isExpanded && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Recent Allocations &amp; Tagged Entries
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {reachedMilestones.length}/4 checkpoints reached
                      </span>
                    </div>

                    {(goal.allocations && goal.allocations.length > 0) ||
                    savings.matchingExpenses.length > 0 ? (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 max-h-48 overflow-y-auto">
                        {(goal.allocations || []).map((alloc) => (
                          <div
                            key={alloc.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              {alloc.type === 'deposit' ? (
                                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <ArrowDownRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 dark:text-slate-200 truncate">
                                  {alloc.note || (alloc.type === 'deposit' ? 'Allocation' : 'Withdrawal')}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {alloc.date} &middot; Direct {alloc.type}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`font-mono tabular-nums font-bold shrink-0 ${
                                alloc.type === 'deposit'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {alloc.type === 'deposit' ? '+' : '-'}
                              {formatCurrency(alloc.amount, currency)}
                            </span>
                          </div>
                        ))}

                        {savings.matchingExpenses.slice(0, 10).map((exp) => (
                          <div
                            key={exp.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 dark:text-slate-200 truncate">
                                {exp.merchant}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500">
                                {exp.date} &middot; #{activeTag}
                              </p>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                              +{formatCurrency(exp.amount, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No allocations or tagged transactions recorded yet. Use Allocate Funds or tag an expense with #{activeTag}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-3">
          <PiggyBank className="w-9 h-9 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {savingsGoals.length === 0
                ? 'No savings goals configured yet'
                : 'No goals match the current filter'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {savingsGoals.length === 0
                ? 'Define your first target amount, allocate funds, and follow milestone checkpoints toward your financial priorities.'
                : 'Clear your search query or switch the status filter to inspect your other goals.'}
            </p>
          </div>
          {savingsGoals.length === 0 ? (
            <button
              type="button"
              onClick={handleOpenCreateGoal}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Create Your First Goal</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Create / Edit Savings Goal Modal */}
      {isGoalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs"
          onClick={() => setIsGoalModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="goal-form-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <Target className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3
                  id="goal-form-modal-title"
                  className="text-sm font-bold text-slate-900 dark:text-white"
                >
                  {editingGoalId ? 'Edit Savings Goal' : 'Create Savings Goal'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsGoalModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
                aria-label="Close goal modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGoalSubmit} className="p-5 space-y-4 overflow-y-auto text-xs">
              {goalFormError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
                  {goalFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Goal Name
                  </label>
                  <input
                    type="text"
                    value={goalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGoalName(val);
                      if (!isTagUserEdited) setGoalTag(val);
                    }}
                    placeholder="e.g., Home Down Payment"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    required
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Auto-Match Tag (#)
                  </label>
                  <input
                    type="text"
                    value={goalTag}
                    onChange={(e) => {
                      setIsTagUserEdited(true);
                      setGoalTag(e.target.value);
                    }}
                    placeholder="e.g., Emergency Fund"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Target Amount ({sym})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={goalTargetAmount}
                    onChange={(e) => setGoalTargetAmount(e.target.value)}
                    placeholder="5000"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                    required
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Current Allocated ({sym})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={goalCurrentAmount}
                    onChange={(e) => setGoalCurrentAmount(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Monthly Plan ({sym}/mo)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={goalMonthlyContribution}
                    onChange={(e) => setGoalMonthlyContribution(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={goalCategory}
                    onChange={(e) => setGoalCategory(e.target.value as ExpenseCategory)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Target Deadline
                  </label>
                  <input
                    type="date"
                    value={goalTargetDate}
                    onChange={(e) => setGoalTargetDate(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Recurring Contribution Linking */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Recurring Contribution Rule
                  </span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-900 rounded-lg">
                    {(
                      [
                        { id: 'none', label: 'None' },
                        { id: 'existing', label: `Existing (${recurringRules.length})` },
                        { id: 'create', label: 'Create Rule' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setGoalRecurringMode(mode.id)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                          goalRecurringMode === mode.id
                            ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {goalRecurringMode === 'existing' && (
                  <select
                    value={goalRecurringRuleId}
                    onChange={(e) => setGoalRecurringRuleId(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">Select a recurring schedule...</option>
                    {recurringRules.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.merchant} ({formatCurrency(r.amount, currency)}/{r.frequency})
                      </option>
                    ))}
                  </select>
                )}

                {goalRecurringMode === 'create' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={newRuleMerchant}
                      onChange={(e) => setNewRuleMerchant(e.target.value)}
                      placeholder="Transfer / rule label"
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={newRuleAmount}
                      onChange={(e) => setNewRuleAmount(e.target.value)}
                      placeholder="Amount"
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono"
                    />
                    <select
                      value={newRuleFrequency}
                      onChange={(e) => setNewRuleFrequency(e.target.value as RecurrenceFrequency)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="daily">Daily</option>
                    </select>
                    <select
                      value={newRulePaymentMethod}
                      onChange={(e) => setNewRulePaymentMethod(e.target.value as PaymentMethod)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={goalNotes}
                  onChange={(e) => setGoalNotes(e.target.value)}
                  placeholder="Optional milestone notes or funding strategy"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={goalLinkedToBudget}
                  onChange={(e) => setGoalLinkedToBudget(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                />
                <span>Include monthly contribution plan in overall budget pacing</span>
              </label>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsGoalModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors"
                >
                  {editingGoalId ? 'Save Changes' : 'Create Goal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Allocate / Withdraw Funds Modal */}
      {allocatingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs"
          onClick={() => setAllocatingGoalId(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="allocate-funds-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
              <div>
                <h3
                  id="allocate-funds-title"
                  className="text-sm font-bold text-slate-900 dark:text-white"
                >
                  Allocate Funds &mdash; {allocatingItem.goal.name}
                </h3>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                  Current: {formatCurrency(allocatingItem.savings.totalSaved, currency)} /{' '}
                  {formatCurrency(allocatingItem.goal.targetAmount, currency)} (
                  {allocatingItem.savings.percentage.toFixed(1)}%)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAllocatingGoalId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
                aria-label="Close allocation modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAllocationSubmit} className="p-5 space-y-4 text-xs">
              {allocationError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
                  {allocationError}
                </div>
              )}

              {/* Deposit / Withdraw Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAllocationType('deposit');
                    setAllocationError(null);
                  }}
                  className={`py-1.5 font-semibold rounded-md transition-colors ${
                    allocationType === 'deposit'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Allocate Deposit (+)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAllocationType('withdrawal');
                    setAllocationError(null);
                  }}
                  className={`py-1.5 font-semibold rounded-md transition-colors ${
                    allocationType === 'withdrawal'
                      ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Withdraw Funds (-)
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Amount ({sym})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={allocationAmount}
                  onChange={(e) => setAllocationAmount(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  required
                />

                {/* Quick Preset Amounts */}
                {allocationType === 'deposit' && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {[25, 50, 100, 250].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAllocationAmount(String(preset))}
                        className="px-2 py-1 text-[11px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors"
                      >
                        {sym}
                        {preset}
                      </button>
                    ))}
                    {allocatingItem.nextMilestonePct !== null &&
                      allocatingItem.amountToNextMilestone > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAllocationAmount(String(allocatingItem.amountToNextMilestone))
                          }
                          className="px-2 py-1 text-[11px] font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 rounded hover:bg-emerald-100 transition-colors"
                        >
                          Reach {allocatingItem.nextMilestonePct}% ({sym}
                          {allocatingItem.amountToNextMilestone.toFixed(0)})
                        </button>
                      )}
                    {monthlyBudgetHeadroom > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAllocationAmount(
                            String(Math.round(monthlyBudgetHeadroom * 0.25 * 100) / 100)
                          );
                          setAllocationNote(`${formatMonthYear(selectedYearMonth)} surplus allocation`);
                        }}
                        className="px-2 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors"
                      >
                        25% of Month Surplus
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={allocationDate}
                    onChange={(e) => setAllocationDate(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Memo (Optional)
                  </label>
                  <input
                    type="text"
                    value={allocationNote}
                    onChange={(e) => setAllocationNote(e.target.value)}
                    placeholder="e.g., Payday transfer"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Live Milestone Preview */}
              {allocationPreview && allocationPreview.delta > 0 && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-1.5 font-mono tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-slate-500">Projected Goal Total:</span>
                    <span className="font-bold text-slate-950 dark:text-white">
                      {formatCurrency(allocationPreview.nextTotal, currency)} (
                      {allocationPreview.nextPct.toFixed(1)}%)
                    </span>
                  </div>
                  {allocationPreview.crossedMilestones.length > 0 && (
                    <div className="font-sans text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Unlocks milestone:{' '}
                        {allocationPreview.crossedMilestones.map((m) => `${m}%`).join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setAllocatingGoalId(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors"
                >
                  {allocationType === 'deposit' ? 'Confirm Allocation' : 'Confirm Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
