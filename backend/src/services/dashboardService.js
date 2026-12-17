import { calculateDaysRemaining } from './expiryService.js';

export function buildDashboardOverview(data, expiryReport, forecastResult, redistributionResult) {
  const phcSummaries = data.phcs.map((phc) => {
    const phcBatches = data.batches.filter((b) => b.phcId === phc.id && b.quantity > 0);
    let usableUnits = 0;
    let expiredUnits = 0;
    let nearExpiryUnits = 0;

    for (const b of phcBatches) {
      const days = calculateDaysRemaining(b.expiryDate);
      if (days <= 0) {
        expiredUnits += b.quantity;
      } else {
        usableUnits += b.quantity;
        if (days <= 60) nearExpiryUnits += b.quantity;
      }
    }

    const phcForecasts = forecastResult.forecasts.filter((f) => f.phcId === phc.id);
    const criticalMedsCount = phcForecasts.filter((f) => f.riskLevel === 'Critical').length;
    const highRiskMedsCount = phcForecasts.filter((f) => f.riskLevel === 'High').length;

    let stockStatus = 'Optimal';
    if (criticalMedsCount > 0 || expiredUnits > 0) {
      stockStatus = 'Critical';
    } else if (highRiskMedsCount > 0 || nearExpiryUnits > 0) {
      stockStatus = 'Watch';
    }

    return {
      ...phc,
      usableUnits,
      expiredUnits,
      nearExpiryUnits,
      totalInventoryUnits: usableUnits + expiredUnits,
      monitoredMedicinesCount: phcForecasts.length,
      criticalMedsCount,
      highRiskMedsCount,
      stockStatus,
    };
  });

  // Category-wise usable stock breakdown
  const categoryMap = new Map();
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));
  for (const b of data.batches) {
    if (b.quantity <= 0 || calculateDaysRemaining(b.expiryDate) <= 0) continue;
    const med = medMap.get(b.medicineId);
    const cat = med?.category || 'Other';
    categoryMap.set(cat, (categoryMap.get(cat) || 0) + b.quantity);
  }
  const stockByCategory = Array.from(categoryMap.entries()).map(([category, quantity]) => ({
    category,
    quantity,
  }));

  // Total available usable stock across grid
  const totalAvailableStock = phcSummaries.reduce((sum, p) => sum + p.usableUnits, 0);
  const criticalStockCount = forecastResult.forecasts.filter(
    (f) => f.riskLevel === 'Critical' || f.riskLevel === 'High'
  ).length;

  // Combine expiry alerts and shortage alerts into unified recent alerts
  const shortageAlerts = forecastResult.forecasts
    .filter((f) => f.riskLevel === 'Critical' || f.riskLevel === 'High')
    .slice(0, 8)
    .map((f) => ({
      id: `shortage-${f.key}`,
      severity: f.riskLevel === 'Critical' ? 'Critical' : 'Warning',
      type: 'Predicted Stock Shortage',
      phcId: f.phcId,
      phcName: f.phcName,
      medicineId: f.medicineId,
      medicineName: f.medicineName,
      message: `${f.medicineName} at ${f.phcName}: ${f.usableStock} ${f.unit} remaining (${f.daysUntilStockout !== null ? `~${f.daysUntilStockout} days cover` : 'below threshold'}).`,
    }));

  const recentAlerts = [...expiryReport.alerts.slice(0, 6), ...shortageAlerts].slice(0, 10);

  return {
    dataSource: data.dataSource,
    isDemoData: data.dataSource === 'synthetic_demo',
    kpis: {
      totalPhcs: data.phcs.length,
      totalMedicines: data.medicines.length,
      totalAvailableStock,
      medicinesNearingExpiry:
        expiryReport.summary.criticalBatchesCount + expiryReport.summary.warningBatchesCount,
      quantityAtRiskOfExpiry: expiryReport.summary.totalQuantityAtRisk,
      expiredQuantity: expiryReport.summary.expiredQuantity,
      criticalStockItems: criticalStockCount,
      pendingRedistributions: redistributionResult.summary.pendingCount,
    },
    phcComparison: phcSummaries.map((p) => ({
      phcId: p.id,
      name: p.name.replace(' PHC', '').replace(' Rural Health Centre', ''),
      usableUnits: p.usableUnits,
      nearExpiryUnits: p.nearExpiryUnits,
      expiredUnits: p.expiredUnits,
      stockStatus: p.stockStatus,
    })),
    expiryDistribution: [
      { name: 'Safe (>60d)', value: expiryReport.summary.safeQuantity, color: '#10b981' },
      { name: 'Warning (31-60d)', value: expiryReport.summary.warningQuantity, color: '#f59e0b' },
      { name: 'Critical (<=30d)', value: expiryReport.summary.criticalQuantity, color: '#ef4444' },
      { name: 'Expired', value: expiryReport.summary.expiredQuantity, color: '#64748b' },
    ],
    stockByCategory,
    phcSummaries,
    shortageOverview: forecastResult.forecasts.slice(0, 8),
    recentAlerts,
    topRecommendations: redistributionResult.recommendations.slice(0, 4),
  };
}
