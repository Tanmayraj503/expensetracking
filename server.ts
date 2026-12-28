import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '6mb' }));

// Initialize Google GenAI client on server
const apiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey: apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const TEXT_MODEL_CANDIDATES = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

const VISION_MODEL_CANDIDATES = [
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-3.5-flash-lite',
] as const;

function isTransientGeminiError(err: any): boolean {
  const status = Number(err?.status ?? err?.statusCode) || 0;
  const msg = String(err?.message || err || '');
  return (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 429 ||
    /\b(503|502|504|429)\b/.test(msg) ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|high demand|overloaded|temporarily/i.test(
      msg
    )
  );
}

function isAuthGeminiError(err: any): boolean {
  const status = Number(err?.status ?? err?.statusCode) || 0;
  const msg = String(err?.message || err || '');
  return (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)
  );
}

async function runWithModelFallback<T>(
  models: readonly string[],
  invoke: (model: string) => Promise<T>
): Promise<T> {
  let lastError: any;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const maxAttemptsForModel = i === models.length - 1 ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt++) {
      try {
        return await invoke(model);
      } catch (err: any) {
        lastError = err;
        if (isAuthGeminiError(err) || !isTransientGeminiError(err)) {
          throw err;
        }
        const isLastModel = i === models.length - 1;
        const isLastAttempt = attempt === maxAttemptsForModel;
        if (isLastModel && isLastAttempt) {
          throw err;
        }
        const baseDelay = isLastAttempt ? 250 : 600;
        const jitter = Math.floor(Math.random() * 200);
        console.warn(
          `Model "${model}" unavailable (attempt ${attempt}/${maxAttemptsForModel}), retrying/falling back...`
        );
        await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
      }
    }
  }
  throw lastError;
}

function stripJsonFences(text: string): string {
  return text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
}

// Insights Analysis Endpoint
app.post('/api/analyze-insights', async (req, res) => {
  try {
    if (!apiKey) {
      return res.status(503).json({
        error:
          'Gemini API key is not configured. Please check or set your API key in Settings > Secrets.',
      });
    }

    const { expenses, budgetSettings, monthSummary, selectedMonth } = req.body;

    if (!expenses || !Array.isArray(expenses)) {
      return res.status(400).json({ error: 'Invalid or missing expenses payload' });
    }

    // Filter relevant expenses for analysis (selected month and recent)
    const monthExpenses = expenses.filter((e: any) =>
      selectedMonth && typeof e?.date === 'string' ? e.date.startsWith(selectedMonth) : true
    );

    // Summary calculations for context
    const totalSpent = monthExpenses.reduce(
      (sum: number, e: any) => sum + (Number(e?.amount) || 0),
      0
    );
    const catMap: Record<string, number> = {};
    const merchantMap: Record<string, number> = {};

    monthExpenses.forEach((e: any) => {
      const amt = Number(e?.amount) || 0;
      const cat = e?.category || 'Miscellaneous';
      const merchant = e?.merchant || 'Unknown';
      catMap[cat] = (catMap[cat] || 0) + amt;
      merchantMap[merchant] = (merchantMap[merchant] || 0) + amt;
    });

    const currency = budgetSettings?.currency || 'USD';
    const monthlyBudget = Number(budgetSettings?.monthlyBudget) || 3800;
    const dailyTarget = Number(budgetSettings?.dailyTarget) || 120;

    const promptContext = `
You are a senior personal finance strategist and financial coach.
Analyze the following expense data for ${selectedMonth || 'current period'}:
- Total Expenses Count: ${monthExpenses.length}
- Total Spent: ${currency} ${totalSpent.toFixed(2)}
- Monthly Budget Limit: ${currency} ${monthlyBudget}
- Daily Spending Target: ${currency} ${dailyTarget}
- Projected Month Total: ${currency} ${(Number(monthSummary?.projectedTotal) || totalSpent).toFixed(2)}
- Spending by Category:
${
  Object.entries(catMap).length > 0
    ? Object.entries(catMap)
        .map(
          ([cat, amt]) =>
            `  * ${cat}: ${currency} ${amt.toFixed(2)} (${totalSpent > 0 ? ((amt / totalSpent) * 100).toFixed(1) : 0}%) [Cap: ${budgetSettings?.categoryBudgets?.[cat] ? `${currency} ${budgetSettings.categoryBudgets[cat]}` : 'none'}]`
        )
        .join('\n')
    : '  * No expenses recorded for this period yet.'
}

- Top 6 Merchants by Spend:
${
  Object.entries(merchantMap).length > 0
    ? Object.entries(merchantMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([m, amt]) => `  * ${m}: ${currency} ${amt.toFixed(2)}`)
        .join('\n')
    : '  * None'
}

- Detailed Recent Transactions Sample (up to 15):
${
  monthExpenses.length > 0
    ? monthExpenses
        .slice(0, 15)
        .map(
          (e: any) =>
            `  * ${e?.date || 'N/A'}: ${e?.merchant || 'Unknown'} (${e?.category || 'Miscellaneous'}) - ${currency} ${(Number(e?.amount) || 0).toFixed(2)} [${e?.paymentMethod || 'Unknown'}]${e?.isRecurring ? ' [Recurring]' : ''}`
        )
        .join('\n')
    : '  * None'
}

Provide an actionable, realistic financial diagnostic with:
1. Overall Health: Score from 0 to 100, status ('Healthy' | 'Moderate' | 'Needs Attention'), punchy headline, and a concise summary.
2. 3-4 Key Findings / Observations with specific metrics.
3. 3-4 Concrete Actionable Tips with estimated savings potential, priority level ('high' | 'medium' | 'low'), and step-by-step guidance.
4. Spending Patterns (weekday vs weekend, recurring overhead, top category pace).
5. 2-3 Budget Adjustment Suggestions with realistic revised target and rationale.
Return strictly structured JSON.
`;

    // Call Gemini via Interactions API with fallback across available models
    const interaction = await runWithModelFallback(TEXT_MODEL_CANDIDATES, (model) =>
      ai.interactions.create({
        model,
        input: promptContext,
        store: false,
        system_instruction:
          'You are a certified financial planner and data analyst. Provide deep, non-generic, specific financial intelligence based on numerical expense logs. Output strict JSON matching the schema.',
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overallHealth: {
                type: 'object',
                properties: {
                  score: { type: 'integer', description: 'Financial health score 0 to 100' },
                  status: { type: 'string', description: 'Healthy, Moderate, or Needs Attention' },
                  headline: { type: 'string', description: 'One clear punchy takeaway sentence' },
                  summary: { type: 'string', description: 'Paragraph explaining overall financial state' },
                },
                required: ['score', 'status', 'headline', 'summary'],
              },
              keyFindings: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    impact: { type: 'string', description: 'positive, warning, or neutral' },
                    category: { type: 'string' },
                    observation: { type: 'string' },
                    metric: { type: 'string' },
                  },
                  required: ['title', 'impact', 'observation'],
                },
              },
              actionableTips: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    category: { type: 'string' },
                    potentialSavings: { type: 'string' },
                    priority: { type: 'string', description: 'high, medium, or low' },
                    recommendation: { type: 'string' },
                    actionStep: { type: 'string' },
                  },
                  required: ['title', 'category', 'potentialSavings', 'priority', 'recommendation', 'actionStep'],
                },
              },
              spendingPatterns: {
                type: 'object',
                properties: {
                  weekdayVsWeekend: { type: 'string' },
                  peakSpendingDays: { type: 'string' },
                  recurringCommitmentsNote: { type: 'string' },
                  topCategoryTrend: { type: 'string' },
                },
              },
              budgetAdjustmentSuggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    category: { type: 'string' },
                    currentSpending: { type: 'string' },
                    suggestedBudget: { type: 'string' },
                    rationale: { type: 'string' },
                  },
                  required: ['category', 'currentSpending', 'suggestedBudget', 'rationale'],
                },
              },
            },
            required: ['overallHealth', 'keyFindings', 'actionableTips', 'spendingPatterns', 'budgetAdjustmentSuggestions'],
          },
        },
      })
    );

    const responseText = stripJsonFences(interaction.output_text ?? '');
    if (!responseText) {
      return res.status(502).json({
        error: 'Received an empty response from the analysis service. Please retry.',
      });
    }
    const parsed = JSON.parse(responseText);
    res.json(parsed);
  } catch (error: any) {
    console.error('Error in /api/analyze-insights:', error);
    const status = Number(error?.status) || 500;
    const rawMsg = error?.message || String(error);

    if (
      status === 400 ||
      status === 403 ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED')
    ) {
      return res.status(status).json({
        error:
          'Unable to authenticate with Gemini API. Please verify your API key in Settings > Secrets.',
        details: rawMsg,
      });
    }

    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({
        error: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
        details: rawMsg,
      });
    }

    if (status === 503 || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('503')) {
      return res.status(503).json({
        error: 'AI analysis service is temporarily experiencing high demand. Please retry in a moment.',
        details: rawMsg,
      });
    }

    res.status(500).json({
      error: 'Failed to analyze spending patterns',
      details: rawMsg,
    });
  }
});

// AI Budgeting Assistant Endpoint (Category Caps + Goal Alignment)
app.post('/api/budget-assistant', async (req, res) => {
  try {
    if (!apiKey) {
      return res.status(503).json({
        error:
          'Gemini API key is not configured. Please check or set your API key in Settings > Secrets.',
      });
    }

    const { expenses, budgetSettings, strategy = 'balanced', customFocus = '' } = req.body;

    if (!expenses || !Array.isArray(expenses)) {
      return res.status(400).json({ error: 'Invalid or missing expenses payload' });
    }

    const VALID_CATEGORIES = [
      'Housing',
      'Groceries',
      'Dining & Drinks',
      'Transportation',
      'Utilities',
      'Shopping',
      'Entertainment',
      'Health & Fitness',
      'Travel',
      'Subscriptions',
      'Miscellaneous',
    ] as const;

    const currency = budgetSettings?.currency || 'USD';
    const monthlyBudget = Number(budgetSettings?.monthlyBudget) || 3800;
    const categoryBudgets: Record<string, number> = budgetSettings?.categoryBudgets || {};
    const savingsGoals: any[] = Array.isArray(budgetSettings?.savingsGoals)
      ? budgetSettings.savingsGoals
      : [];

    // Aggregate historical spending across distinct months
    const distinctMonths = Array.from(
      new Set(
        expenses
          .map((e: any) => (typeof e?.date === 'string' ? e.date.slice(0, 7) : ''))
          .filter((ym: string) => ym.length === 7)
      )
    ).sort();

    const monthCount = Math.max(1, distinctMonths.length);
    const latestMonth = distinctMonths[distinctMonths.length - 1] || '';

    const catStats: Record<
      string,
      {
        totalAllTime: number;
        latestMonthSpend: number;
        txCount: number;
        recurringCount: number;
        merchants: Record<string, number>;
        monthlyMap: Record<string, number>;
      }
    > = {};

    VALID_CATEGORIES.forEach((c) => {
      catStats[c] = {
        totalAllTime: 0,
        latestMonthSpend: 0,
        txCount: 0,
        recurringCount: 0,
        merchants: {},
        monthlyMap: {},
      };
    });

    for (const e of expenses) {
      const cat = VALID_CATEGORIES.includes(e.category) ? e.category : 'Miscellaneous';
      const amt = Number(e.amount) || 0;
      const ym = typeof e.date === 'string' ? e.date.slice(0, 7) : '';

      catStats[cat].totalAllTime += amt;
      catStats[cat].txCount += 1;
      if (e.isRecurring) catStats[cat].recurringCount += 1;
      if (ym && ym === latestMonth) {
        catStats[cat].latestMonthSpend += amt;
      }
      if (ym) {
        catStats[cat].monthlyMap[ym] = (catStats[cat].monthlyMap[ym] || 0) + amt;
      }
      if (e.merchant) {
        catStats[cat].merchants[e.merchant] =
          (catStats[cat].merchants[e.merchant] || 0) + amt;
      }
    }

    const totalAllTimeSpend = Object.values(catStats).reduce((s, c) => s + c.totalAllTime, 0);
    const historicalOverallMonthlyAvg = totalAllTimeSpend / monthCount;

    const categoryContextLines = VALID_CATEGORIES.map((cat) => {
      const st = catStats[cat];
      const activeMonthsForCat = Math.max(1, Object.keys(st.monthlyMap).length);
      const histAvgAllMonths = st.totalAllTime / monthCount;
      const activeMonthAvg = st.totalAllTime > 0 ? st.totalAllTime / activeMonthsForCat : 0;
      const peakMonth = Math.max(0, ...Object.values(st.monthlyMap));
      const topMerchants = Object.entries(st.merchants)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([m, a]) => `${m} (${currency} ${a.toFixed(0)})`)
        .join(', ');
      const cap = categoryBudgets[cat];
      return `- ${cat}: all-month avg=${currency} ${histAvgAllMonths.toFixed(2)}/mo, active-month avg=${currency} ${activeMonthAvg.toFixed(2)}/mo, latest month (${latestMonth || 'N/A'})=${currency} ${st.latestMonthSpend.toFixed(2)}, peak=${currency} ${peakMonth.toFixed(2)}, txs=${st.txCount} (${st.recurringCount} recurring), currentCap=${cap !== undefined ? `${currency} ${cap}` : 'None'}${topMerchants ? `, topMerchants=[${topMerchants}]` : ''}`;
    }).join('\n');

    const goalContextLines =
      savingsGoals.length > 0
        ? savingsGoals
            .map((g: any) => {
              const target = Number(g.targetAmount) || 0;
              const current = Number(g.currentAmount) || 0;
              const remaining = Math.max(0, target - current);
              return `- "${g.name}" (category: ${g.category}, tag: #${g.tag || g.name}): target=${currency} ${target.toFixed(2)}, savedBase=${currency} ${current.toFixed(2)}, remaining=${currency} ${remaining.toFixed(2)}, targetDate=${g.targetDate || 'No fixed deadline'}${g.notes ? `, notes="${g.notes}"` : ''}`;
            })
            .join('\n')
        : '- No explicit savings goals configured yet; prioritize building a healthy emergency reserve cushion.';

    const strategyInstructions: Record<string, string> = {
      balanced:
        'Balanced Optimization: keep essential/fixed categories realistic based on history, and gently trim 8-15% from variable discretionary categories to create steady goal surplus.',
      'aggressive-savings':
        'Accelerate Goals: prioritize maximum realistic surplus by trimming 15-25% from non-essential discretionary categories while keeping housing, utilities, and baseline groceries intact.',
      'realistic-baseline':
        'Realistic Baseline: align caps closely with actual historical run-rates so caps are achievable without severe lifestyle shocks, tightening only clear outlier categories.',
    };

    const prompt = `
You are an expert personal budgeting strategist inside LedgerPulse.
Analyze the user's historical expense logs and savings goals to propose realistic, optimized monthly category spending caps.

CONFIGURATION & GOALS:
- Currency: ${currency}
- Current Monthly Budget Ceiling: ${currency} ${monthlyBudget.toFixed(2)}
- Historical Window: ${monthCount} distinct month(s) (${distinctMonths.join(', ') || 'No history'})
- Historical Monthly Average Spend: ${currency} ${historicalOverallMonthlyAvg.toFixed(2)}/mo
- Optimization Mode: ${strategyInstructions[strategy] || strategyInstructions.balanced}
${customFocus ? `- User Custom Focus Instruction: "${String(customFocus).slice(0, 300)}"` : ''}

FINANCIAL GOALS:
${goalContextLines}

HISTORICAL CATEGORY SPENDING BREAKDOWN:
${categoryContextLines}

INSTRUCTIONS:
1. Return an optimized suggested monthly cap (numeric value in ${currency}) for all relevant categories from this exact list: ${VALID_CATEGORIES.join(', ')}. Include every category that has historical spend, an existing cap, or relates to a savings goal (and optionally key baseline categories so the plan sums coherently).
2. Keep essential/recurring categories (like Housing, Utilities, Subscriptions) realistic relative to actual recurring obligations so recommendations feel trustworthy and achievable.
3. Identify realistic trim opportunities in high-variance discretionary categories (like Dining & Drinks, Shopping, Entertainment, Travel) to fund the user's financial goals.
4. Keep "summary" concise (2-3 sentences), "goalAlignmentNote" concise (1-2 sentences), "keyInsights" to 3 punchy bullet points, and each category "rationale" to 1 specific sentence referencing their actual spending habits/merchants or goals.
5. Ensure recommendedMonthlyBudget aligns coherently with the sum of suggested category caps and the user's goal savings target.
`;

    const interaction = await runWithModelFallback(TEXT_MODEL_CANDIDATES, (model) =>
      ai.interactions.create({
        model,
        input: prompt,
        store: false,
        system_instruction:
          'You are a pragmatic certified financial planner. Output strict, well-calibrated JSON matching the response schema. Never invent non-existent category names.',
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description: '2-3 sentence executive summary of the historical audit and optimization plan.',
              },
              recommendedMonthlyBudget: {
                type: 'number',
                description: 'Recommended overall monthly spending limit in user currency.',
              },
              projectedMonthlySavings: {
                type: 'number',
                description: 'Estimated monthly cash freed up compared to recent/historical spending pace.',
              },
              goalAlignmentNote: {
                type: 'string',
                description: 'How these optimized category caps accelerate or protect the user financial goals.',
              },
              keyInsights: {
                type: 'array',
                items: { type: 'string' },
                description: '3 concise data-backed observations from the user historical expenses.',
              },
              categorySuggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    category: {
                      type: 'string',
                      description: `Must be one of: ${VALID_CATEGORIES.join(', ')}`,
                    },
                    suggestedCap: {
                      type: 'number',
                      description: 'Optimized realistic monthly budget cap for this category.',
                    },
                    priority: {
                      type: 'string',
                      description: 'One of: essential, optimize, cutback, maintain',
                    },
                    rationale: {
                      type: 'string',
                      description: 'Specific 1-sentence reason referencing spending habits or goals.',
                    },
                  },
                  required: ['category', 'suggestedCap', 'priority', 'rationale'],
                },
              },
            },
            required: [
              'summary',
              'recommendedMonthlyBudget',
              'projectedMonthlySavings',
              'goalAlignmentNote',
              'keyInsights',
              'categorySuggestions',
            ],
          },
        },
      })
    );

    const rawText = stripJsonFences(interaction.output_text ?? '');
    if (!rawText) {
      return res.status(502).json({
        error: 'Received an empty response from the budget assistant. Please retry.',
      });
    }
    const parsed = JSON.parse(rawText);

    // Hydrate exact server-computed historical averages & current caps for numeric accuracy
    const seenCategories = new Set<string>();
    const normalizedSuggestions = (Array.isArray(parsed.categorySuggestions)
      ? parsed.categorySuggestions
      : []
    )
      .filter((item: any) => VALID_CATEGORIES.includes(item?.category) && !seenCategories.has(item.category))
      .map((item: any) => {
        seenCategories.add(item.category);
        const st = catStats[item.category];
        const histAvg = st ? Math.round((st.totalAllTime / monthCount) * 100) / 100 : 0;
        const latestSpend = st ? Math.round(st.latestMonthSpend * 100) / 100 : 0;
        const currentCap =
          categoryBudgets[item.category] !== undefined ? Number(categoryBudgets[item.category]) : null;
        const suggestedCap = Math.max(0, Math.round(Number(item.suggestedCap) || 0));
        const baseline = latestSpend > 0 ? latestSpend : histAvg;
        const monthlySavingsDelta = Math.round((baseline - suggestedCap) * 100) / 100;
        const validPriorities = ['essential', 'optimize', 'cutback', 'maintain'];
        const priority = validPriorities.includes(item.priority) ? item.priority : 'optimize';

        return {
          category: item.category,
          historicalMonthlyAvg: histAvg,
          latestMonthSpend: latestSpend,
          currentCap,
          suggestedCap,
          monthlySavingsDelta,
          priority,
          rationale: String(item.rationale || ''),
        };
      });

    res.json({
      summary: String(parsed.summary || ''),
      recommendedMonthlyBudget: Math.max(
        0,
        Math.round(Number(parsed.recommendedMonthlyBudget) || monthlyBudget)
      ),
      projectedMonthlySavings: Math.round(Number(parsed.projectedMonthlySavings) || 0),
      goalAlignmentNote: String(parsed.goalAlignmentNote || ''),
      keyInsights: Array.isArray(parsed.keyInsights)
        ? parsed.keyInsights.map((s: any) => String(s)).slice(0, 5)
        : [],
      categorySuggestions: normalizedSuggestions,
      analyzedMonthsCount: monthCount,
      analyzedTransactionsCount: expenses.length,
    });
  } catch (error: any) {
    console.error('Error in /api/budget-assistant:', error);
    const status = Number(error?.status) || 500;
    const rawMsg = error?.message || String(error);

    if (
      status === 400 ||
      status === 403 ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED')
    ) {
      return res.status(status).json({
        error:
          'Unable to authenticate with Gemini API. Please verify your API key in Settings > Secrets.',
        details: rawMsg,
      });
    }

    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({
        error: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
        details: rawMsg,
      });
    }

    if (status === 503 || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('503')) {
      return res.status(503).json({
        error: 'AI budgeting assistant is temporarily experiencing high demand. Please retry in a moment.',
        details: rawMsg,
      });
    }

    res.status(500).json({
      error: 'Failed to generate AI budget recommendations.',
      details: rawMsg,
    });
  }
});

// Gemini Vision Receipt Scanning Endpoint (Interactions API)
app.post('/api/scan-receipt', async (req, res) => {
  try {
    if (!apiKey) {
      return res.status(503).json({
        error:
          'Gemini API key is not configured. Please check or set your API key in Settings > Secrets.',
      });
    }

    const VALID_CATEGORIES = [
      'Housing',
      'Groceries',
      'Dining & Drinks',
      'Transportation',
      'Utilities',
      'Shopping',
      'Entertainment',
      'Health & Fitness',
      'Travel',
      'Subscriptions',
      'Miscellaneous',
    ] as const;

    const VALID_PAYMENT_METHODS = [
      'Credit Card',
      'Debit Card',
      'Cash',
      'Bank Transfer',
      'Digital Wallet',
    ] as const;

    const ALLOWED_IMAGE_MIMES = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
    ]);

    const { imageDataUrl, rawText, currency = 'USD' } = req.body ?? {};
    const safeCurrency =
      typeof currency === 'string' && /^[A-Z]{3}$/.test(currency.trim())
        ? currency.trim()
        : 'USD';

    let inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    >;

    const extractionPrompt = `
You are an accurate receipt and invoice OCR extraction engine inside LedgerPulse.
Extract the transaction details from the provided receipt ${typeof imageDataUrl === 'string' && imageDataUrl.trim() ? 'image' : 'text'}.

Rules:
- merchant: clean business/store name (omit store numbers like #104 or street addresses unless part of the brand).
- amount: final grand total paid (after tax/tip/discounts, NOT subtotal). Numeric value only.
- date: YYYY-MM-DD if clearly printed on the receipt, otherwise empty string "".
- time: HH:MM (24-hour) if clearly printed, otherwise empty string "".
- category: pick the single best match from: ${VALID_CATEGORIES.join(', ')}.
- paymentMethod: pick the single best match from: ${VALID_PAYMENT_METHODS.join(', ')} (default to "Credit Card" if unclear).
- itemsCount: integer count of purchased line items visible on the receipt (minimum 1 if any purchase is shown).
- lineItemsSummary: concise comma-separated summary of up to 4 main items (e.g., "Espresso, Oat Milk Latte, Cinnamon Roll"), or empty string "".
- confidence: integer 0-100 reflecting how clearly the merchant and final total were readable.
Default currency hint: ${safeCurrency}. Return strict JSON matching the schema.
`.trim();

    if (typeof imageDataUrl === 'string' && imageDataUrl.trim()) {
      const trimmed = imageDataUrl.trim();
      const dataUrlMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
      if (!dataUrlMatch) {
        return res.status(400).json({
          error: 'Invalid receipt image format. Please upload a PNG, JPEG, WebP, or GIF image.',
        });
      }

      const rawMime = dataUrlMatch[1].toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        return res.status(400).json({
          error: 'Unsupported image type. Please use JPEG, PNG, WebP, or GIF.',
        });
      }

      const base64Data = dataUrlMatch[2].replace(/\s+/g, '');
      if (base64Data.length < 32 || base64Data.length > 6_200_000) {
        return res.status(400).json({
          error: 'Receipt image size is invalid or exceeds the 4.5 MB limit.',
        });
      }

      inputBlocks = [
        { type: 'image', mime_type: mimeType, data: base64Data },
        { type: 'text', text: extractionPrompt },
      ];
    } else if (typeof rawText === 'string' && rawText.trim()) {
      const safeText = rawText.trim().slice(0, 12_000);
      inputBlocks = [
        {
          type: 'text',
          text: `${extractionPrompt}\n\nRECEIPT TEXT:\n${safeText}`,
        },
      ];
    } else {
      return res.status(400).json({
        error: 'Please provide a receipt image or receipt text to scan.',
      });
    }

    const interaction = await runWithModelFallback(VISION_MODEL_CANDIDATES, (model) =>
      ai.interactions.create({
        model,
        input: inputBlocks,
        store: false,
        system_instruction:
          'You extract structured expense data from receipts and invoices with high precision. Output strictly valid JSON matching the requested schema.',
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              merchant: { type: 'string', description: 'Clean merchant or store name.' },
              amount: { type: 'number', description: 'Final total amount paid.' },
              date: { type: 'string', description: 'Transaction date in YYYY-MM-DD or empty string.' },
              time: { type: 'string', description: 'Transaction time in 24-hour HH:MM or empty string.' },
              category: {
                type: 'string',
                description: `One of: ${VALID_CATEGORIES.join(', ')}`,
              },
              paymentMethod: {
                type: 'string',
                description: `One of: ${VALID_PAYMENT_METHODS.join(', ')}`,
              },
              itemsCount: { type: 'integer', description: 'Number of purchased line items detected.' },
              lineItemsSummary: {
                type: 'string',
                description: 'Short summary of up to 4 main items.',
              },
              confidence: { type: 'integer', description: 'Readability confidence score from 0 to 100.' },
            },
            required: [
              'merchant',
              'amount',
              'category',
              'paymentMethod',
              'itemsCount',
              'confidence',
            ],
          },
        },
      })
    );

    const outputText = stripJsonFences(interaction.output_text ?? '');

    if (!outputText) {
      return res.status(502).json({
        error: 'Gemini could not read details from this receipt. Try a clearer photo or enter manually.',
      });
    }

    const parsed = JSON.parse(outputText);
    const amountNum = Number(parsed?.amount);
    const normalizedAmount =
      Number.isFinite(amountNum) && amountNum > 0
        ? Math.round(amountNum * 100) / 100
        : 0;
    const normalizedDate =
      typeof parsed?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
        ? parsed.date.trim()
        : '';
    const normalizedTime =
      typeof parsed?.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(parsed.time.trim())
        ? parsed.time.trim()
        : '';
    const normalizedCategory = VALID_CATEGORIES.includes(parsed?.category)
      ? parsed.category
      : 'Miscellaneous';
    const normalizedPaymentMethod = VALID_PAYMENT_METHODS.includes(parsed?.paymentMethod)
      ? parsed.paymentMethod
      : 'Credit Card';
    const normalizedItemsCount = Math.max(1, Math.round(Number(parsed?.itemsCount) || 1));
    const normalizedConfidence = Math.min(
      100,
      Math.max(0, Math.round(Number(parsed?.confidence) || 0))
    );

    res.json({
      merchant: String(parsed?.merchant || '').trim().slice(0, 120) || 'Scanned Merchant',
      amount: normalizedAmount,
      date: normalizedDate || undefined,
      time: normalizedTime || undefined,
      category: normalizedCategory,
      paymentMethod: normalizedPaymentMethod,
      itemsCount: normalizedItemsCount,
      lineItemsSummary:
        typeof parsed?.lineItemsSummary === 'string'
          ? parsed.lineItemsSummary.trim().slice(0, 220) || undefined
          : undefined,
      confidence: normalizedConfidence,
    });
  } catch (error: any) {
    console.error('Error in /api/scan-receipt:', error);
    const status = Number(error?.status) || 500;
    const rawMsg = error?.message || String(error);

    if (
      status === 400 ||
      status === 403 ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED')
    ) {
      return res.status(status).json({
        error:
          'Unable to authenticate with Gemini API. Please verify your API key in Settings > Secrets.',
        details: rawMsg,
      });
    }

    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({
        error: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
        details: rawMsg,
      });
    }

    if (status === 503 || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('503')) {
      return res.status(503).json({
        error: 'Receipt scanning service is temporarily busy. Please retry in a moment.',
        details: rawMsg,
      });
    }

    res.status(500).json({
      error: 'Failed to analyze receipt with Gemini Vision.',
      details: rawMsg,
    });
  }
});

// Ensure unmatched /api/* requests and body-parser errors always return JSON, never HTML
app.all('/api/*', (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use(
  '/api',
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const status = Number(err?.status || err?.statusCode) || 500;
    res.status(status).json({
      error: err?.message || 'Unexpected API server error',
    });
  }
);

// Vite dev middleware or production static serving
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer();
