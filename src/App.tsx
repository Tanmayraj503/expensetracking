import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Sidebar, AppTab } from './components/Sidebar';
import { TopNav } from './components/TopNav';
import { DailyTracker } from './components/DailyTracker';
import { MonthlyTracker } from './components/MonthlyTracker';
import { ExpenseList } from './components/ExpenseList';
import { RecurringView } from './components/RecurringView';
import { SavingsGoalsTracker } from './components/SavingsGoalsTracker';
import { InsightsView } from './components/InsightsView';
import { ExpenseModal } from './components/ExpenseModal';
import { BudgetModal } from './components/BudgetModal';
import { PdfExportModal } from './components/PdfExportModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useBudgetThresholdMonitor } from './hooks/useBudgetThresholdMonitor';
import { PdfReportPeriod } from './utils/pdfGenerator';
import { Expense, BudgetSettings, RecurringRule } from './types';
import {
  loadExpenses,
  saveExpenses,
  loadBudgetSettings,
  saveBudgetSettings,
  loadRecurringRules,
  saveRecurringRules,
  INITIAL_RECURRING_RULES,
  exportToCsv,
  exportToJson,
} from './utils/storage';
import { processRecurringRules } from './utils/recurring';
import { SAMPLE_EXPENSES, DEFAULT_BUDGET_SETTINGS } from './data/sampleExpenses';
import { formatCurrency } from './utils/formatters';
import { CheckCircle2, Info, AlertCircle, AlertTriangle, X, Search, FileDown, Keyboard } from 'lucide-react';

export default function App() {
  const [expenses, setExpenses] = useState<Expense[]>(() => loadExpenses());
  const [budgetSettings, setBudgetSettings] = useState<BudgetSettings>(() => loadBudgetSettings());
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>(() => loadRecurringRules());
  
  // Global Search Filter State
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');

  // Navigation State
  const [currentTab, setCurrentTab] = useState<AppTab>('daily');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);

  // Date State (Defaults to Current Date: October 29, 2026)
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>('2026-10');
  const [selectedDate, setSelectedDate] = useState<string>('2026-10-29');

  // Modals & Drawers
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [budgetModalInitialTab, setBudgetModalInitialTab] = useState<'budget' | 'goals' | 'assistant'>('budget');
  const [addExpenseDefaultDate, setAddExpenseDefaultDate] = useState<string>('2026-10-29');

  // PDF Export Modal State
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfModalInitialPeriod, setPdfModalInitialPeriod] = useState<PdfReportPeriod>('monthly');
  const [pdfModalInitialYearMonth, setPdfModalInitialYearMonth] = useState<string>('2026-10');

  // Keyboard Shortcuts Modal & Global Search Ref
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const globalSearchInputRef = useRef<HTMLInputElement>(null);

  // Notification Toast Stack
  const toastIdRef = useRef<number>(1);
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const [toasts, setToasts] = useState<
    Array<{
      id: number;
      message: string;
      type: 'success' | 'info' | 'warning' | 'error';
      undoAction?: () => void;
      actionLabel?: string;
      onAction?: () => void;
    }>
  >([]);

  // Theme State: 'dark' or 'light'
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('ledgerpulse_theme_v1');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'dark';
    }
  });

  // Sync theme class to document.documentElement
  useEffect(() => {
    try {
      if (theme === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      localStorage.setItem('ledgerpulse_theme_v1', theme);
    } catch (e) {
      console.warn('Failed to persist theme preference:', e);
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Clean up toast timers on unmount
  useEffect(() => {
    return () => {
      toastTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      toastTimersRef.current.clear();
    };
  }, []);

  // Automatic Recurring Rules Processing on App Mount
  useEffect(() => {
    const { newExpenses, generatedCount, updatedRules } = processRecurringRules(
      recurringRules,
      expenses,
      '2026-10-29'
    );

    if (generatedCount > 0) {
      const merged = [...newExpenses, ...expenses];
      setExpenses(merged);
      saveExpenses(merged);
      setRecurringRules(updatedRules);
      saveRecurringRules(updatedRules);
      showToast(
        `Generated ${generatedCount} recurring ledger ${generatedCount === 1 ? 'entry' : 'entries'}`,
        'success'
      );
    }
  }, []);

  // Update Expenses helper
  const updateExpenses = (newExpenses: Expense[]) => {
    setExpenses(newExpenses);
    saveExpenses(newExpenses);
  };

  // Update Recurring Rules helper
  const updateRecurringRules = (newRules: RecurringRule[]) => {
    setRecurringRules(newRules);
    saveRecurringRules(newRules);
  };

  const updateBudgetSettings = (newSettings: BudgetSettings) => {
    setBudgetSettings(newSettings);
    saveBudgetSettings(newSettings);
    showToast('Budget settings updated successfully', 'success');
  };

  const dismissToast = (id: number) => {
    const existingTimer = toastTimersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const showToast = (
    message: string,
    type: 'success' | 'info' | 'warning' | 'error' = 'info',
    undoAction?: () => void,
    options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
  ) => {
    const id = toastIdRef.current++;
    const duration = options?.durationMs ?? (type === 'warning' || type === 'error' ? 6500 : 4200);

    setToasts((prev) => [
      ...prev.slice(-3),
      {
        id,
        message,
        type,
        undoAction,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      },
    ]);

    const timerId = window.setTimeout(() => {
      dismissToast(id);
    }, duration);
    toastTimersRef.current.set(id, timerId);
  };

  // Real-time & Periodic Background Budget Threshold Monitor (50%, 75%, 90%)
  const { resetThresholdAlerts } = useBudgetThresholdMonitor({
    expenses,
    budgetSettings,
    selectedYearMonth,
    onThresholdHit: (alert) => {
      showToast(alert.message, alert.severity, undefined, {
        actionLabel: 'Budget',
        onAction: () => handleOpenBudgetModal('budget'),
        durationMs: 7000,
      });
    },
  });

  // Extract all unique custom tags
  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    expenses.forEach((e) => {
      e.tags?.forEach((t) => tagSet.add(t));
    });
    recurringRules.forEach((r) => {
      r.tags?.forEach((t) => tagSet.add(t));
    });
    return Array.from(tagSet).sort();
  }, [expenses, recurringRules]);

  // Recent merchants for autocomplete
  const recentMerchants = useMemo(() => {
    const set = new Set<string>();
    expenses.forEach((e) => {
      if (e.merchant) set.add(e.merchant);
    });
    return Array.from(set).slice(0, 10);
  }, [expenses]);

  // Global search filtering across all views: merchant, category, note, or tag
  const filteredExpenses = useMemo(() => {
    const q = globalSearchQuery.trim().toLowerCase();
    if (!q) return expenses;
    const words = q.split(/\s+/).filter(Boolean);
    return expenses.filter((e) => {
      return words.every((word) => {
        const matchMerchant = e.merchant.toLowerCase().includes(word);
        const matchCategory = e.category.toLowerCase().includes(word);
        const matchNotes = Boolean(e.notes && e.notes.toLowerCase().includes(word));
        const matchTags = Boolean(e.tags && e.tags.some((t) => t.toLowerCase().includes(word)));
        return matchMerchant || matchCategory || matchNotes || matchTags;
      });
    });
  }, [expenses, globalSearchQuery]);

  // Handlers for Expenses
  const handleOpenAddExpense = (datePreset?: string) => {
    setEditingExpense(null);
    setAddExpenseDefaultDate(datePreset || selectedDate || '2026-10-29');
    setIsExpenseModalOpen(true);
  };

  const handleOpenEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = (
    expenseData: Omit<Expense, 'id'>,
    existingId?: string
  ) => {
    if (existingId) {
      // Edit mode
      const updated = expenses.map((e) =>
        e.id === existingId ? { ...expenseData, id: existingId } : e
      );
      updateExpenses(updated);
      showToast(`Updated expense: ${expenseData.merchant}`, 'success');
    } else {
      // Add mode
      const newExpense: Expense = {
        ...expenseData,
        id: `exp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      };
      const updated = [newExpense, ...expenses];
      updateExpenses(updated);
      showToast(
        `Logged ${formatCurrency(newExpense.amount, budgetSettings.currency)} at ${newExpense.merchant}`,
        'success'
      );

      // If user chose to repeat this expense and no rule exists for it yet, optionally create recurring rule
      if (expenseData.isRecurring && expenseData.recurrenceFrequency) {
        const newRule: RecurringRule = {
          id: `rule-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          merchant: expenseData.merchant,
          amount: expenseData.amount,
          category: expenseData.category,
          paymentMethod: expenseData.paymentMethod,
          frequency: expenseData.recurrenceFrequency,
          startDate: expenseData.date,
          tags: expenseData.tags,
          notes: expenseData.notes,
          isActive: true,
          lastGeneratedDate: expenseData.date,
          createdAt: new Date().toISOString(),
        };
        const updatedRules = [newRule, ...recurringRules];
        updateRecurringRules(updatedRules);
      }
    }
  };

  const handleQuickLogExpense = (expenseData: Omit<Expense, 'id'>) => {
    const newExpense: Expense = {
      ...expenseData,
      id: `exp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    };
    const previousList = [...expenses];
    const updated = [newExpense, ...expenses];
    updateExpenses(updated);

    showToast(
      `Quick-logged ${expenseData.merchant} (${formatCurrency(expenseData.amount, budgetSettings.currency)})`,
      'success',
      () => {
        updateExpenses(previousList);
        showToast(`Undid quick-log of ${expenseData.merchant}`, 'info');
      }
    );
  };

  const handleDeleteExpense = (id: string) => {
    const expenseToDelete = expenses.find((e) => e.id === id);
    if (!expenseToDelete) return;

    const previousList = [...expenses];
    const updated = expenses.filter((e) => e.id !== id);
    updateExpenses(updated);

    showToast(
      `Removed ${expenseToDelete.merchant} (${formatCurrency(expenseToDelete.amount, budgetSettings.currency)})`,
      'info',
      () => {
        updateExpenses(previousList);
        showToast('Expense restored', 'success');
      }
    );
  };

  // Handlers for Recurring Rules
  const handleSaveRecurringRule = (
    ruleData: Omit<RecurringRule, 'id' | 'createdAt'>,
    existingId?: string
  ): RecurringRule => {
    if (existingId) {
      let savedRule: RecurringRule | undefined;
      const updated = recurringRules.map((r) => {
        if (r.id === existingId) {
          savedRule = { ...ruleData, id: existingId, createdAt: r.createdAt };
          return savedRule;
        }
        return r;
      });
      updateRecurringRules(updated);
      showToast(`Updated schedule for ${ruleData.merchant}`, 'success');
      return savedRule || { ...ruleData, id: existingId, createdAt: new Date().toISOString() };
    } else {
      const newRule: RecurringRule = {
        ...ruleData,
        id: `rule-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        createdAt: new Date().toISOString(),
      };
      const updated = [newRule, ...recurringRules];
      updateRecurringRules(updated);

      // Immediately process to generate any current entries if needed
      const { newExpenses, generatedCount } = processRecurringRules(
        [newRule],
        expenses,
        '2026-10-29'
      );
      if (generatedCount > 0) {
        updateExpenses([...newExpenses, ...expenses]);
      }

      showToast(
        `Created ${newRule.frequency} schedule for ${newRule.merchant}`,
        'success'
      );
      return newRule;
    }
  };

  const handleDeleteRecurringRule = (id: string) => {
    const rule = recurringRules.find((r) => r.id === id);
    if (!rule) return;
    const updated = recurringRules.filter((r) => r.id !== id);
    updateRecurringRules(updated);
    showToast(`Deleted recurring rule for ${rule.merchant}`, 'info');
  };

  const handleToggleRecurringActive = (id: string) => {
    const updated = recurringRules.map((r) =>
      r.id === id ? { ...r, isActive: !r.isActive } : r
    );
    updateRecurringRules(updated);
    const target = updated.find((r) => r.id === id);
    showToast(
      target?.isActive
        ? `Resumed ${target.merchant} schedule`
        : `Paused ${target?.merchant} schedule`,
      'info'
    );
  };

  const handleManualTriggerRecurring = () => {
    const { newExpenses, generatedCount, updatedRules } = processRecurringRules(
      recurringRules,
      expenses,
      '2026-10-29'
    );

    if (generatedCount > 0) {
      updateExpenses([...newExpenses, ...expenses]);
      updateRecurringRules(updatedRules);
      showToast(
        `Successfully generated ${generatedCount} recurring ${generatedCount === 1 ? 'entry' : 'entries'}`,
        'success'
      );
    } else {
      showToast('All recurring schedules are up to date. No entries needed.', 'info');
    }
  };

  const handleExportCsvAction = () => {
    exportToCsv(expenses, budgetSettings.currency);
    showToast('Exported expense ledger with tags and repeats to CSV', 'success');
  };

  const handleResetData = () => {
    if (window.confirm('Reset all expenses, recurring rules, and targets to original sample values?')) {
      resetThresholdAlerts();
      updateExpenses(SAMPLE_EXPENSES);
      updateRecurringRules(INITIAL_RECURRING_RULES);
      setBudgetSettings(DEFAULT_BUDGET_SETTINGS);
      saveBudgetSettings(DEFAULT_BUDGET_SETTINGS);
      setSelectedYearMonth('2026-10');
      setSelectedDate('2026-10-29');
      showToast('Reset to original sample data', 'info');
    }
  };

  const handleSelectYearMonth = (ym: string) => {
    setSelectedYearMonth(ym);
    if (!selectedDate.startsWith(ym)) {
      setSelectedDate(`${ym}-01`);
    }
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    const ym = dateStr.slice(0, 7);
    if (ym !== selectedYearMonth) {
      setSelectedYearMonth(ym);
    }
  };

  const handleOpenBudgetModal = (tab: 'budget' | 'goals' | 'assistant' = 'budget') => {
    setBudgetModalInitialTab(tab);
    setIsBudgetModalOpen(true);
  };

  const handleOpenPdfModal = (period: PdfReportPeriod = 'monthly', yearMonth?: string) => {
    setPdfModalInitialPeriod(period);
    if (yearMonth) {
      setPdfModalInitialYearMonth(yearMonth);
    } else {
      setPdfModalInitialYearMonth(selectedYearMonth || '2026-10');
    }
    setIsPdfModalOpen(true);
  };

  const isAnyModalOpen =
    isExpenseModalOpen || isBudgetModalOpen || isPdfModalOpen || isShortcutsModalOpen;

  // Global Keyboard Shortcuts Listener
  useKeyboardShortcuts({
    isAnyModalOpen,
    onNewExpense: () => handleOpenAddExpense(),
    onFocusSearch: () => {
      globalSearchInputRef.current?.focus();
      globalSearchInputRef.current?.select();
    },
    onOpenBudget: () => handleOpenBudgetModal('budget'),
    onOpenPdfExport: () =>
      handleOpenPdfModal(currentTab === 'daily' ? 'weekly' : 'monthly'),
    onToggleTheme: toggleTheme,
    onToggleSidebar: () => setIsSidebarCollapsed((prev) => !prev),
    onSwitchTab: (tab) => setCurrentTab(tab),
    onToggleShortcutsHelp: () => setIsShortcutsModalOpen((prev) => !prev),
    onEscape: () => {
      if (isShortcutsModalOpen) {
        setIsShortcutsModalOpen(false);
      } else if (isExpenseModalOpen) {
        setIsExpenseModalOpen(false);
      } else if (isBudgetModalOpen) {
        setIsBudgetModalOpen(false);
      } else if (isPdfModalOpen) {
        setIsPdfModalOpen(false);
      } else if (isMobileSidebarOpen) {
        setIsMobileSidebarOpen(false);
      }
    },
  });

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex font-sans antialiased selection:bg-emerald-500/20 selection:text-emerald-700 dark:selection:text-emerald-300 transition-colors duration-200">
      {/* Collapsible Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenAddExpense={() => handleOpenAddExpense()}
        onOpenBudgetModal={() => handleOpenBudgetModal('budget')}
        onExportCsv={handleExportCsvAction}
        onOpenPdfExport={() => handleOpenPdfModal('monthly')}
        onResetData={handleResetData}
        budgetSettings={budgetSettings}
        activeRecurringRulesCount={recurringRules.filter((r) => r.isActive).length}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Contextual Nav with Global Search & PDF Export */}
        <TopNav
          currentTab={currentTab}
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          onOpenAddExpense={() => handleOpenAddExpense()}
          onOpenBudgetModal={() => handleOpenBudgetModal('budget')}
          currency={budgetSettings.currency}
          theme={theme}
          onToggleTheme={toggleTheme}
          searchQuery={globalSearchQuery}
          onSearchChange={setGlobalSearchQuery}
          matchingCount={filteredExpenses.length}
          totalCount={expenses.length}
          filteredExpenses={filteredExpenses}
          onNavigateToTab={(tab) => setCurrentTab(tab)}
          onOpenPdfExport={() =>
            handleOpenPdfModal(currentTab === 'daily' ? 'weekly' : currentTab === 'monthly' ? 'monthly' : 'monthly')
          }
          searchInputRef={globalSearchInputRef}
          onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        />

        {/* Global Filter Active Indicator Bar */}
        {globalSearchQuery.trim() && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800/60 px-4 sm:px-6 lg:px-8 py-2 text-xs flex items-center justify-between gap-3 transition-colors">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 shrink-0">
                <Search className="w-3.5 h-3.5" />
              </div>
              <div className="text-slate-800 dark:text-slate-200 truncate">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">Global Search Active:</span>{' '}
                Filtered by <span className="font-semibold font-mono bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">"{globalSearchQuery}"</span> &bull; Showing{' '}
                <span className="font-bold font-mono text-emerald-700 dark:text-emerald-400">{filteredExpenses.length}</span> of{' '}
                <span className="font-mono text-slate-500">{expenses.length}</span> expenses in {currentTab === 'daily' ? 'Daily Tracker' : currentTab === 'monthly' ? 'Monthly Tracker' : currentTab === 'ledger' ? 'Ledger' : currentTab === 'goals' ? 'Savings Goals' : currentTab === 'insights' ? 'Insights' : currentTab}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {currentTab !== 'ledger' && (
                <button
                  type="button"
                  onClick={() => setCurrentTab('ledger')}
                  className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline hidden sm:inline"
                >
                  View in Ledger &rarr;
                </button>
              )}
              <button
                type="button"
                onClick={() => setGlobalSearchQuery('')}
                className="px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800/80 rounded hover:bg-emerald-100 dark:hover:bg-emerald-950 transition-colors flex items-center gap-1 shadow-2xs"
              >
                <X className="w-3 h-3" />
                <span>Clear Filter</span>
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {currentTab === 'daily' && (
            <DailyTracker
              expenses={filteredExpenses}
              selectedYearMonth={selectedYearMonth}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              budgetSettings={budgetSettings}
              onAddExpenseForDate={(date) => handleOpenAddExpense(date)}
              onEditExpense={handleOpenEditExpense}
              onDeleteExpense={handleDeleteExpense}
              onQuickLogExpense={handleQuickLogExpense}
              onOpenBudgetModal={handleOpenBudgetModal}
              recurringRules={recurringRules}
            />
          )}

          {currentTab === 'monthly' && (
            <MonthlyTracker
              expenses={filteredExpenses}
              selectedYearMonth={selectedYearMonth}
              onSelectYearMonth={handleSelectYearMonth}
              budgetSettings={budgetSettings}
              onOpenBudgetModal={handleOpenBudgetModal}
              onUpdateBudgetSettings={updateBudgetSettings}
              theme={theme}
              onOpenPdfExport={(p, ym) => handleOpenPdfModal(p || 'monthly', ym)}
              recurringRules={recurringRules}
            />
          )}

          {currentTab === 'ledger' && (
            <ExpenseList
              expenses={filteredExpenses}
              budgetSettings={budgetSettings}
              onEditExpense={handleOpenEditExpense}
              onDeleteExpense={handleDeleteExpense}
              onAddExpense={() => handleOpenAddExpense()}
              onExportCsv={handleExportCsvAction}
              onOpenPdfExport={() => handleOpenPdfModal('monthly')}
            />
          )}

          {currentTab === 'recurring' && (
            <RecurringView
              recurringRules={recurringRules}
              onSaveRule={handleSaveRecurringRule}
              onDeleteRule={handleDeleteRecurringRule}
              onToggleActive={handleToggleRecurringActive}
              onTriggerGenerate={handleManualTriggerRecurring}
              budgetSettings={budgetSettings}
              availableTags={availableTags}
            />
          )}

          {currentTab === 'goals' && (
            <SavingsGoalsTracker
              expenses={expenses}
              budgetSettings={budgetSettings}
              onUpdateBudgetSettings={updateBudgetSettings}
              selectedYearMonth={selectedYearMonth}
              recurringRules={recurringRules}
              onSaveRecurringRule={handleSaveRecurringRule}
              theme={theme}
            />
          )}

          {currentTab === 'insights' && (
            <InsightsView
              expenses={filteredExpenses}
              budgetSettings={budgetSettings}
              selectedYearMonth={selectedYearMonth}
              onSelectYearMonth={handleSelectYearMonth}
              onOpenBudgetModal={handleOpenBudgetModal}
              theme={theme}
              recurringRules={recurringRules}
            />
          )}
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-900 bg-white dark:bg-slate-950 py-5 text-center text-xs text-slate-500 transition-colors">
          <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-400">LedgerPulse</span>
              <span>·</span>
              <span className="text-slate-600 dark:text-slate-500">Daily, Monthly & Recurring Financial Intelligence</span>
            </div>

            <div className="flex items-center gap-4 text-slate-600 dark:text-slate-500 flex-wrap justify-center">
              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(true)}
                className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors flex items-center gap-1"
                title="Keyboard Shortcuts (?)"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>Shortcuts</span>
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => handleOpenPdfModal('monthly')}
                className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors flex items-center gap-1 font-medium"
              >
                <FileDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Export PDF</span>
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={handleExportCsvAction}
                className="hover:text-slate-900 dark:hover:text-slate-300 transition-colors"
              >
                Export CSV
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => exportToJson(expenses, budgetSettings, recurringRules)}
                className="hover:text-slate-900 dark:hover:text-slate-300 transition-colors"
              >
                Backup JSON
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={handleResetData}
                className="hover:text-slate-900 dark:hover:text-slate-300 transition-colors"
              >
                Reset Data
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Expense Modal (Add / Edit) */}
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        onSave={handleSaveExpense}
        editingExpense={editingExpense}
        defaultDate={addExpenseDefaultDate}
        budgetSettings={budgetSettings}
        recentMerchants={recentMerchants}
        availableTags={availableTags}
        expenses={expenses}
      />

      {/* Budget & Target Modal */}
      <BudgetModal
        isOpen={isBudgetModalOpen}
        onClose={() => setIsBudgetModalOpen(false)}
        budgetSettings={budgetSettings}
        onSaveSettings={updateBudgetSettings}
        initialTab={budgetModalInitialTab}
        expenses={expenses}
        selectedYearMonth={selectedYearMonth}
        recurringRules={recurringRules}
        onSaveRecurringRule={handleSaveRecurringRule}
      />

      {/* Spending Statement PDF Export Modal */}
      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        expenses={expenses}
        budgetSettings={budgetSettings}
        initialPeriod={pdfModalInitialPeriod}
        initialYearMonth={pdfModalInitialYearMonth}
        onExportSuccess={(filename, count, total) => {
          showToast(`Downloaded ${filename} (${count} records, ${formatCurrency(total, budgetSettings.currency)})`, 'success');
        }}
      />

      {/* Power-User Keyboard Shortcuts Guide Modal */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      {/* Toast Notification Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-md w-[calc(100%-2.5rem)] sm:w-auto pointer-events-none"
          role="region"
          aria-live="polite"
          aria-label="Notifications"
        >
          {toasts.map((t) => {
            const borderTone =
              t.type === 'error'
                ? 'border-rose-300 dark:border-rose-700/80'
                : t.type === 'warning'
                ? 'border-amber-300 dark:border-amber-700/80'
                : 'border-slate-200 dark:border-slate-700';

            return (
              <div
                key={t.id}
                className={`pointer-events-auto flex items-center gap-3 bg-white dark:bg-slate-900 border ${borderTone} text-slate-900 dark:text-white text-xs px-4 py-3 rounded-xl shadow-2xl transition-all`}
              >
                {t.type === 'success' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                )}
                {t.type === 'info' && (
                  <Info className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0" />
                )}
                {t.type === 'warning' && (
                  <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                )}
                {t.type === 'error' && (
                  <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                )}

                <span className="font-medium leading-snug">{t.message}</span>

                {t.undoAction && (
                  <button
                    type="button"
                    onClick={() => {
                      t.undoAction?.();
                      dismissToast(t.id);
                    }}
                    className="ml-auto px-2 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-800 rounded transition-colors shrink-0"
                  >
                    Undo
                  </button>
                )}

                {t.onAction && t.actionLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      t.onAction?.();
                      dismissToast(t.id);
                    }}
                    className="ml-auto px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded transition-colors shrink-0"
                  >
                    {t.actionLabel}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white ml-1 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
