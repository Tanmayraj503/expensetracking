import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  FileJson,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Check,
  ArrowRight,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { BudgetSettings, Expense, ExpenseCategory, PaymentMethod, RecurringRule } from '../types';
import { CATEGORIES, PAYMENT_METHODS } from '../data/sampleExpenses';
import { formatCurrency } from '../utils/formatters';
import {
  MAX_IMPORT_FILE_BYTES,
  CsvColumnMapping,
  CsvImportOptions,
  ParsedJsonBackup,
  parseCsvText,
  detectCsvColumnMapping,
  buildCsvPreviewRows,
  parseJsonBackup,
} from '../utils/importer';

export type ImportModalTab = 'csv' | 'json';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ImportModalTab;
  existingExpenses: Expense[];
  budgetSettings: BudgetSettings;
  onImportExpenses: (newExpenses: Expense[], sourceLabel: string) => void;
  onRestoreBackup: (
    payload: {
      expenses: Expense[];
      recurringRules: RecurringRule[];
      budgetSettings: Partial<BudgetSettings> | null;
    },
    mode: 'merge' | 'replace'
  ) => void;
}

const COLUMN_FIELDS: Array<{ key: keyof CsvColumnMapping; label: string; required?: boolean }> = [
  { key: 'date', label: 'Date', required: true },
  { key: 'merchant', label: 'Merchant / Description', required: true },
  { key: 'amount', label: 'Amount (Single Column)' },
  { key: 'debit', label: 'Debit / Outflow Column' },
  { key: 'credit', label: 'Credit / Deposit Column' },
  { key: 'category', label: 'Category' },
  { key: 'paymentMethod', label: 'Payment Method' },
  { key: 'time', label: 'Time' },
  { key: 'notes', label: 'Notes / Memo' },
  { key: 'tags', label: 'Tags / Labels' },
];

export const DataImportModal: React.FC<DataImportModalProps> = React.memo(({
  isOpen,
  onClose,
  initialTab = 'csv',
  existingExpenses,
  budgetSettings,
  onImportExpenses,
  onRestoreBackup,
}) => {
  const [activeTab, setActiveTab] = useState<ImportModalTab>(initialTab);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');

  // CSV State
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    date: -1,
    merchant: -1,
    amount: -1,
    debit: -1,
    credit: -1,
    category: -1,
    paymentMethod: -1,
    time: -1,
    notes: -1,
    tags: -1,
  });
  const [options, setOptions] = useState<CsvImportOptions>({
    negativeMeansExpense: false,
    skipCredits: true,
    skipDuplicates: true,
    defaultPaymentMethod: 'Credit Card',
  });
  const [rowSelectionOverrides, setRowSelectionOverrides] = useState<Record<number, boolean>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, ExpenseCategory>>({});
  const [showMappingPanel, setShowMappingPanel] = useState(true);

  // JSON Backup State
  const [parsedBackup, setParsedBackup] = useState<ParsedJsonBackup | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currency = budgetSettings.currency;

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setFileError(null);
    }
  }, [isOpen, initialTab]);

  const resetLoadedData = () => {
    setFileName('');
    setFileError(null);
    setCsvHeaders([]);
    setCsvRows([]);
    setRowSelectionOverrides({});
    setCategoryOverrides({});
    setParsedBackup(null);
    setRestoreMode('merge');
  };

  // Detect whether a single amount column looks like a bank export (has negative values)
  const autoDetectNegativeMode = (rows: string[][], detected: CsvColumnMapping): boolean => {
    if (detected.amount >= 0) {
      let negCount = 0;
      let posCount = 0;
      rows.slice(0, 40).forEach((r) => {
        const val = (r[detected.amount] || '').trim();
        if (/^-|\(.*\)$/.test(val)) negCount++;
        else if (/\d/.test(val)) posCount++;
      });
      return negCount > 0 && posCount > 0;
    }
    return false;
  };

  const handleFile = async (file: File) => {
    setFileError(null);
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFileError('File exceeds the 10 MB import limit. Please export a smaller date range.');
      return;
    }

    const lowerName = file.name.toLowerCase();
    try {
      const text = await file.text();
      if (lowerName.endsWith('.json') || activeTab === 'json') {
        if (lowerName.endsWith('.csv')) {
          setActiveTab('csv');
        } else {
          const backup = parseJsonBackup(text, existingExpenses);
          setActiveTab('json');
          setFileName(file.name);
          setParsedBackup(backup);
          setRestoreMode('merge');
          return;
        }
      }

      const { headers, rows } = parseCsvText(text);
      if (headers.length === 0 || rows.length === 0) {
        setFileError('No data rows were found in this CSV file.');
        return;
      }

      const detected = detectCsvColumnMapping(headers);
      const hasNegatives = autoDetectNegativeMode(rows, detected);

      setActiveTab('csv');
      setFileName(file.name);
      setCsvHeaders(headers);
      setCsvRows(rows);
      setMapping(detected);
      setRowSelectionOverrides({});
      setCategoryOverrides({});
      setOptions((prev) => ({
        ...prev,
        negativeMeansExpense: hasNegatives,
        skipCredits: hasNegatives || detected.credit >= 0,
      }));
      setShowMappingPanel(
        detected.date === -1 ||
          detected.merchant === -1 ||
          (detected.amount === -1 && detected.debit === -1 && detected.credit === -1)
      );
    } catch (err: any) {
      setFileError(err?.message || 'Could not read the selected file.');
    }
  };

  const previewRows = useMemo(() => {
    if (csvRows.length === 0) return [];
    const base = buildCsvPreviewRows(csvRows, mapping, existingExpenses, options);
    return base.map((r) => ({
      ...r,
      category: categoryOverrides[r.rowIndex] ?? r.category,
      selected:
        r.status === 'valid'
          ? rowSelectionOverrides[r.rowIndex] !== undefined
            ? rowSelectionOverrides[r.rowIndex]
            : r.selected
          : false,
    }));
  }, [csvRows, mapping, existingExpenses, options, rowSelectionOverrides, categoryOverrides]);

  const csvStats = useMemo(() => {
    let validCount = 0;
    let selectedCount = 0;
    let duplicateCount = 0;
    let creditCount = 0;
    let invalidCount = 0;
    let selectedTotal = 0;

    for (const r of previewRows) {
      if (r.status === 'valid') {
        validCount++;
        if (r.isDuplicate) duplicateCount++;
        if (r.selected) {
          selectedCount++;
          selectedTotal += r.amount;
        }
      } else if (r.status === 'credit-ignored') {
        creditCount++;
      } else {
        invalidCount++;
      }
    }

    return {
      validCount,
      selectedCount,
      duplicateCount,
      creditCount,
      invalidCount,
      selectedTotal: Math.round(selectedTotal * 100) / 100,
    };
  }, [previewRows]);

  if (!isOpen) return null;

  const hasCsvLoaded = csvRows.length > 0;
  const mappingReady =
    mapping.date >= 0 &&
    mapping.merchant >= 0 &&
    (mapping.amount >= 0 || mapping.debit >= 0 || mapping.credit >= 0);

  const handleToggleAllValid = (checked: boolean) => {
    const next: Record<number, boolean> = {};
    previewRows.forEach((r) => {
      if (r.status === 'valid') {
        next[r.rowIndex] = checked;
      }
    });
    setRowSelectionOverrides(next);
  };

  const handleConfirmCsvImport = () => {
    const toImport: Expense[] = previewRows
      .filter((r) => r.status === 'valid' && r.selected)
      .map((r, idx) => ({
        id: `csv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        amount: r.amount,
        date: r.date,
        time: r.time || '12:00',
        category: r.category,
        merchant: r.merchant,
        paymentMethod: r.paymentMethod,
        notes: r.notes,
        tags: r.tags,
      }));

    if (toImport.length === 0) return;
    onImportExpenses(toImport, fileName || 'CSV file');
    resetLoadedData();
    onClose();
  };

  const handleConfirmJsonRestore = () => {
    if (!parsedBackup) return;
    onRestoreBackup(
      {
        expenses: parsedBackup.expenses,
        recurringRules: parsedBackup.recurringRules,
        budgetSettings: parsedBackup.budgetSettings,
      },
      restoreMode
    );
    resetLoadedData();
    onClose();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-import-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="data-import-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white"
              >
                Import CSV &amp; Restore Backup
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Bring in bank statements with duplicate detection or restore a LedgerPulse JSON backup
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('csv');
                setFileError(null);
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'csv'
                  ? 'border-emerald-500 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Import Bank CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('json');
                setFileError(null);
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === 'json'
                  ? 'border-emerald-500 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Restore JSON Backup</span>
            </button>
          </div>

          {fileName && (
            <button
              type="button"
              onClick={resetLoadedData}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Choose another file</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {fileError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{fileError}</span>
            </div>
          )}

          {/* Hidden File Picker */}
          <input
            ref={fileInputRef}
            type="file"
            accept={activeTab === 'csv' ? '.csv,text/csv' : '.json,application/json'}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
              e.target.value = '';
            }}
          />

          {/* Dropzone (shown when no file loaded for current tab) */}
          {((activeTab === 'csv' && !hasCsvLoaded) || (activeTab === 'json' && !parsedBackup)) && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30'
                  : 'border-slate-300 dark:border-slate-700 hover:border-emerald-500/70 bg-slate-50/70 dark:bg-slate-950/50'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
                {activeTab === 'csv' ? (
                  <FileSpreadsheet className="w-6 h-6" />
                ) : (
                  <FileJson className="w-6 h-6" />
                )}
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {activeTab === 'csv'
                  ? 'Drop your bank or LedgerPulse CSV file here'
                  : 'Drop a LedgerPulse JSON backup file here'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                {activeTab === 'csv'
                  ? 'Columns like Date, Merchant/Description, Amount, Debit/Credit, Category, and Notes are auto-detected for review before importing.'
                  : 'Restores expenses, recurring schedules, budgets, and savings goals saved via Backup JSON. Processed locally in your browser.'}
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="mt-4 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Select {activeTab === 'csv' ? '.CSV' : '.JSON'} File</span>
              </button>
              <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>Files are parsed locally on your device (max 10 MB)</span>
              </div>
            </div>
          )}

          {/* CSV Column Mapping & Preview */}
          {activeTab === 'csv' && hasCsvLoaded && (
            <div className="space-y-4">
              {/* File Summary Bar & Options */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {fileName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      ({csvRows.length} rows, {csvHeaders.length} columns)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMappingPanel((prev) => !prev)}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-emerald-500 transition-colors flex items-center gap-1.5"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>{showMappingPanel ? 'Hide Column Mapping' : 'Edit Column Mapping'}</span>
                  </button>
                </div>

                {/* Column Mapping Grid */}
                {showMappingPanel && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {COLUMN_FIELDS.map((field) => {
                      const val = mapping[field.key];
                      const missingReq = field.required && val === -1;
                      return (
                        <div key={field.key} className="space-y-1">
                          <label
                            className={`block text-[10px] font-semibold uppercase tracking-wide ${
                              missingReq
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {field.label}
                            {field.required ? ' *' : ''}
                          </label>
                          <select
                            value={val}
                            onChange={(e) => {
                              const nextIdx = Number(e.target.value);
                              setMapping((prev) => ({ ...prev, [field.key]: nextIdx }));
                              setRowSelectionOverrides({});
                            }}
                            className={`w-full bg-white dark:bg-slate-900 border rounded-lg px-2 py-1.5 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 ${
                              missingReq
                                ? 'border-rose-400 dark:border-rose-700'
                                : 'border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <option value={-1}>— Not mapped —</option>
                            {csvHeaders.map((h, i) => (
                              <option key={`${h}-${i}`} value={i}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Import Behavior Controls */}
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={options.skipDuplicates}
                      onChange={(e) => {
                        setOptions((prev) => ({ ...prev, skipDuplicates: e.target.checked }));
                        setRowSelectionOverrides({});
                      }}
                      className="rounded border-slate-300 dark:border-slate-700 text-emerald-500 focus:ring-emerald-500"
                    />
                    <span>Skip duplicates (date, merchant, amount)</span>
                  </label>

                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={options.negativeMeansExpense}
                      onChange={(e) => {
                        setOptions((prev) => ({
                          ...prev,
                          negativeMeansExpense: e.target.checked,
                        }));
                        setRowSelectionOverrides({});
                      }}
                      className="rounded border-slate-300 dark:border-slate-700 text-emerald-500 focus:ring-emerald-500"
                    />
                    <span>Negative amounts are expenses</span>
                  </label>

                  {options.negativeMeansExpense && (
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={options.skipCredits}
                        onChange={(e) => {
                          setOptions((prev) => ({ ...prev, skipCredits: e.target.checked }));
                          setRowSelectionOverrides({});
                        }}
                        className="rounded border-slate-300 dark:border-slate-700 text-emerald-500 focus:ring-emerald-500"
                      />
                      <span>Skip deposits / credits</span>
                    </label>
                  )}

                  <div className="flex items-center gap-1.5 ml-auto">
                    <span className="text-[11px] text-slate-500">Default payment:</span>
                    <select
                      value={options.defaultPaymentMethod}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          defaultPaymentMethod: e.target.value as PaymentMethod,
                        }))
                      }
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {!mappingReady && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Please map at least <strong>Date</strong>, <strong>Merchant / Description</strong>, and either <strong>Amount</strong> or <strong>Debit / Credit</strong> columns.
                  </span>
                </div>
              )}

              {/* Stats Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="text-[10px] font-medium uppercase text-emerald-700 dark:text-emerald-400">
                    Selected to Import
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                    {csvStats.selectedCount} rows
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] font-medium uppercase text-slate-500">
                    Total Import Amount
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(csvStats.selectedTotal, currency)}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                  <div className="text-[10px] font-medium uppercase text-amber-700 dark:text-amber-400">
                    Duplicates Detected
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-amber-900 dark:text-amber-200">
                    {csvStats.duplicateCount}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] font-medium uppercase text-slate-500">
                    Skipped / Invalid
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {csvStats.creditCount + csvStats.invalidCount}
                  </div>
                </div>
              </div>

              {/* Preview Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-3 w-9">
                          <input
                            type="checkbox"
                            checked={csvStats.validCount > 0 && csvStats.selectedCount === csvStats.validCount}
                            onChange={(e) => handleToggleAllValid(e.target.checked)}
                            aria-label="Select all valid rows"
                            className="rounded border-slate-300 dark:border-slate-700 text-emerald-500 focus:ring-emerald-500"
                          />
                        </th>
                        <th className="py-2 px-2.5">Date</th>
                        <th className="py-2 px-2.5">Merchant</th>
                        <th className="py-2 px-2.5">Category</th>
                        <th className="py-2 px-2.5 text-right">Amount</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {previewRows.slice(0, 200).map((row) => (
                        <tr
                          key={row.rowIndex}
                          className={
                            row.status !== 'valid'
                              ? 'bg-slate-50/70 dark:bg-slate-950/40 text-slate-400'
                              : row.isDuplicate && !row.selected
                              ? 'bg-amber-50/40 dark:bg-amber-950/15 text-slate-500'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200'
                          }
                        >
                          <td className="py-2 px-3">
                            <input
                              type="checkbox"
                              disabled={row.status !== 'valid'}
                              checked={row.selected}
                              onChange={(e) =>
                                setRowSelectionOverrides((prev) => ({
                                  ...prev,
                                  [row.rowIndex]: e.target.checked,
                                }))
                              }
                              aria-label={`Select row ${row.rowIndex}`}
                              className="rounded border-slate-300 dark:border-slate-700 text-emerald-500 focus:ring-emerald-500 disabled:opacity-40"
                            />
                          </td>
                          <td className="py-2 px-2.5 font-mono whitespace-nowrap">
                            {row.date || row.rawDate || '—'}
                          </td>
                          <td className="py-2 px-2.5 max-w-[200px] truncate font-medium">
                            {row.merchant}
                          </td>
                          <td className="py-2 px-2.5">
                            {row.status === 'valid' ? (
                              <select
                                value={row.category}
                                onChange={(e) =>
                                  setCategoryOverrides((prev) => ({
                                    ...prev,
                                    [row.rowIndex]: e.target.value as ExpenseCategory,
                                  }))
                                }
                                className="bg-transparent border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                              >
                                {CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat} className="bg-white dark:bg-slate-900">
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {row.amount > 0 ? formatCurrency(row.amount, currency) : row.rawAmount || '—'}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {row.status === 'valid' && !row.isDuplicate && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400">
                                New
                              </span>
                            )}
                            {row.status === 'valid' && row.isDuplicate && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
                                Duplicate
                              </span>
                            )}
                            {row.status === 'credit-ignored' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300">
                                Credit
                              </span>
                            )}
                            {row.status === 'invalid' && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                title={row.reason}
                              >
                                {row.reason || 'Invalid'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {previewRows.length > 200 && (
                  <div className="px-3 py-1.5 text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
                    Showing first 200 of {previewRows.length} rows. All {csvStats.selectedCount} selected rows will be imported.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* JSON Backup Preview */}
          {activeTab === 'json' && parsedBackup && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{fileName}</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                      Backup v{parsedBackup.version}
                      {parsedBackup.exportDate
                        ? ` · Exported ${new Date(parsedBackup.exportDate).toLocaleDateString()}`
                        : ''}
                    </span>
                  </div>
                </div>
                {parsedBackup.skippedInvalidCount > 0 && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
                    {parsedBackup.skippedInvalidCount} invalid rows skipped
                  </span>
                )}
              </div>

              {/* Counts Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase font-medium text-slate-500 block">
                    Expenses in Backup
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {parsedBackup.expenses.length}
                  </span>
                  <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                    {parsedBackup.newExpenses.length} new · {parsedBackup.duplicateExpensesCount} dup
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase font-medium text-slate-500 block">
                    Recurring Rules
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {parsedBackup.recurringRules.length}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase font-medium text-slate-500 block">
                    Savings Goals
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {parsedBackup.savingsGoalsCount}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase font-medium text-slate-500 block">
                    Monthly Budget
                  </span>
                  <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {parsedBackup.budgetSettings?.monthlyBudget
                      ? formatCurrency(
                          parsedBackup.budgetSettings.monthlyBudget,
                          parsedBackup.budgetSettings.currency || currency
                        )
                      : '—'}
                  </span>
                </div>
              </div>

              {/* Restore Mode Selector */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Restore Mode
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setRestoreMode('merge')}
                    className={`p-3.5 rounded-xl border text-left transition-colors ${
                      restoreMode === 'merge'
                        ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-500'
                        : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Merge &amp; Skip Duplicates (Recommended)
                      </span>
                      {restoreMode === 'merge' && (
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                      Adds {parsedBackup.newExpenses.length} new expenses and any missing recurring rules or savings goals without deleting current records.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRestoreMode('replace')}
                    className={`p-3.5 rounded-xl border text-left transition-colors ${
                      restoreMode === 'replace'
                        ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-500'
                        : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Replace All Existing Data
                      </span>
                      {restoreMode === 'replace' && (
                        <Check className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                      Replaces your current expenses, recurring schedules, and budget settings with this backup snapshot (undo available immediately).
                    </p>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeTab === 'csv' && hasCsvLoaded
              ? `${csvStats.selectedCount} row${csvStats.selectedCount === 1 ? '' : 's'} ready (${formatCurrency(csvStats.selectedTotal, currency)})`
              : activeTab === 'json' && parsedBackup
              ? restoreMode === 'merge'
                ? `Merging ${parsedBackup.newExpenses.length} new expenses`
                : `Replacing with ${parsedBackup.expenses.length} expenses`
              : 'No file selected'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
            >
              Cancel
            </button>

            {activeTab === 'csv' ? (
              <button
                type="button"
                disabled={!mappingReady || csvStats.selectedCount === 0}
                onClick={handleConfirmCsvImport}
                className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <span>Import {csvStats.selectedCount > 0 ? `${csvStats.selectedCount} Expenses` : 'Expenses'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!parsedBackup}
                onClick={handleConfirmJsonRestore}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                  restoreMode === 'replace'
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950'
                }`}
              >
                <span>{restoreMode === 'replace' ? 'Replace & Restore Backup' : 'Merge Backup'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
