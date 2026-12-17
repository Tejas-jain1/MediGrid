export function calculateDaysRemaining(expiryDateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDateStr);
  expiry.setHours(0, 0, 0, 0);
  return Math.ceil((expiry - today) / 86400000);
}

export function classifyExpiryStatus(daysRemaining) {
  if (daysRemaining <= 0) return 'Expired';
  if (daysRemaining <= 30) return 'Critical';
  if (daysRemaining <= 60) return 'Warning';
  return 'Safe';
}

export function buildExpiryReport(data, forecastsByKey = null) {
  const phcMap = new Map(data.phcs.map((p) => [p.id, p]));
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));

  // Precompute avg daily consumption per (phcId, medicineId) if not provided
  const dailyRateMap = new Map();
  if (forecastsByKey) {
    for (const [k, f] of forecastsByKey.entries()) {
      dailyRateMap.set(k, f.adjustedDailyConsumption);
    }
  } else {
    const grouped = new Map();
    for (const row of data.consumptionHistory) {
      const key = `${row.phcId}::${row.medicineId}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(row.unitsConsumed);
    }
    for (const [key, values] of grouped.entries()) {
      const recent = values.slice(-7);
      const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
      dailyRateMap.set(key, Number(avg.toFixed(2)));
    }
  }

  const enrichedBatches = data.batches.map((batch) => {
    const daysRemaining = calculateDaysRemaining(batch.expiryDate);
    const alertLevel = classifyExpiryStatus(daysRemaining);
    const phc = phcMap.get(batch.phcId);
    const medicine = medMap.get(batch.medicineId);
    const key = `${batch.phcId}::${batch.medicineId}`;
    const dailyRate = dailyRateMap.get(key) ?? 0;

    // Estimate units that will NOT be consumed before expiry at current PHC
    const maxConsumableBeforeExpiry =
      daysRemaining > 0 ? Math.floor(dailyRate * daysRemaining) : 0;
    const estimatedUnusedAtExpiry =
      daysRemaining > 0 ? Math.max(0, batch.quantity - maxConsumableBeforeExpiry) : batch.quantity;

    // Find candidate PHCs that can absorb excess stock before expiry (never for expired batches)
    const candidateReceivers = [];
    if (daysRemaining > 5 && batch.quantity > 0 && (alertLevel === 'Critical' || alertLevel === 'Warning')) {
      for (const targetPhc of data.phcs) {
        if (targetPhc.id === batch.phcId) continue;
        const targetKey = `${targetPhc.id}::${batch.medicineId}`;
        const targetRate = dailyRateMap.get(targetKey) ?? 0;
        if (targetRate <= 0) continue;

        const targetUsableStock = data.batches
          .filter(
            (b) =>
              b.phcId === targetPhc.id &&
              b.medicineId === batch.medicineId &&
              calculateDaysRemaining(b.expiryDate) > 0
          )
          .reduce((sum, b) => sum + b.quantity, 0);

        const targetCoverDays = Number((targetUsableStock / targetRate).toFixed(1));
        const capacityBeforeExpiry = Math.max(
          0,
          Math.floor(targetRate * Math.max(0, daysRemaining - 3) - targetUsableStock)
        );

        if (capacityBeforeExpiry >= 10 && targetCoverDays < 25) {
          candidateReceivers.push({
            phcId: targetPhc.id,
            phcName: targetPhc.name,
            dailyConsumption: targetRate,
            currentCoverDays: targetCoverDays,
            absorbableQuantity: capacityBeforeExpiry,
          });
        }
      }
      candidateReceivers.sort((a, b) => a.currentCoverDays - b.currentCoverDays);
    }

    return {
      ...batch,
      phcName: phc?.name || batch.phcId,
      district: phc?.district || '',
      medicineName: medicine?.name || batch.medicineId,
      category: medicine?.category || '',
      unit: medicine?.unit || 'units',
      daysRemaining,
      alertLevel,
      isExpired: alertLevel === 'Expired',
      isUsable: alertLevel !== 'Expired' && batch.quantity > 0,
      phcDailyConsumption: dailyRate,
      estimatedUnusedAtExpiry,
      candidateReceivers: candidateReceivers.slice(0, 3),
    };
  });

  enrichedBatches.sort((a, b) => a.daysRemaining - b.daysRemaining);

  const activeBatches = enrichedBatches.filter((b) => b.quantity > 0);
  const summary = {
    expiredBatchesCount: activeBatches.filter((b) => b.alertLevel === 'Expired').length,
    expiredQuantity: activeBatches
      .filter((b) => b.alertLevel === 'Expired')
      .reduce((s, b) => s + b.quantity, 0),
    criticalBatchesCount: activeBatches.filter((b) => b.alertLevel === 'Critical').length,
    criticalQuantity: activeBatches
      .filter((b) => b.alertLevel === 'Critical')
      .reduce((s, b) => s + b.quantity, 0),
    warningBatchesCount: activeBatches.filter((b) => b.alertLevel === 'Warning').length,
    warningQuantity: activeBatches
      .filter((b) => b.alertLevel === 'Warning')
      .reduce((s, b) => s + b.quantity, 0),
    safeBatchesCount: activeBatches.filter((b) => b.alertLevel === 'Safe').length,
    safeQuantity: activeBatches
      .filter((b) => b.alertLevel === 'Safe')
      .reduce((s, b) => s + b.quantity, 0),
  };

  summary.totalQuantityAtRisk = summary.criticalQuantity + summary.warningQuantity;

  const alerts = activeBatches
    .filter((b) => b.alertLevel !== 'Safe')
    .map((b) => ({
      id: `exp-${b.id}`,
      severity: b.alertLevel === 'Expired' || b.alertLevel === 'Critical' ? 'Critical' : 'Warning',
      type: b.alertLevel === 'Expired' ? 'Expired Batch Quarantine' : 'Near-Expiry Alert',
      phcId: b.phcId,
      phcName: b.phcName,
      medicineId: b.medicineId,
      medicineName: b.medicineName,
      batchNumber: b.batchNumber,
      quantity: b.quantity,
      daysRemaining: b.daysRemaining,
      message:
        b.alertLevel === 'Expired'
          ? `Batch ${b.batchNumber} (${b.quantity} ${b.unit}) expired ${Math.abs(b.daysRemaining)} day(s) ago. Quarantine immediately; do not transfer or dispense.`
          : `Batch ${b.batchNumber} (${b.quantity} ${b.unit}) expires in ${b.daysRemaining} day(s). ~${b.estimatedUnusedAtExpiry} ${b.unit} may go unused without redistribution.`,
      candidateReceivers: b.candidateReceivers,
    }));

  return {
    summary,
    batches: enrichedBatches,
    alerts,
  };
}
