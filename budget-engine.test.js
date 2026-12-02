const assert = require('assert');
const Engine = require('./budget-engine.js');

// Test 1: Cycle bounds
{
  const c = Engine.getCycleBounds('2026-02-15', 1);
  assert.strictEqual(c.totalDays, 28);
  assert.strictEqual(c.remainingDays, 14);
}

// Test 2: Custom startDay = 25
{
  const c = Engine.getCycleBounds('2026-12-02', 25);
  assert.strictEqual(c.startStr, '2026-11-25');
  assert.strictEqual(c.endStr, '2026-12-24');
  assert.strictEqual(c.totalDays, 30);
}

// Test 3: Periodic Installment reserves monthly share automatically
{
  const state = {
    settings: { monthlyBudget: 5000, startDay: 1, surplusMode: 'strict', currency: 'ج.م' },
    bills: [{ id: 'b1', name: 'إيجار', expectedAmount: 1700, paid: false }],
    installments: [
      { id: 'i1', name: 'قسط المدرسة', amount: 900, everyMonths: 3, totalCount: 4, paidCount: 1, savedSoFar: 300 },
      { id: 'i2', name: 'قسط منتهي', amount: 500, everyMonths: 1, totalCount: 3, paidCount: 3, savedSoFar: 0 }
    ],
    expenses: [],
    jarTransactions: []
  };
  // Active installment i1: monthlyShare = 900/3 = 300. Completed i2: monthlyShare = 0.
  // Total isolated = 1700 + 300 = 2000. Flexible = 5000 - 2000 = 3000.
  // Nov has 30 days -> dailyLimit = 100.
  const res = Engine.calculateState(state, '2026-11-01');
  assert.strictEqual(res.totalMonthlyInstallments, 300);
  assert.strictEqual(res.baseFlexibleBudget, 3000);
  assert.strictEqual(res.todayDailyLimit, 100);
  assert.strictEqual(res.installmentViews[0].accumulatedThisMonth, 600);
  assert.strictEqual(res.installmentViews[0].progressPct, 67);
  assert.strictEqual(res.installmentViews[0].remainingPayments, 3);
  assert.strictEqual(res.installmentViews[1].isCompleted, true);
  assert.strictEqual(res.installmentViews[1].monthlyShare, 0);
}

console.log('ALL_INSTALLMENT_AND_BUDGET_TESTS_PASSED');
