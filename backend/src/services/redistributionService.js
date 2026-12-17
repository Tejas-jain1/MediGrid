import { calculateDaysRemaining } from './expiryService.js';

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export function buildRedistributionRecommendations(data, forecastResult) {
  const phcMap = new Map(data.phcs.map((p) => [p.id, p]));
  const medMap = new Map(data.medicines.map((m) => [m.id, m]));
  const forecastMap = new Map(forecastResult.forecasts.map((f) => [f.key, f]));

  const handledKeys = new Set(
    (data.transferLogs || []).map((log) => log.recommendationKey)
  );

  // Track virtual remaining surplus & recipient deficit so we don't double-allocate the same batch or overfill a recipient
  const batchRemainingMap = new Map(data.batches.map((b) => [b.id, b.quantity]));
  const recipientAddedMap = new Map();

  const recommendations = [];

  // Iterate medicines and look for donor batches -> needy recipients
  for (const med of data.medicines) {
    const medBatches = data.batches
      .filter((b) => b.medicineId === med.id && b.quantity > 0)
      .map((b) => ({
        ...b,
        daysRemaining: calculateDaysRemaining(b.expiryDate),
      }))
      // Strictly exclude expired batches or batches expiring in <= 5 days (too close to transfer safely)
      .filter((b) => b.daysRemaining > 5)
      // Prioritize near-expiry batches first so wastage is prevented
      .sort((a, b) => a.daysRemaining - b.daysRemaining);

    // Find needy recipients for this medicine
    const needyRecipients = data.phcs
      .map((phc) => {
        const key = `${phc.id}::${med.id}`;
        const fc = forecastMap.get(key);
        const dailyRate = fc?.adjustedDailyConsumption || 0;
        const usableStock = fc?.usableStock ?? 0;
        const daysCover = dailyRate > 0 ? usableStock / dailyRate : 999;
        // Target 21 days of cover or minStockThreshold, whichever is greater
        const targetStock = Math.max(med.minStockThreshold, Math.ceil(dailyRate * 21));
        const deficit = Math.max(0, targetStock - usableStock);
        return {
          phc,
          dailyRate,
          usableStock,
          daysCover: Number(daysCover.toFixed(1)),
          targetStock,
          deficit,
          riskLevel: fc?.riskLevel || 'Safe',
        };
      })
      .filter((r) => r.dailyRate > 0 && r.deficit >= 15 && (r.daysCover < 18 || r.usableStock < med.minStockThreshold))
      .sort((a, b) => a.daysCover - b.daysCover);

    if (needyRecipients.length === 0) continue;

    for (const batch of medBatches) {
      const donorPhc = phcMap.get(batch.phcId);
      const donorFc = forecastMap.get(`${batch.phcId}::${med.id}`);
      const donorDailyRate = donorFc?.adjustedDailyConsumption || 0;
      const donorUsableStock = donorFc?.usableStock ?? batch.quantity;

      // Donor must keep at least 14 days of safety stock (or min threshold if normal expiry)
      const donorSafetyStock =
        batch.daysRemaining <= 60
          ? Math.min(donorUsableStock, Math.ceil(donorDailyRate * Math.min(14, batch.daysRemaining)))
          : Math.max(med.minStockThreshold, Math.ceil(donorDailyRate * 18));

      // How much stock at donor is excess?
      // Case A: Near-expiry surplus (stock exceeds what donor can consume before batch expiry)
      const donorMaxConsumableBeforeExpiry = Math.floor(donorDailyRate * batch.daysRemaining);
      const expirySurplus =
        batch.daysRemaining <= 60
          ? Math.max(0, donorUsableStock - Math.max(donorMaxConsumableBeforeExpiry, Math.ceil(donorDailyRate * 10)))
          : 0;

      // Case B: General stock surplus beyond safety stock
      const generalSurplus = Math.max(0, donorUsableStock - donorSafetyStock);

      let availableSurplusFromBatch = Math.min(
        batchRemainingMap.get(batch.id) || 0,
        Math.max(expirySurplus, generalSurplus)
      );

      if (availableSurplusFromBatch < 15) continue;

      for (const recipient of needyRecipients) {
        if (recipient.phc.id === batch.phcId) continue;
        if (availableSurplusFromBatch < 15) break;

        const recKey = `${batch.batchNumber}::${batch.phcId}::${recipient.phc.id}`;
        if (handledKeys.has(recKey)) continue;

        const alreadyAdded = recipientAddedMap.get(`${recipient.phc.id}::${med.id}`) || 0;
        const remainingDeficit = Math.max(0, recipient.deficit - alreadyAdded);
        if (remainingDeficit < 15) continue;

        // Ensure recipient can consume the transferred stock BEFORE the batch expires (with 3-day transit/dispense margin)
        const effectiveConsumableDays = Math.max(0, batch.daysRemaining - 3);
        const recipientMaxAbsorbable = Math.max(
          0,
          Math.floor(recipient.dailyRate * effectiveConsumableDays - (recipient.usableStock + alreadyAdded))
        );

        const rawTransferQty = Math.min(
          availableSurplusFromBatch,
          remainingDeficit,
          recipientMaxAbsorbable
        );

        // Round down to clean increments of 5 for operational practicality
        const suggestedQuantity = Math.floor(rawTransferQty / 5) * 5;
        if (suggestedQuantity < 15) continue;

        const distanceKm = haversineKm(
          donorPhc.latitude,
          donorPhc.longitude,
          recipient.phc.latitude,
          recipient.phc.longitude
        );

        const isExpiryPrevention = batch.daysRemaining <= 60;
        const priority =
          isExpiryPrevention && recipient.daysCover <= 10
            ? 'Urgent'
            : isExpiryPrevention || recipient.daysCover <= 10
              ? 'High'
              : 'Moderate';

        const recipientNewCoverDays = Number(
          ((recipient.usableStock + alreadyAdded + suggestedQuantity) / recipient.dailyRate).toFixed(1)
        );
        const donorRemainingStock = donorUsableStock - suggestedQuantity;
        const donorNewCoverDays =
          donorDailyRate > 0 ? Number((donorRemainingStock / donorDailyRate).toFixed(1)) : null;

        const rationale = isExpiryPrevention
          ? `${donorPhc.name} holds ${batch.quantity} ${med.unit} in batch ${batch.batchNumber} expiring in ${batch.daysRemaining} days, exceeding local demand (${donorDailyRate}/day). ${recipient.phc.name} has only ${recipient.daysCover} days of cover (${recipient.dailyRate}/day) and can consume ${suggestedQuantity} ${med.unit} before expiry.`
          : `${donorPhc.name} has excess ${med.name} (${donorUsableStock} ${med.unit}), whereas ${recipient.phc.name} is at ${recipient.daysCover} days of cover (below ${med.minStockThreshold} ${med.unit} threshold). Transferring ${suggestedQuantity} ${med.unit} restores ${recipientNewCoverDays} days of cover.`;

        recommendations.push({
          recommendationKey: recKey,
          priority,
          categoryTag: isExpiryPrevention ? 'Expiry Prevention + Shortage Relief' : 'Stock Balancing',
          medicineId: med.id,
          medicineName: med.name,
          unit: med.unit,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          expiryDate: batch.expiryDate,
          daysRemaining: batch.daysRemaining,
          fromPhcId: donorPhc.id,
          fromPhcName: donorPhc.name,
          fromLat: donorPhc.latitude,
          fromLng: donorPhc.longitude,
          donorCurrentStock: donorUsableStock,
          donorDailyConsumption: donorDailyRate,
          donorProjectedCoverAfterTransfer: donorNewCoverDays,
          toPhcId: recipient.phc.id,
          toPhcName: recipient.phc.name,
          toLat: recipient.phc.latitude,
          toLng: recipient.phc.longitude,
          recipientCurrentStock: recipient.usableStock,
          recipientDailyConsumption: recipient.dailyRate,
          recipientCurrentCoverDays: recipient.daysCover,
          recipientProjectedCoverAfterTransfer: recipientNewCoverDays,
          suggestedQuantity,
          distanceKm,
          rationale,
        });

        availableSurplusFromBatch -= suggestedQuantity;
        batchRemainingMap.set(batch.id, (batchRemainingMap.get(batch.id) || 0) - suggestedQuantity);
        recipientAddedMap.set(`${recipient.phc.id}::${med.id}`, alreadyAdded + suggestedQuantity);
      }
    }
  }

  const priorityRank = { Urgent: 0, High: 1, Moderate: 2 };
  recommendations.sort((a, b) => {
    const pDiff = (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
    if (pDiff !== 0) return pDiff;
    return a.daysRemaining - b.daysRemaining;
  });

  const executedTransfers = (data.transferLogs || []).filter((t) => t.status === 'Executed');
  const totalUnitsMoved = executedTransfers.reduce((sum, t) => sum + t.quantity, 0);

  return {
    summary: {
      pendingCount: recommendations.length,
      urgentCount: recommendations.filter((r) => r.priority === 'Urgent').length,
      potentialUnitsSavedFromExpiry: recommendations
        .filter((r) => r.daysRemaining <= 60)
        .reduce((sum, r) => sum + r.suggestedQuantity, 0),
      executedCount: executedTransfers.length,
      totalUnitsRedistributed: totalUnitsMoved,
    },
    recommendations,
    transferLogs: (data.transferLogs || []).map((log) => ({
      ...log,
      fromPhcName: phcMap.get(log.fromPhcId)?.name || log.fromPhcId,
      toPhcName: phcMap.get(log.toPhcId)?.name || log.toPhcId,
      medicineName: medMap.get(log.medicineId)?.name || log.medicineId,
      unit: medMap.get(log.medicineId)?.unit || 'units',
    })),
  };
}
