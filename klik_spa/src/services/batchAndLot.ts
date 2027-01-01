/** Cart lines without a batch or dispensing lot. Empty when nothing is missing or the check is off. */
export async function getMissingBatchOrLot(items: Array<Record<string, unknown>>): Promise<string[]> {
  const response = await fetch('/api/method/klik_pos.api.batch_and_lot.get_missing_batch_or_lot', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Frappe-CSRF-Token': window.csrf_token
    },
    body: JSON.stringify({ items }),
    credentials: 'include'
  });
  if (!response.ok) throw new Error('Batch and lot check failed');
  const result = await response.json();
  return Array.isArray(result?.message) ? result.message : [];
}
