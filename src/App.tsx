import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
import { flushSync } from 'react-dom';
import { Sidebar, AppTab } from './components/Sidebar';
import { TopNav } from './components/TopNav';
import { DailyTracker } from './components/DailyTracker';
import type { ImportModalTab } from './components/DataImportModal';

const MonthlyTracker = lazy(() =>
  import('./components/MonthlyTracker').then((m) => ({ default: m.MonthlyTracker }))
);
const ExpenseList = lazy(() =>
  import('./components/ExpenseList').then((m) => ({ default: m.ExpenseList }))
);
const RecurringView = lazy(() =>
  import('./components/RecurringView').then((m) => ({ default: m.RecurringView }))
);
const SavingsGoalsTracker = lazy(() =>
  import('./components/SavingsGoalsTracker').then((m) => ({ default: m.SavingsGoalsTracker }))
);
const InsightsView = lazy(() =>
  import('./components/InsightsView').then((m) => ({ default: m.InsightsView }))
);
const ExpenseModal = lazy(() =>
  import('./components/ExpenseModal').then((m) => ({ default: m.ExpenseModal }))
);
const BudgetModal = lazy(() =>
  import('./components/BudgetModal').then((m) => ({ default: m.BudgetModal }))
);
const PdfExportModal = lazy(() =>
  import('./components/PdfExportModal').then((m) => ({ default: m.PdfExportModal }))
);
const DataImportModal = lazy(() =>
  import('./components/DataImportModal').then((m) => ({ default: m.DataImportModal }))
);
const KeyboardShortcutsModal = lazy(() =>
  import('./components/KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal }))
);
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useDialog } from './hooks/useDialog';
import { useBudgetThresholdMonitor } from './hooks/useBudgetThresholdMonitor';
import { MotionConfig } from 'motion/react';
import { PdfReportPeriod } from './utils/pdfGenerator';
import { getExpenseDuplicateKey } from './utils/importer';
import { Expense, BudgetSettings, RecurringRule } from './types';
import {
  loadExpenses,
  saveExpenses,
  loadBudgetSettings,
  saveBudgetSettings,
  loadRecurringRules,
  saveRecurringRules,
  getFreshSampleExpenses,
  getFreshInitialRecurringRules,
  getFreshDefaultBudgetSettings,
  exportToCsv,
  exportToJson,
} from './utils/storage';
import { processRecurringRules } from './utils/recurring';
import { formatCurrency, getTodayDateStr, getCurrentYearMonth } from './utils/formatters';
import { CheckCircle2, Info, AlertCircle, AlertTriangle, X, Search } from 'lucide-react';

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

  // Date State (Defaults to live local today)
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(() => getCurrentYearMonth());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateStr());

  // Modals & Drawers
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [budgetModalInitialTab, setBudgetModalInitialTab] = useState<'budget' | 'goals' | 'assistant'>('budget');
  const [addExpenseDefaultDate, setAddExpenseDefaultDate] = useState<string>(() => getTodayDateStr());

  // PDF Export Modal State
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfModalInitialPeriod, setPdfModalInitialPeriod] = useState<PdfReportPeriod>('monthly');
  const [pdfModalInitialYearMonth, setPdfModalInitialYearMonth] = useState<string>(() => getCurrentYearMonth());

  // Data Import / Backup Restore Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importModalInitialTab, setImportModalInitialTab] = useState<ImportModalTab>('csv');

  // Keyboard Shortcuts Modal, Reset Confirm Modal & Global Search Ref
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const resetDialogRef = useDialog(isResetConfirmOpen, () => setIsResetConfirmOpen(false));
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

  const themeRef = useRef<'dark' | 'light'>(theme);
  themeRef.current = theme;
  const themeSwitchRafRef = useRef<number | null>(null);
  const themeFallbackTimerRef = useRef<number | null>(null);
  const activeViewTransitionRef = useRef<{
    ready: Promise<void>;
    finished: Promise<void>;
    skipTransition?: () => void;
  } | null>(null);

  // Sync initial theme class on mount
  useEffect(() => {
    try {
      if (themeRef.current === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch (e) {
      console.warn('Failed to sync initial theme preference:', e);
    }
    return () => {
      if (themeSwitchRafRef.current !== null) {
        cancelAnimationFrame(themeSwitchRafRef.current);
      }
      if (themeFallbackTimerRef.current !== null) {
        window.clearTimeout(themeFallbackTimerRef.current);
      }
      activeViewTransitionRef.current?.skipTransition?.();
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const nextTheme: 'dark' | 'light' = themeRef.current === 'dark' ? 'light' : 'dark';
    themeRef.current = nextTheme;
    const root = document.documentElement;

    if (themeSwitchRafRef.current !== null) {
      cancelAnimationFrame(themeSwitchRafRef.current);
      themeSwitchRafRef.current = null;
    }
    if (themeFallbackTimerRef.current !== null) {
      window.clearTimeout(themeFallbackTimerRef.current);
      themeFallbackTimerRef.current = null;
    }

    const applyThemeDom = () => {
      if (nextTheme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
      try {
        localStorage.setItem('ledgerpulse_theme_v1', nextTheme);
      } catch (e) {
        console.warn('Failed to persist theme preference:', e);
      }
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const docWithViewTransition = document as Document & {
      startViewTransition?: (updateCallback: () => void) => {
        ready: Promise<void>;
        finished: Promise<void>;
        skipTransition?: () => void;
      };
    };

    if (!prefersReducedMotion && typeof docWithViewTransition.startViewTransition === 'function') {
      // Cancel any mid-flight transition so rapid toggles remain responsive
      if (activeViewTransitionRef.current) {
        try {
          activeViewTransitionRef.current.skipTransition?.();
        } catch {
          // Ignore if already settled
        }
        activeViewTransitionRef.current = null;
      }

      root.classList.remove('theme-transition-fallback');
      root.classList.add('theme-switching');

      const transition = docWithViewTransition.startViewTransition(() => {
        applyThemeDom();
        flushSync(() => {
          setTheme(nextTheme);
        });
      });

      activeViewTransitionRef.current = transition;

      // Once the new DOM texture is captured and GPU blend begins, restore normal hover transitions
      transition.ready
        .catch(() => undefined)
        .finally(() => {
          if (activeViewTransitionRef.current === transition) {
            root.classList.remove('theme-switching');
          }
        });

      transition.finished
        .catch(() => undefined)
        .finally(() => {
          if (activeViewTransitionRef.current === transition) {
            root.classList.remove('theme-switching');
            activeViewTransitionRef.current = null;
          }
        });
      return;
    }

    if (prefersReducedMotion) {
      root.classList.add('theme-switching');
      applyThemeDom();
      setTheme(nextTheme);
      themeSwitchRafRef.current = requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
        themeSwitchRafRef.current = null;
      });
      return;
    }

    // Fallback for browsers without View Transitions API
    root.classList.add('theme-transition-fallback');
    applyThemeDom();
    setTheme(nextTheme);
    themeFallbackTimerRef.current = window.setTimeout(() => {
      root.classList.remove('theme-transition-fallback');
      themeFallbackTimerRef.current = null;
    }, 150);
  }, []);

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
      getTodayDateStr()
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

  // Refs for stable callbacks so memoized views skip re-renders on theme/toast changes
  const expensesRef = useRef(expenses);
  expensesRef.current = expenses;
  const budgetSettingsRef = useRef(budgetSettings);
  budgetSettingsRef.current = budgetSettings;
  const recurringRulesRef = useRef(recurringRules);
  recurringRulesRef.current = recurringRules;
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const selectedYearMonthRef = useRef(selectedYearMonth);
  selectedYearMonthRef.current = selectedYearMonth;
  const currentTabRef = useRef(currentTab);
  currentTabRef.current = currentTab;

  // Toast ref so save helpers can report quota errors without hook-order cycles
  const notifyStorageErrorRef = useRef<(kind: 'quota' | 'unknown') => void>(() => {});

  // Update Expenses helper
  const updateExpenses = useCallback((newExpenses: Expense[]) => {
    setExpenses(newExpenses);
    const res = saveExpenses(newExpenses);
    if (!res.ok) notifyStorageErrorRef.current(res.error);
  }, []);

  // Update Recurring Rules helper
  const updateRecurringRules = useCallback((newRules: RecurringRule[]) => {
    setRecurringRules(newRules);
    const res = saveRecurringRules(newRules);
    if (!res.ok) notifyStorageErrorRef.current(res.error);
  }, []);

  const dismissToast = useCallback((id: number) => {
    const existingTimer = toastTimersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((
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
  }, [dismissToast]);

  const updateBudgetSettings = useCallback((newSettings: BudgetSettings) => {
    setBudgetSettings(newSettings);
    const res = saveBudgetSettings(newSettings);
    if (!res.ok) {
      notifyStorageErrorRef.current(res.error);
      return;
    }
    showToast('Budget settings updated successfully', 'success');
  }, [showToast]);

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

  // Handlers for Expenses (stable via useCallback)
  const handleOpenAddExpense = useCallback((datePreset?: string) => {
    setEditingExpense(null);
    setAddExpenseDefaultDate(datePreset || selectedDateRef.current || getTodayDateStr());
    setIsExpenseModalOpen(true);
  }, []);

  const handleOpenEditExpense = useCallback((expense: Expense) => {
    setEditingExpense(expense);
    setIsExpenseModalOpen(true);
  }, []);

  const handleSaveExpense = useCallback((
    expenseData: Omit<Expense, 'id'>,
    existingId?: string
  ) => {
    const currExpenses = expensesRef.current;
    const currBudget = budgetSettingsRef.current;
    const currRules = recurringRulesRef.current;

    if (existingId) {
      const updated = currExpenses.map((e) =>
        e.id === existingId ? { ...expenseData, id: existingId } : e
      );
      updateExpenses(updated);
      showToast(`Updated expense: ${expenseData.merchant}`, 'success');
    } else {
      const newExpense: Expense = {
        ...expenseData,
        id: `exp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      };
      const updated = [newExpense, ...currExpenses];
      updateExpenses(updated);
      showToast(
        `Logged ${formatCurrency(newExpense.amount, currBudget.currency)} at ${newExpense.merchant}`,
        'success'
      );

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
        const updatedRules = [newRule, ...currRules];
        updateRecurringRules(updatedRules);
      }
    }
  }, [updateExpenses, updateRecurringRules, showToast]);

  const handleQuickLogExpense = useCallback((expenseData: Omit<Expense, 'id'>) => {
    const currExpenses = expensesRef.current;
    const currBudget = budgetSettingsRef.current;
    const newExpense: Expense = {
      ...expenseData,
      id: `exp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    };
    const previousList = [...currExpenses];
    const updated = [newExpense, ...currExpenses];
    updateExpenses(updated);

    showToast(
      `Quick-logged ${expenseData.merchant} (${formatCurrency(expenseData.amount, currBudget.currency)})`,
      'success',
      () => {
        updateExpenses(previousList);
        showToast(`Undid quick-log of ${expenseData.merchant}`, 'info');
      }
    );
  }, [updateExpenses, showToast]);

  const handleDeleteExpense = useCallback((id: string) => {
    const currExpenses = expensesRef.current;
    const currBudget = budgetSettingsRef.current;
    const expenseToDelete = currExpenses.find((e) => e.id === id);
    if (!expenseToDelete) return;

    const previousList = [...currExpenses];
    const updated = currExpenses.filter((e) => e.id !== id);
    updateExpenses(updated);

    showToast(
      `Removed ${expenseToDelete.merchant} (${formatCurrency(expenseToDelete.amount, currBudget.currency)})`,
      'info',
      () => {
        updateExpenses(previousList);
        showToast('Expense restored', 'success');
      }
    );
  }, [updateExpenses, showToast]);

  // Handlers for Recurring Rules
  const handleSaveRecurringRule = useCallback((
    ruleData: Omit<RecurringRule, 'id' | 'createdAt'>,
    existingId?: string
  ): RecurringRule => {
    const currRules = recurringRulesRef.current;
    const currExpenses = expensesRef.current;

    if (existingId) {
      let savedRule: RecurringRule | undefined;
      const updated = currRules.map((r) => {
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
      const updated = [newRule, ...currRules];
      updateRecurringRules(updated);

      const { newExpenses, generatedCount } = processRecurringRules(
        [newRule],
        currExpenses,
        getTodayDateStr()
      );
      if (generatedCount > 0) {
        updateExpenses([...newExpenses, ...currExpenses]);
      }

      showToast(
        `Created ${newRule.frequency} schedule for ${newRule.merchant}`,
        'success'
      );
      return newRule;
    }
  }, [updateRecurringRules, updateExpenses, showToast]);

  notifyStorageErrorRef.current = (kind: 'quota' | 'unknown') => {
    showToast(
      kind === 'quota'
        ? 'Browser storage is full — changes could not be saved. Export a JSON backup or remove old receipt photos.'
        : 'Could not save changes to browser storage. Consider exporting a JSON backup.',
      'error',
      undefined,
      {
        actionLabel: 'Backup JSON',
        onAction: () =>
          exportToJson(expensesRef.current, budgetSettingsRef.current, recurringRulesRef.current),
        durationMs: 12000,
      }
    );
  };

  const handleDeleteRecurringRule = useCallback((id: string) => {
    const currRules = recurringRulesRef.current;
    const rule = currRules.find((r) => r.id === id);
    if (!rule) return;
    const updated = currRules.filter((r) => r.id !== id);
    updateRecurringRules(updated);
    showToast(
      `Deleted recurring rule for ${rule.merchant}`,
      'info',
      () => {
        updateRecurringRules(currRules);
      }
    );
  }, [updateRecurringRules, showToast]);

  const handleToggleRecurringActive = useCallback((id: string) => {
    const currRules = recurringRulesRef.current;
    const updated = currRules.map((r) =>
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
  }, [updateRecurringRules, showToast]);

  const handleManualTriggerRecurring = useCallback(() => {
    const currRules = recurringRulesRef.current;
    const currExpenses = expensesRef.current;
    const { newExpenses, generatedCount, updatedRules } = processRecurringRules(
      currRules,
      currExpenses,
      getTodayDateStr()
    );

    if (generatedCount > 0) {
      updateExpenses([...newExpenses, ...currExpenses]);
      updateRecurringRules(updatedRules);
      showToast(
        `Successfully generated ${generatedCount} recurring ${generatedCount === 1 ? 'entry' : 'entries'}`,
        'success'
      );
    } else {
      showToast('All recurring schedules are up to date. No entries needed.', 'info');
    }
  }, [updateExpenses, updateRecurringRules, showToast]);

  const handleExportCsvAction = useCallback(() => {
    exportToCsv(expensesRef.current, budgetSettingsRef.current.currency);
    showToast('Exported expense ledger with tags and repeats to CSV', 'success');
  }, [showToast]);

  const handleResetData = useCallback(() => {
    setIsResetConfirmOpen(true);
  }, []);

  const handleConfirmResetData = useCallback(() => {
    const freshExpenses = getFreshSampleExpenses();
    const freshRules = getFreshInitialRecurringRules();
    const freshBudget = getFreshDefaultBudgetSettings();
    resetThresholdAlerts();
    updateExpenses(freshExpenses);
    updateRecurringRules(freshRules);
    setBudgetSettings(freshBudget);
    const budgetRes = saveBudgetSettings(freshBudget);
    if (!budgetRes.ok) notifyStorageErrorRef.current(budgetRes.error);
    setSelectedYearMonth(getCurrentYearMonth());
    setSelectedDate(getTodayDateStr());
    setIsResetConfirmOpen(false);
    showToast('Reset to fresh sample data anchored to today', 'info');
  }, [resetThresholdAlerts, updateExpenses, updateRecurringRules, showToast]);

  const handleSelectYearMonth = useCallback((ym: string) => {
    setSelectedYearMonth(ym);
    if (!selectedDateRef.current.startsWith(ym)) {
      setSelectedDate(`${ym}-01`);
    }
  }, []);

  const handleSelectDate = useCallback((dateStr: string) => {
    setSelectedDate(dateStr);
    const ym = dateStr.slice(0, 7);
    if (ym !== selectedYearMonthRef.current) {
      setSelectedYearMonth(ym);
    }
  }, []);

  const handleOpenBudgetModal = useCallback((tab: 'budget' | 'goals' | 'assistant' = 'budget') => {
    setBudgetModalInitialTab(tab);
    setIsBudgetModalOpen(true);
  }, []);

  const handleOpenPdfModal = useCallback((period: PdfReportPeriod = 'monthly', yearMonth?: string) => {
    setPdfModalInitialPeriod(period);
    if (yearMonth) {
      setPdfModalInitialYearMonth(yearMonth);
    } else {
      setPdfModalInitialYearMonth(selectedYearMonthRef.current || getCurrentYearMonth());
    }
    setIsPdfModalOpen(true);
  }, []);

  const handleToggleSidebarCollapse = useCallback(() => {
    setIsSidebarCollapsed((prev) => !prev);
  }, []);

  const handleOpenMobileSidebar = useCallback(() => {
    setIsMobileSidebarOpen(true);
  }, []);

  const handleCloseMobileSidebar = useCallback(() => {
    setIsMobileSidebarOpen(false);
  }, []);

  const handleOpenDefaultAddExpense = useCallback(() => {
    handleOpenAddExpense();
  }, [handleOpenAddExpense]);

  const handleOpenDefaultBudgetModal = useCallback(() => {
    handleOpenBudgetModal('budget');
  }, [handleOpenBudgetModal]);

  const handleOpenDefaultPdfModal = useCallback(() => {
    handleOpenPdfModal('monthly');
  }, [handleOpenPdfModal]);

  const handleMonthlyPdfExport = useCallback((p?: PdfReportPeriod, ym?: string) => {
    handleOpenPdfModal(p || 'monthly', ym);
  }, [handleOpenPdfModal]);

  const handleOpenShortcuts = useCallback(() => {
    setIsShortcutsModalOpen(true);
  }, []);

  const handleCloseShortcuts = useCallback(() => {
    setIsShortcutsModalOpen(false);
  }, []);

  const handleCloseExpenseModal = useCallback(() => {
    setIsExpenseModalOpen(false);
  }, []);

  const handleCloseBudgetModal = useCallback(() => {
    setIsBudgetModalOpen(false);
  }, []);

  const handleClosePdfModal = useCallback(() => {
    setIsPdfModalOpen(false);
  }, []);

  const handleOpenImportModal = useCallback((tab: ImportModalTab = 'csv') => {
    setImportModalInitialTab(tab);
    setIsImportModalOpen(true);
  }, []);

  const handleOpenDefaultImportModal = useCallback(() => {
    handleOpenImportModal('csv');
  }, [handleOpenImportModal]);

  const handleOpenJsonRestoreModal = useCallback(() => {
    handleOpenImportModal('json');
  }, [handleOpenImportModal]);

  const handleCloseImportModal = useCallback(() => {
    setIsImportModalOpen(false);
  }, []);

  const handleImportExpenses = useCallback(
    (newExpenses: Expense[], sourceLabel: string) => {
      if (newExpenses.length === 0) return;
      const prevExpenses = expensesRef.current;
      const merged = [...newExpenses, ...prevExpenses];
      updateExpenses(merged);
      showToast(
        `Imported ${newExpenses.length} ${newExpenses.length === 1 ? 'transaction' : 'transactions'} from ${sourceLabel}`,
        'success',
        () => {
          updateExpenses(prevExpenses);
          showToast('Undid CSV import', 'info');
        },
        { durationMs: 7000 }
      );
    },
    [updateExpenses, showToast]
  );

  const handleRestoreBackup = useCallback(
    (
      payload: {
        expenses: Expense[];
        recurringRules: RecurringRule[];
        budgetSettings: Partial<BudgetSettings> | null;
      },
      mode: 'merge' | 'replace'
    ) => {
      const prevExpenses = expensesRef.current;
      const prevRules = recurringRulesRef.current;
      const prevBudget = budgetSettingsRef.current;

      const applyBudgetSilent = (next: BudgetSettings) => {
        setBudgetSettings(next);
        const res = saveBudgetSettings(next);
        if (!res.ok) notifyStorageErrorRef.current(res.error);
      };

      let message = '';

      if (mode === 'replace') {
        updateExpenses(payload.expenses);
        updateRecurringRules(payload.recurringRules);
        if (payload.budgetSettings) {
          applyBudgetSilent({
            ...prevBudget,
            ...payload.budgetSettings,
          });
        }
        message = `Restored backup (${payload.expenses.length} expenses, ${payload.recurringRules.length} recurring rules)`;
      } else {
        const seenKeys = new Set(
          prevExpenses.map((e) => getExpenseDuplicateKey(e.date, e.merchant, e.amount))
        );
        const uniqueNewExpenses: Expense[] = [];
        for (const item of payload.expenses) {
          const key = getExpenseDuplicateKey(item.date, item.merchant, item.amount);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            uniqueNewExpenses.push(item);
          }
        }
        const mergedExpenses = [...uniqueNewExpenses, ...prevExpenses];
        updateExpenses(mergedExpenses);

        const existingRuleIds = new Set(prevRules.map((r) => r.id));
        const uniqueNewRules = payload.recurringRules.filter((r) => !existingRuleIds.has(r.id));
        const mergedRules = [...prevRules, ...uniqueNewRules];
        if (uniqueNewRules.length > 0) {
          updateRecurringRules(mergedRules);
        }

        let addedGoalsCount = 0;
        const incomingGoals = payload.budgetSettings?.savingsGoals;
        if (Array.isArray(incomingGoals) && incomingGoals.length > 0) {
          const existingGoals = prevBudget.savingsGoals || [];
          const existingGoalIds = new Set(existingGoals.map((g) => g.id));
          const uniqueNewGoals = incomingGoals.filter((g) => !existingGoalIds.has(g.id));
          if (uniqueNewGoals.length > 0) {
            addedGoalsCount = uniqueNewGoals.length;
            applyBudgetSilent({
              ...prevBudget,
              savingsGoals: [...existingGoals, ...uniqueNewGoals],
            });
          }
        }

        const parts = [`${uniqueNewExpenses.length} expenses`];
        if (uniqueNewRules.length > 0) parts.push(`${uniqueNewRules.length} rules`);
        if (addedGoalsCount > 0) parts.push(`${addedGoalsCount} goals`);
        message = `Merged backup (+${parts.join(', ')})`;
      }

      showToast(
        message,
        'success',
        () => {
          updateExpenses(prevExpenses);
          updateRecurringRules(prevRules);
          applyBudgetSilent(prevBudget);
          showToast('Restored previous data snapshot', 'info');
        },
        { durationMs: 8000 }
      );
    },
    [updateExpenses, updateRecurringRules, showToast]
  );

  const handlePdfExportSuccess = useCallback((filename: string, count: number, total: number) => {
    showToast(
      `Downloaded ${filename} (${count} records, ${formatCurrency(total, budgetSettingsRef.current.currency)})`,
      'success'
    );
  }, [showToast]);

  const isAnyModalOpen =
    isExpenseModalOpen ||
    isBudgetModalOpen ||
    isPdfModalOpen ||
    isImportModalOpen ||
    isShortcutsModalOpen ||
    isResetConfirmOpen;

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
      } else if (isImportModalOpen) {
        setIsImportModalOpen(false);
      } else if (isMobileSidebarOpen) {
        setIsMobileSidebarOpen(false);
      }
    },
  });

  const activeRecurringRulesCount = useMemo(
    () => recurringRules.filter((r) => r.isActive).length,
    [recurringRules]
  );

  const activeGoalsCount = useMemo(
    () => (budgetSettings.savingsGoals || []).length,
    [budgetSettings.savingsGoals]
  );

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex font-sans antialiased selection:bg-emerald-500/20 selection:text-emerald-700 dark:selection:text-emerald-300">
      {/* Collapsible Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={handleCloseMobileSidebar}
        onOpenBudgetModal={handleOpenDefaultBudgetModal}
        onExportCsv={handleExportCsvAction}
        onOpenImport={handleOpenDefaultImportModal}
        onOpenPdfExport={handleOpenDefaultPdfModal}
        onResetData={handleResetData}
        budgetSettings={budgetSettings}
        activeRecurringRulesCount={activeRecurringRulesCount}
        activeGoalsCount={activeGoalsCount}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Contextual Nav with Global Search & Primary Add Action */}
        <TopNav
          currentTab={currentTab}
          onOpenMobileSidebar={handleOpenMobileSidebar}
          onOpenAddExpense={handleOpenDefaultAddExpense}
          currency={budgetSettings.currency}
          searchQuery={globalSearchQuery}
          onSearchChange={setGlobalSearchQuery}
          matchingCount={filteredExpenses.length}
          totalCount={expenses.length}
          filteredExpenses={filteredExpenses}
          onNavigateToTab={setCurrentTab}
          searchInputRef={globalSearchInputRef}
          onOpenShortcuts={handleOpenShortcuts}
        />

        {/* Global Filter Active Indicator Bar */}
        {globalSearchQuery.trim() && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800/60 px-4 sm:px-6 lg:px-8 py-2 text-xs flex items-center justify-between gap-3">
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
          <Suspense
            fallback={
              <div className="space-y-4 animate-pulse" role="status" aria-label="Loading view">
                <div className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
                <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
              </div>
            }
          >
          {currentTab === 'daily' && (
            <DailyTracker
              expenses={filteredExpenses}
              selectedYearMonth={selectedYearMonth}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              budgetSettings={budgetSettings}
              onAddExpenseForDate={handleOpenAddExpense}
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
              onOpenPdfExport={handleMonthlyPdfExport}
              recurringRules={recurringRules}
            />
          )}

          {currentTab === 'ledger' && (
            <ExpenseList
              expenses={filteredExpenses}
              budgetSettings={budgetSettings}
              onEditExpense={handleOpenEditExpense}
              onDeleteExpense={handleDeleteExpense}
              onAddExpense={handleOpenDefaultAddExpense}
              onExportCsv={handleExportCsvAction}
              onOpenImportCsv={handleOpenDefaultImportModal}
              onOpenPdfExport={handleOpenDefaultPdfModal}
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
              expenses={filteredExpenses}
              budgetSettings={budgetSettings}
              onUpdateBudgetSettings={updateBudgetSettings}
              selectedYearMonth={selectedYearMonth}
              recurringRules={recurringRules}
              onSaveRecurringRule={handleSaveRecurringRule}
            />
          )}

          {currentTab === 'insights' && (
            <InsightsView
              expenses={filteredExpenses}
              budgetSettings={budgetSettings}
              selectedYearMonth={selectedYearMonth}
              onSelectYearMonth={handleSelectYearMonth}
              onOpenBudgetModal={handleOpenBudgetModal}
              recurringRules={recurringRules}
            />
          )}
          </Suspense>
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-900 bg-white dark:bg-slate-950 py-5 text-center text-xs text-slate-500">
          <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-400">LedgerPulse</span>
              <span>·</span>
              <span className="text-slate-600 dark:text-slate-400">Daily, Monthly & Recurring Financial Intelligence</span>
            </div>

            <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400 flex-wrap justify-center">
              <button
                type="button"
                onClick={() => exportToJson(expensesRef.current, budgetSettingsRef.current, recurringRulesRef.current)}
                className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
              >
                Backup JSON
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={handleOpenJsonRestoreModal}
                className="hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                Restore JSON
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Expense Modal (Add / Edit) */}
      {isExpenseModalOpen && (
        <Suspense fallback={null}>
          <ExpenseModal
            isOpen={isExpenseModalOpen}
            onClose={handleCloseExpenseModal}
            onSave={handleSaveExpense}
            editingExpense={editingExpense}
            defaultDate={addExpenseDefaultDate}
            budgetSettings={budgetSettings}
            recentMerchants={recentMerchants}
            availableTags={availableTags}
            expenses={expenses}
          />
        </Suspense>
      )}

      {/* Budget & Target Modal */}
      {isBudgetModalOpen && (
        <Suspense fallback={null}>
          <BudgetModal
            isOpen={isBudgetModalOpen}
            onClose={handleCloseBudgetModal}
            budgetSettings={budgetSettings}
            onSaveSettings={updateBudgetSettings}
            initialTab={budgetModalInitialTab}
            expenses={expenses}
            selectedYearMonth={selectedYearMonth}
            recurringRules={recurringRules}
            onSaveRecurringRule={handleSaveRecurringRule}
          />
        </Suspense>
      )}

      {/* Spending Statement PDF Export Modal */}
      {isPdfModalOpen && (
        <Suspense fallback={null}>
          <PdfExportModal
            isOpen={isPdfModalOpen}
            onClose={handleClosePdfModal}
            expenses={expenses}
            budgetSettings={budgetSettings}
            initialPeriod={pdfModalInitialPeriod}
            initialYearMonth={pdfModalInitialYearMonth}
            onExportSuccess={handlePdfExportSuccess}
          />
        </Suspense>
      )}

      {/* CSV Bank Statement Import & JSON Backup Restore Modal */}
      {isImportModalOpen && (
        <Suspense fallback={null}>
          <DataImportModal
            isOpen={isImportModalOpen}
            onClose={handleCloseImportModal}
            initialTab={importModalInitialTab}
            existingExpenses={expenses}
            budgetSettings={budgetSettings}
            onImportExpenses={handleImportExpenses}
            onRestoreBackup={handleRestoreBackup}
          />
        </Suspense>
      )}

      {/* Power-User Keyboard Shortcuts Guide Modal */}
      {isShortcutsModalOpen && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal
            isOpen={isShortcutsModalOpen}
            onClose={handleCloseShortcuts}
          />
        </Suspense>
      )}

      {/* Reset Sample Data Confirmation Modal */}
      {isResetConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs"
          onClick={() => setIsResetConfirmOpen(false)}
        >
          <div
            ref={resetDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-data-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="reset-data-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Reset All Data to Sample Values?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  This replaces all expenses, attached receipts, recurring schedules, and budget targets with fresh sample data. Export a JSON backup first if you want to keep your records.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() =>
                  exportToJson(expensesRef.current, budgetSettingsRef.current, recurringRulesRef.current)
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors mr-auto"
              >
                Backup JSON First
              </button>
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetData}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg transition-colors"
              >
                Reset Data
              </button>
            </div>
          </div>
        </div>
      )}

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
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white ml-1 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
    </MotionConfig>
  );
}
