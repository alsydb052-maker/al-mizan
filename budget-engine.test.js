const assert = require('assert');
const Engine = require('./budget-engine.js');

// Test 1: Cycle bounds for normal month (startDay = 1)
{
  const c = Engine.getCycleBounds('2026-02-15', 1);
  assert.strictEqual(c.startStr, '2026-02-01');
  assert.strictEqual(c.endStr, '2026-02-28');
  assert.strictEqual(c.totalDays, 28);
  assert.strictEqual(c.elapsedDays, 15);
  assert.strictEqual(c.remainingDays, 14);
}

// Test 2: Leap year February (2028)
{
  const c = Engine.getCycleBounds('2028-02-29', 1);
  assert.strictEqual(c.endStr, '2028-02-29');
  assert.strictEqual(c.totalDays, 29);
  assert.strictEqual(c.remainingDays, 1);
}

// Test 3: Custom startDay = 25 (salary day)
{
  const c1 = Engine.getCycleBounds('2026-12-02', 25);
  assert.strictEqual(c1.startStr, '2026-11-25');
  assert.strictEqual(c1.endStr, '2026-12-24');
  assert.strictEqual(c1.totalDays, 30);
  assert.strictEqual(c1.elapsedDays, 8);
  assert.strictEqual(c1.remainingDays, 23);

  const c2 = Engine.getCycleBounds('2026-12-25', 25);
  assert.strictEqual(c2.startStr, '2026-12-25');
  assert.strictEqual(c2.endStr, '2027-01-24');
  assert.strictEqual(c2.totalDays, 31);
  assert.strictEqual(c2.elapsedDays, 1);
}

// Test 4: Strict mode moves daily surplus to Emergency Jar, keeping next day limit steady
{
  const state = {
    settings: { monthlyBudget: 5000, startDay: 1, surplusMode: 'strict', currency: 'ج.م' },
    bills: [{ id: 'b1', name: 'إيجار', expectedAmount: 2000, paid: false }],
    expenses: [
      { id: 'e1', amount: 60, categoryId: 'food', date: '2026-11-01', fromJar: false }
    ],
    jarTransactions: []
  };
  // Nov has 30 days. Flexible = 3000. Day 1 limit = floor(3000/30) = 100.
  // Spent 60 on Day 1 -> surplus 40 goes to Jar!
  // Day 2 remaining flex = 3000 - 60 - 40 = 2900. Remaining days = 29. Day 2 limit = floor(2900/29) = 100!
  const res = Engine.calculateState(state, '2026-11-02');
  assert.strictEqual(res.baseFlexibleBudget, 3000);
  assert.strictEqual(res.emergencyJarBalance, 40);
  assert.strictEqual(res.todayDailyLimit, 100);
  assert.strictEqual(res.availableToday, 100);
}

// Test 5: Flexible mode keeps surplus in flexible budget, raising next day limit
{
  const state = {
    settings: { monthlyBudget: 5000, startDay: 1, surplusMode: 'flexible', currency: 'ج.م' },
    bills: [{ id: 'b1', name: 'إيجار', expectedAmount: 2000, paid: false }],
    expenses: [
      { id: 'e1', amount: 60, categoryId: 'food', date: '2026-11-01', fromJar: false }
    ],
    jarTransactions: []
  };
  // Day 2 remaining flex = 3000 - 60 = 2940. Remaining days = 29. Day 2 limit = floor(2940/29) = 101!
  const res = Engine.calculateState(state, '2026-11-02');
  assert.strictEqual(res.emergencyJarBalance, 0);
  assert.strictEqual(res.todayDailyLimit, 101);
}

// Test 6: Overspending today goes negative & shows deficit; covering from Jar fixes it
{
  const state = {
    settings: { monthlyBudget: 3000, startDay: 1, surplusMode: 'strict', currency: 'ج.م' },
    bills: [],
    expenses: [
      { id: 'e1', amount: 50, categoryId: 'food', date: '2026-11-01', fromJar: false }, // +50 to jar
      { id: 'e2', amount: 130, categoryId: 'food', date: '2026-11-02', fromJar: false } // overspent by 30
    ],
    jarTransactions: []
  };
  const res1 = Engine.calculateState(state, '2026-11-02');
  assert.strictEqual(res1.todayDailyLimit, 100);
  assert.strictEqual(res1.availableToday, -30);
  assert.strictEqual(res1.todayDeficit, 30);
  assert.strictEqual(res1.emergencyJarBalance, 50);
  assert.strictEqual(res1.status, 'austerity');

  // Now cover 30 from Jar
  state.jarTransactions.push({ id: 't1', type: 'cover_deficit', amount: 30, date: '2026-11-02' });
  const res2 = Engine.calculateState(state, '2026-11-02');
  assert.strictEqual(res2.emergencyJarBalance, 20);
}

// Test 7: Bill actual amount lower than expected routes savings to Jar in strict mode
{
  const state = {
    settings: { monthlyBudget: 4000, startDay: 1, surplusMode: 'strict', currency: 'ج.م' },
    bills: [{ id: 'b1', name: 'كهرباء', expectedAmount: 500, paid: true, actualAmount: 420 }],
    expenses: [],
    jarTransactions: []
  };
  const res = Engine.calculateState(state, '2026-11-01');
  assert.strictEqual(res.billSavingsToJar, 80);
  assert.strictEqual(res.emergencyJarBalance, 80);
}

console.log('ALL_BUDGET_ENGINE_TESTS_PASSED');
