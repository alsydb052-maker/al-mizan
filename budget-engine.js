/**
 * Al-Mizan (الميزان) — Independent Offline Budget Engine
 * Pure, deterministic, zero-dependency calculation unit.
 * Supports Fixed Bills, Periodic Installments (every N months), Emergency Jar,
 * Strict/Flexible Surplus Modes, and Day-by-Day Deterministic Replay.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BudgetEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const AR_WEEKDAYS = [
    'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'
  ];

  const DEFAULT_CATEGORIES = [
    { id: 'food', name: 'أكل وبيت', color: '#10b981', icon: 'utensils' },
    { id: 'bills', name: 'فواتير', color: '#3b82f6', icon: 'bolt' },
    { id: 'transport', name: 'مواصلات', color: '#f59e0b', icon: 'car' },
    { id: 'family', name: 'أولاد وشخصي', color: '#8b5cf6', icon: 'users' },
    { id: 'emergency', name: 'طوارئ', color: '#ef4444', icon: 'shield' }
  ];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function toDateStr(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function parseDateStr(str) {
    if (!str || typeof str !== 'string') {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    const parts = str.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function clampDay(year, monthIndex, day) {
    const maxDay = daysInMonth(year, monthIndex);
    const safeDay = Math.max(1, Math.min(31, Math.floor(Number(day) || 1)));
    return Math.min(safeDay, maxDay);
  }

  function addDays(date, n) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
  }

  function diffDaysInclusive(startDate, endDate) {
    const utc1 = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const utc2 = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
    return Math.floor((utc2 - utc1) / 86400000) + 1;
  }

  function getCycleBounds(todayStr, startDay) {
    const today = parseDateStr(todayStr);
    const y = today.getFullYear();
    const m = today.getMonth();
    const sDay = Math.max(1, Math.min(31, Math.floor(Number(startDay) || 1)));

    const currMonthStart = new Date(y, m, clampDay(y, m, sDay));
    let cycleStart, nextCycleStart;

    if (today >= currMonthStart) {
      cycleStart = currMonthStart;
      const ny = m === 11 ? y + 1 : y;
      const nm = m === 11 ? 0 : m + 1;
      nextCycleStart = new Date(ny, nm, clampDay(ny, nm, sDay));
    } else {
      const py = m === 0 ? y - 1 : y;
      const pm = m === 0 ? 11 : m - 1;
      cycleStart = new Date(py, pm, clampDay(py, pm, sDay));
      nextCycleStart = currMonthStart;
    }

    const cycleEnd = addDays(nextCycleStart, -1);
    const totalDays = Math.max(1, diffDaysInclusive(cycleStart, cycleEnd));
    const remainingDays = Math.max(1, diffDaysInclusive(today, cycleEnd));
    const elapsedDays = Math.max(1, Math.min(totalDays, diffDaysInclusive(cycleStart, today)));

    return {
      todayStr: toDateStr(today),
      startStr: toDateStr(cycleStart),
      endStr: toDateStr(cycleEnd),
      cycleStart: cycleStart,
      cycleEnd: cycleEnd,
      totalDays: totalDays,
      elapsedDays: elapsedDays,
      remainingDays: remainingDays
    };
  }

  function sanitizeAmount(val) {
    const n = Number(val);
    if (!isFinite(n) || n < 0) return 0;
    return Math.round(n * 100) / 100;
  }

  function formatNumber(num) {
    const n = Number(num);
    if (!isFinite(n)) return '0';
    const rounded = Math.round(n);
    const sign = rounded < 0 ? '-' : '';
    return sign + Math.abs(rounded).toLocaleString('en-US');
  }

  function formatCurrency(num, currency) {
    const curr = currency || 'ج.م';
    return formatNumber(num) + ' ' + curr;
  }

  function arabicDaysLabel(n) {
    const abs = Math.abs(Math.round(n));
    if (abs === 1) return 'يوم واحد';
    if (abs === 2) return 'يومين';
    if (abs >= 3 && abs <= 10) return abs + ' أيام';
    return abs + ' يوماً';
  }

  function frequencyLabel(everyMonths) {
    const m = Math.max(1, Math.floor(Number(everyMonths) || 1));
    if (m === 1) return 'شهرياً';
    if (m === 2) return 'كل شهرين';
    if (m === 12) return 'سنوياً';
    return 'كل ' + m + ' شهور';
  }

  /**
   * Computes monthly reserve share and accumulated status for a single installment/periodic commitment.
   */
  function computeInstallmentMetrics(inst) {
    const amount = sanitizeAmount(inst.amount);
    const everyMonths = Math.max(1, Math.floor(Number(inst.everyMonths) || 1));
    const totalCount = Math.max(0, Math.floor(Number(inst.totalCount) || 0));
    const paidCount = Math.max(0, Math.floor(Number(inst.paidCount) || 0));
    const savedSoFar = sanitizeAmount(inst.savedSoFar || 0);
    const isCompleted = totalCount > 0 && paidCount >= totalCount;
    const monthlyShare = isCompleted ? 0 : Math.ceil(amount / everyMonths);
    const accumulatedThisMonth = isCompleted ? savedSoFar : Math.round(savedSoFar + monthlyShare);
    const progressPct = amount > 0 ? Math.min(100, Math.round((accumulatedThisMonth / amount) * 100)) : 0;
    const isReadyToPay = !isCompleted && accumulatedThisMonth >= amount;
    const remainingPayments = totalCount > 0 ? Math.max(0, totalCount - paidCount) : null;

    return {
      id: inst.id,
      name: inst.name,
      amount: amount,
      everyMonths: everyMonths,
      frequencyText: frequencyLabel(everyMonths),
      totalCount: totalCount,
      paidCount: paidCount,
      remainingPayments: remainingPayments,
      savedSoFar: savedSoFar,
      monthlyShare: monthlyShare,
      accumulatedThisMonth: accumulatedThisMonth,
      progressPct: progressPct,
      isReadyToPay: isReadyToPay,
      isCompleted: isCompleted
    };
  }

  function calculateState(state, todayStrInput) {
    const settings = state.settings || {};
    const totalBudget = sanitizeAmount(settings.monthlyBudget);
    const startDay = Math.max(1, Math.min(31, Math.floor(Number(settings.startDay) || 1)));
    const surplusMode = settings.surplusMode === 'flexible' ? 'flexible' : 'strict';
    const currency = settings.currency || 'ج.م';

    const todayStr = todayStrInput || toDateStr(new Date());
    const cycle = getCycleBounds(todayStr, startDay);

    const bills = Array.isArray(state.bills) ? state.bills : [];
    const installments = Array.isArray(state.installments) ? state.installments : [];
    const expenses = Array.isArray(state.expenses) ? state.expenses : [];
    const jarTransactions = Array.isArray(state.jarTransactions) ? state.jarTransactions : [];
    const categories = Array.isArray(state.categories) && state.categories.length
      ? state.categories
      : DEFAULT_CATEGORIES;

    // 1. Fixed Bills Envelope & Variance
    let totalExpectedBills = 0;
    let totalPaidBills = 0;
    let billSavingsToJar = 0;
    let billFlexibleAdjustment = 0;

    for (let i = 0; i < bills.length; i++) {
      const b = bills[i];
      const expected = sanitizeAmount(b.expectedAmount);
      totalExpectedBills += expected;
      if (b.paid) {
        const actual = b.actualAmount !== null && b.actualAmount !== undefined
          ? sanitizeAmount(b.actualAmount)
          : expected;
        totalPaidBills += actual;
        const diff = expected - actual;
        if (surplusMode === 'strict') {
          if (diff > 0) {
            billSavingsToJar += diff;
          } else if (diff < 0) {
            billFlexibleAdjustment += diff;
          }
        } else {
          billFlexibleAdjustment += diff;
        }
      }
    }

    // 1b. Periodic Installments Monthly Reserve
    const installmentViews = [];
    let totalMonthlyInstallments = 0;
    for (let i = 0; i < installments.length; i++) {
      const m = computeInstallmentMetrics(installments[i]);
      installmentViews.push(m);
      totalMonthlyInstallments += m.monthlyShare;
    }

    const totalIsolatedFixed = totalExpectedBills + totalMonthlyInstallments;
    const baseFlexibleBudget = Math.max(0, totalBudget - totalIsolatedFixed);

    // 2. Jar Transactions within cycle
    const openingJarBalance = sanitizeAmount(settings.openingJarBalance || 0);
    let totalTransfersToBudget = 0;
    let totalDeficitCovered = 0;
    let manualJarDeposits = 0;
    let manualJarWithdrawals = 0;
    const toBudgetByDate = {};
    const deficitCoveredByDate = {};

    for (let i = 0; i < jarTransactions.length; i++) {
      const tx = jarTransactions[i];
      const amt = sanitizeAmount(tx.amount);
      if (amt <= 0) continue;
      const txDate = tx.date || cycle.todayStr;
      if (txDate < cycle.startStr || txDate > cycle.endStr) continue;

      if (tx.type === 'to_budget') {
        totalTransfersToBudget += amt;
        toBudgetByDate[txDate] = (toBudgetByDate[txDate] || 0) + amt;
      } else if (tx.type === 'cover_deficit') {
        totalDeficitCovered += amt;
        deficitCoveredByDate[txDate] = (deficitCoveredByDate[txDate] || 0) + amt;
      } else if (tx.type === 'deposit') {
        manualJarDeposits += amt;
      } else if (tx.type === 'withdraw') {
        manualJarWithdrawals += amt;
      }
    }

    // 3. Cycle Expenses
    const cycleExpenses = [];
    const flexSpentByDate = {};
    let totalJarExpenses = 0;
    let totalFlexSpentCycle = 0;
    let totalAllExpensesCycle = 0;

    for (let i = 0; i < expenses.length; i++) {
      const ex = expenses[i];
      const amt = sanitizeAmount(ex.amount);
      if (amt <= 0) continue;
      if (ex.date < cycle.startStr || ex.date > cycle.endStr) continue;
      cycleExpenses.push(ex);
      totalAllExpensesCycle += amt;
      if (ex.fromJar) {
        totalJarExpenses += amt;
      } else {
        totalFlexSpentCycle += amt;
        flexSpentByDate[ex.date] = (flexSpentByDate[ex.date] || 0) + amt;
      }
    }

    const initialFlexiblePool = Math.max(0, baseFlexibleBudget + billFlexibleAdjustment);
    const effectiveFlexibleBudget = Math.max(0, initialFlexiblePool + totalTransfersToBudget);

    // 4. Day-by-day deterministic replay
    let flexRemaining = initialFlexiblePool;
    let autoDailySurplusJar = 0;
    let todayDailyLimit = 0;
    let todayFlexSpent = 0;
    let todayNetFlexSpent = 0;
    let todayDeficitCovered = 0;
    let todayStartFlexRemaining = flexRemaining;
    const dailyHistory = [];

    for (let offset = 0; offset < cycle.elapsedDays; offset++) {
      const d = addDays(cycle.cycleStart, offset);
      const dStr = toDateStr(d);
      const remDaysFromD = Math.max(1, cycle.totalDays - offset);

      const addedToBudgetToday = toBudgetByDate[dStr] || 0;
      flexRemaining += addedToBudgetToday;

      const dayLimit = Math.floor(flexRemaining / remDaysFromD);
      const rawSpentOnD = flexSpentByDate[dStr] || 0;
      const coveredOnD = deficitCoveredByDate[dStr] || 0;
      const netFlexSpentOnD = Math.max(0, rawSpentOnD - coveredOnD);
      const isToday = (dStr === cycle.todayStr);

      if (isToday) {
        todayStartFlexRemaining = flexRemaining;
        todayDailyLimit = dayLimit;
        todayFlexSpent = rawSpentOnD;
        todayDeficitCovered = coveredOnD;
        todayNetFlexSpent = netFlexSpentOnD;
      } else {
        flexRemaining -= netFlexSpentOnD;
        let surplusMoved = 0;
        if (surplusMode === 'strict' && dayLimit > 0 && netFlexSpentOnD < dayLimit) {
          const rawSurplus = dayLimit - netFlexSpentOnD;
          surplusMoved = Math.min(rawSurplus, Math.max(0, flexRemaining));
          autoDailySurplusJar += surplusMoved;
          flexRemaining -= surplusMoved;
        }
        dailyHistory.push({
          date: dStr,
          limit: dayLimit,
          spent: rawSpentOnD,
          coveredFromJar: coveredOnD,
          surplusToJar: surplusMoved
        });
      }
    }

    const availableToday = todayDailyLimit - todayNetFlexSpent;
    const remainingFlexEndOfToday = todayStartFlexRemaining - todayNetFlexSpent;

    // 5. Emergency Jar Balance
    const emergencyJarBalance = Math.max(
      0,
      Math.round(
        openingJarBalance +
        autoDailySurplusJar +
        billSavingsToJar +
        manualJarDeposits -
        manualJarWithdrawals -
        totalTransfersToBudget -
        totalDeficitCovered -
        totalJarExpenses
      )
    );

    // 6. Pace & Traffic Light
    const netFlexSpentCycle = Math.max(0, totalFlexSpentCycle - totalDeficitCovered);
    const timeElapsedPct = Math.min(100, Math.max(0, (cycle.elapsedDays / cycle.totalDays) * 100));
    const budgetSpentPct = effectiveFlexibleBudget > 0
      ? Math.max(0, (netFlexSpentCycle / effectiveFlexibleBudget) * 100)
      : (netFlexSpentCycle > 0 ? 100 : 0);

    const expectedSpendSoFar = effectiveFlexibleBudget * (cycle.elapsedDays / cycle.totalDays);
    const idealDailyRate = effectiveFlexibleBudget / cycle.totalDays;
    const rawDaysDiff = idealDailyRate > 0
      ? (netFlexSpentCycle - expectedSpendSoFar) / idealDailyRate
      : 0;
    const paceDaysDiff = Math.round(rawDaysDiff);

    let paceMessage = 'معدل صرفك متوازن تماماً مع أيام الشهر';
    if (paceDaysDiff > 0) {
      paceMessage = 'معدل صرفك أسرع من الشهر بـ ' + arabicDaysLabel(paceDaysDiff);
    } else if (paceDaysDiff < 0) {
      paceMessage = 'أنت متقدم بـ ' + arabicDaysLabel(paceDaysDiff) + ' أمان';
    }

    const relativeOverPacePct = timeElapsedPct > 0
      ? ((budgetSpentPct - timeElapsedPct) / timeElapsedPct) * 100
      : 0;
    const todayConsumedPct = todayDailyLimit > 0
      ? (todayNetFlexSpent / todayDailyLimit) * 100
      : (todayNetFlexSpent > 0 ? 100 : 0);

    let status = 'safe';
    let statusLabel = 'أمان';

    if (
      relativeOverPacePct > 20 ||
      budgetSpentPct >= 90 ||
      remainingFlexEndOfToday <= 0 ||
      availableToday < 0
    ) {
      status = 'austerity';
      statusLabel = 'وضع التقشف';
    } else if (
      relativeOverPacePct >= 10 ||
      todayConsumedPct >= 80
    ) {
      status = 'warning';
      statusLabel = 'تنبيه';
    }

    const futureDays = Math.max(1, cycle.remainingDays - 1);
    const minSafeDailyLimit = remainingFlexEndOfToday > 0
      ? Math.floor(remainingFlexEndOfToday / (availableToday < 0 ? futureDays : cycle.remainingDays))
      : 0;

    // 7. Analytics
    const catTotals = {};
    for (let i = 0; i < categories.length; i++) {
      catTotals[categories[i].id] = 0;
    }
    const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < cycleExpenses.length; i++) {
      const ex = cycleExpenses[i];
      const amt = sanitizeAmount(ex.amount);
      catTotals[ex.categoryId] = (catTotals[ex.categoryId] || 0) + amt;
      const d = parseDateStr(ex.date);
      weekdayTotals[d.getDay()] += amt;
    }

    let topCategory = null;
    let maxCatAmt = 0;
    for (let i = 0; i < categories.length; i++) {
      const c = categories[i];
      const amt = catTotals[c.id] || 0;
      if (amt > maxCatAmt) {
        maxCatAmt = amt;
        topCategory = { id: c.id, name: c.name, amount: amt, color: c.color };
      }
    }

    let topWeekday = null;
    let maxWdAmt = 0;
    for (let w = 0; w < 7; w++) {
      if (weekdayTotals[w] > maxWdAmt) {
        maxWdAmt = weekdayTotals[w];
        topWeekday = { dayIndex: w, name: AR_WEEKDAYS[w], amount: maxWdAmt };
      }
    }

    const netVarianceVsPace = Math.round(expectedSpendSoFar - netFlexSpentCycle);

    const todayExpenses = cycleExpenses
      .filter(function (ex) { return ex.date === cycle.todayStr; })
      .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });

    return {
      currency: currency,
      surplusMode: surplusMode,
      cycle: cycle,
      totalBudget: totalBudget,
      totalExpectedBills: totalExpectedBills,
      totalPaidBills: totalPaidBills,
      totalMonthlyInstallments: totalMonthlyInstallments,
      totalIsolatedFixed: totalIsolatedFixed,
      installmentViews: installmentViews,
      baseFlexibleBudget: baseFlexibleBudget,
      effectiveFlexibleBudget: effectiveFlexibleBudget,
      todayDailyLimit: todayDailyLimit,
      todayFlexSpent: todayFlexSpent,
      todayDeficitCovered: todayDeficitCovered,
      availableToday: availableToday,
      todayDeficit: availableToday < 0 ? Math.abs(availableToday) : 0,
      remainingFlexEndOfToday: Math.round(remainingFlexEndOfToday),
      emergencyJarBalance: emergencyJarBalance,
      autoDailySurplusJar: Math.round(autoDailySurplusJar),
      billSavingsToJar: Math.round(billSavingsToJar),
      totalFlexSpentCycle: Math.round(netFlexSpentCycle),
      totalJarExpenses: Math.round(totalJarExpenses),
      totalAllExpensesCycle: Math.round(totalAllExpensesCycle),
      timeElapsedPct: Math.round(timeElapsedPct * 10) / 10,
      budgetSpentPct: Math.round(budgetSpentPct * 10) / 10,
      paceDaysDiff: paceDaysDiff,
      paceMessage: paceMessage,
      status: status,
      statusLabel: statusLabel,
      minSafeDailyLimit: minSafeDailyLimit,
      todayExpenses: todayExpenses,
      cycleExpenses: cycleExpenses,
      categoryTotals: catTotals,
      topCategory: topCategory,
      topWeekday: topWeekday,
      netVarianceVsPace: netVarianceVsPace,
      dailyHistory: dailyHistory
    };
  }

  return {
    DEFAULT_CATEGORIES: DEFAULT_CATEGORIES,
    AR_WEEKDAYS: AR_WEEKDAYS,
    toDateStr: toDateStr,
    parseDateStr: parseDateStr,
    getCycleBounds: getCycleBounds,
    sanitizeAmount: sanitizeAmount,
    formatNumber: formatNumber,
    formatCurrency: formatCurrency,
    frequencyLabel: frequencyLabel,
    computeInstallmentMetrics: computeInstallmentMetrics,
    calculateState: calculateState
  };
}));
