export async function defaultScanProviders({ data, now, scheduled = false, sinceDays, checkpoint, healthPath }) {
  const { createRegistry } = await import("../sources/registry.mjs");
  const { runScan } = await import("../sources/scanner.mjs");
  const { loadCatalogEntries } = await import("../scripts/scan.mjs");
  const registry = await createRegistry({ healthPath, settings: data.settings || {} });
  try {
    const entriesByProvider = await loadCatalogEntries();
    for (const provider of registry.providers) {
      if (!entriesByProvider[provider.id]?.length)
        entriesByProvider[provider.id] = [{ provider: provider.id }];
    }
    // Sample across providers so one daily run stays polite and bounded.
    const limit = Math.min(
      200,
      Math.max(10, Number(data.settings?.scanLimit) || 100),
    );
    const sampled = {};
    const providerIds = Object.keys(entriesByProvider);
    let taken = 0;
    let index = 0;
    while (taken < limit) {
      let progressed = false;
      for (const id of providerIds) {
        const list = entriesByProvider[id] || [];
        if (index < list.length && taken < limit) {
          sampled[id] = sampled[id] || [];
          sampled[id].push(list[index]);
          taken += 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      index += 1;
    }
    for (const id of providerIds) entriesByProvider[id] = sampled[id] || [];
    const manualCheckpoint = data.scanCheckpoint;
    const scanResult = await runScan({
      registry,
      data,
      profile: data.structuredProfile || data.profile || null,
      entriesByProvider,
      now,
      scheduled, checkpoint,
      sinceDays: sinceDays || Number(data.settings?.scanSinceDays) || 7,
    });
    if (scheduled) data.scanCheckpoint = manualCheckpoint;
    const { runPostScan } = await import("../core/review.mjs");
    const post = runPostScan(data, { now });
    scanResult.summary.postScan = post;
    return scanResult;
  } finally {
    registry.close();
  }
}
