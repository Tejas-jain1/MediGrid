import { calculateDaysRemaining } from './expiryService.js';

export const SEASONAL_SCENARIOS = {
  baseline: {
    id: 'baseline',
    label: 'Normal Baseline (7-Day Moving Avg)',
    description: 'Uses observed 7-day moving average consumption with no outbreak surge multiplier.',
    surgeTags: [],
    multiplier: 1.0,
  },
  dengue: {
    id: 'dengue',
    label: 'Dengue Outbreak Surge (+45%)',
    description: 'Applies a synthetic +45% demand stress test to antipyretics & ORS (demo scenario).',
    surgeTags: ['Dengue'],
    multiplier: 1.45,
  },
  malaria: {
    id: 'malaria',
    label: 'Malaria Vector Surge (+50%)',
    description: 'Applies a synthetic +50% demand stress test to antimalarial medicines (demo scenario).',
    surgeTags: ['Malaria'],
    multiplier: 1.5,
  },
  monsoon: {
    id: 'monsoon',
    label: 'Peak Monsoon Combined Surge (+35%)',
    description: 'Applies a synthetic +35% demand stress test across monsoon-linked essential medicines.',
    surgeTags: ['Dengue', 'Malaria', 'Monsoon'],
    multiplier: 1.35,
  },
};

function addDaysIso(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function buildForecasts(data, scenarioId = 'baseline') {
  const scenario = SEASONAL_SCENARIOS[scenarioId] || SEASONAL_SCENARIOS.baseline;
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));

  // Group historical logs per (phcId, medicineId)
  const historyMap = new Map();
  for (const row of data.consumptionHistory) {
    const key = `${row.phcId}::${row.medicineId}`;
    if (!historyMap.has(key)) historyMap.set(key, []);
    historyMap.get(key).push(row);
  }

  for (const arr of historyMap.values()) {
    arr.sort((a, b) => a.logDate.localeCompare(b.logDate));
  }

  const forecasts = [];

  for (const phc of data.phcs) {
    for (const med of data.medicines) {
      const key = `${phc.id}::${med.id}`;
      const logs = historyMap.get(key) || [];
      const matchingBatches = data.batches.filter(
        (b) => b.phcId === phc.id && b.medicineId === med.id
      );

      let usableStock = 0;
      let expiredStock = 0;
      for (const b of matchingBatches) {
        if (calculateDaysRemaining(b.expiryDate) > 0) {
          usableStock += b.quantity;
        } else {
          expiredStock += b.quantity;
        }
      }

      // Skip combinations that have neither stock nor consumption logs
      if (usableStock === 0 && expiredStock === 0 && logs.length === 0) {
        continue;
      }

      const recentWindow = logs.slice(-7);
      const historyDays = logs.length;

      let baseAvgDaily = 0;
      let dataQuality = 'Sufficient';
      if (historyDays === 0) {
        dataQuality = 'Unavailable';
      } else {
        baseAvgDaily =
          recentWindow.reduce((sum, item) => sum + item.unitsConsumed, 0) / recentWindow.length;
        if (historyDays < 5) {
          dataQuality = 'Insufficient History';
        }
      }

      const matchesScenario =
        scenario.surgeTags.length > 0 &&
        scenario.surgeTags.some((tag) => (med.seasonalTag || '').includes(tag));

      const appliedMultiplier = matchesScenario ? scenario.multiplier : 1.0;
      const adjustedDailyConsumption = Number((baseAvgDaily * appliedMultiplier).toFixed(2));
      const baseDailyConsumption = Number(baseAvgDaily.toFixed(2));

      let daysUntilStockout = null;
      let estimatedStockoutDate = null;
      let riskLevel = 'Safe';
      let explanation = '';

      if (dataQuality === 'Unavailable') {
        riskLevel = usableStock < med.minStockThreshold ? 'High' : 'Insufficient Data';
        explanation = `No historical consumption logs available for ${med.name} at ${phc.name}. Threshold check only (${usableStock} usable vs ${med.minStockThreshold} min).`;
      } else if (adjustedDailyConsumption <= 0) {
        riskLevel = 'No Consumption';
        explanation = `Average daily consumption is 0 ${med.unit}/day over the last ${recentWindow.length} day(s); stockout date is undefined while demand remains zero.`;
      } else {
        daysUntilStockout = Number((usableStock / adjustedDailyConsumption).toFixed(1));
        const stockoutWholeDays = Math.floor(daysUntilStockout);
        estimatedStockoutDate = addDaysIso(stockoutWholeDays);

        if (daysUntilStockout <= 7 || usableStock < med.minStockThreshold * 0.5) {
          riskLevel = 'Critical';
        } else if (daysUntilStockout <= 14 || usableStock < med.minStockThreshold) {
          riskLevel = 'High';
        } else if (daysUntilStockout <= 30) {
          riskLevel = 'Moderate';
        } else {
          riskLevel = 'Safe';
        }

        const qualityNote =
          dataQuality === 'Insufficient History'
            ? ` (Preliminary: only ${historyDays} days of history available.)`
            : '';
        const surgeNote = matchesScenario
          ? ` Includes synthetic ${scenario.label} multiplier (${appliedMultiplier}x).`
          : '';

        explanation = `Usable stock (${usableStock} ${med.unit}) ÷ ${adjustedDailyConsumption} ${med.unit}/day (7-day moving average) = ~${daysUntilStockout} days of cover.${surgeNote}${qualityNote}`;
      }

      // Build 14-day projected stock series
      const projection14Day = [];
      for (let day = 0; day <= 14; day += 2) {
        const projected =
          adjustedDailyConsumption > 0
            ? Math.max(0, Math.round(usableStock - day * adjustedDailyConsumption))
            : usableStock;
        projection14Day.push({
          day: day === 0 ? 'Today' : `+${day}d`,
          projectedStock: projected,
          threshold: med.minStockThreshold,
        });
      }

      forecasts.push({
        key,
        phcId: phc.id,
        phcName: phc.name,
        district: phc.district,
        medicineId: med.id,
        medicineName: med.name,
        category: med.category,
        unit: med.unit,
        seasonalTag: med.seasonalTag,
        minStockThreshold: med.minStockThreshold,
        usableStock,
        expiredStock,
        baseDailyConsumption,
        adjustedDailyConsumption,
        appliedMultiplier,
        historyDays,
        dataQuality,
        daysUntilStockout,
        estimatedStockoutDate,
        predictedStockIn7Days:
          adjustedDailyConsumption > 0
            ? Math.max(0, Math.round(usableStock - 7 * adjustedDailyConsumption))
            : usableStock,
        predictedStockIn14Days:
          adjustedDailyConsumption > 0
            ? Math.max(0, Math.round(usableStock - 14 * adjustedDailyConsumption))
            : usableStock,
        riskLevel,
        explanation,
        projection14Day,
        historySeries: logs.slice(-10).map((l) => ({
          date: l.logDate.slice(5),
          consumed: l.unitsConsumed,
        })),
      });
    }
  }

  const riskOrder = {
    Critical: 0,
    High: 1,
    Moderate: 2,
    'Insufficient Data': 3,
    Safe: 4,
    'No Consumption': 5,
  };
  forecasts.sort((a, b) => {
    const rDiff = (riskOrder[a.riskLevel] ?? 9) - (riskOrder[b.riskLevel] ?? 9);
    if (rDiff !== 0) return rDiff;
    return (a.daysUntilStockout ?? 9999) - (b.daysUntilStockout ?? 9999);
  });

  const summary = {
    scenario,
    totalMonitoredPairs: forecasts.length,
    criticalCount: forecasts.filter((f) => f.riskLevel === 'Critical').length,
    highRiskCount: forecasts.filter((f) => f.riskLevel === 'High').length,
    moderateRiskCount: forecasts.filter((f) => f.riskLevel === 'Moderate').length,
    safeCount: forecasts.filter((f) => f.riskLevel === 'Safe').length,
    edgeCaseCount: forecasts.filter(
      (f) => f.riskLevel === 'No Consumption' || f.dataQuality !== 'Sufficient'
    ).length,
    isSyntheticDemoForecast: data.dataSource === 'synthetic_demo',
    disclaimer:
      'Operational baseline forecast computed via 7-day moving average on historical consumption data. Synthetic demo data is not a clinically validated epidemiological prediction.',
  };

  return {
    summary,
    scenarios: Object.values(SEASONAL_SCENARIOS),
    forecasts,
  };
}
