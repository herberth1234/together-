// Pure money helpers. All amounts are whole US cents.
export type Balance = { user_id: string; balance_cents: number };
export type Debt = { from: string; to: string; cents: number };

export function formatCents(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// "30", "$30.5" and "1,200.00" are valid. Returns null for anything else.
export function parseCents(text: string): number | null {
  const match = /^\$?(\d{1,7})(?:\.(\d{0,2}))?$/.exec(text.trim().replace(/,(?=\d{3}(?:\D|$))/g, ""));
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= 1 && cents <= 100_000_000 ? cents : null;
}

// Matches record_expense in migration 0004: leftover cents go to the first people in id order.
export function previewShares(cents: number, userIds: string[]): Map<string, number> {
  const ids = [...userIds].sort();
  const base = Math.floor(cents / ids.length);
  return new Map(ids.map((id, i) => [id, base + (i < cents % ids.length ? 1 : 0)]));
}

// Turns balances into a short list of suggested payments: the largest debtor pays the largest creditor.
export function simplifyDebts(balances: Balance[]): Debt[] {
  const order = (a: { id: string; cents: number }, b: { id: string; cents: number }) => b.cents - a.cents || (a.id < b.id ? -1 : 1);
  const owes = balances.filter(b => b.balance_cents < 0).map(b => ({ id: b.user_id, cents: -b.balance_cents }));
  const owed = balances.filter(b => b.balance_cents > 0).map(b => ({ id: b.user_id, cents: b.balance_cents }));
  const debts: Debt[] = [];
  while (owes.length && owed.length) {
    owes.sort(order); owed.sort(order);
    const cents = Math.min(owes[0].cents, owed[0].cents);
    debts.push({ from: owes[0].id, to: owed[0].id, cents });
    owes[0].cents -= cents; owed[0].cents -= cents;
    if (owes[0].cents === 0) owes.shift();
    if (owed[0].cents === 0) owed.shift();
  }
  return debts;
}
