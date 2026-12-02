import type { SupabaseClient } from "@supabase/supabase-js";
import type { Balance } from "./money";

// Hand-written row types for migration 0004. No generated DB types yet.
export type SpaceMember = { user_id: string; label: string; has_chosen_name: boolean; is_you: boolean };
export type Expense = {
  id: string; seq: number; description: string; amount_cents: number; paid_by: string; recorded_by: string;
  created_at: string; canceled_by: string | null; canceled_at: string | null;
  expense_splits: { user_id: string; share_cents: number }[];
};
export type Settlement = {
  id: string; seq: number; from_user: string; to_user: string; amount_cents: number; recorded_by: string;
  created_at: string; canceled_by: string | null; canceled_at: string | null;
};
export type ExpenseData = { members: SpaceMember[]; balances: Balance[]; expenses: Expense[]; settlements: Settlement[] };

export async function fetchExpenses(supabase: SupabaseClient, spaceId: string): Promise<ExpenseData> {
  const [members, balances, expenses, settlements] = await Promise.all([
    supabase.rpc("list_space_members", { target_space_id: spaceId }),
    supabase.rpc("get_space_balances", { target_space_id: spaceId }),
    supabase.from("expenses")
      .select("id,seq,description,amount_cents,paid_by,recorded_by,created_at,canceled_by,canceled_at,expense_splits(user_id,share_cents)")
      .eq("space_id", spaceId).order("seq", { ascending: false }).limit(50),
    supabase.from("settlements")
      .select("id,seq,from_user,to_user,amount_cents,recorded_by,created_at,canceled_by,canceled_at")
      .eq("space_id", spaceId).order("seq", { ascending: false }).limit(50),
  ]);
  const failed = members.error ?? balances.error ?? expenses.error ?? settlements.error;
  if (failed) throw failed;
  return {
    members: members.data ?? [], balances: balances.data ?? [],
    expenses: expenses.data ?? [], settlements: settlements.data ?? [],
  };
}

// The caller makes recordId and reuses it on retry, so one save is never stored twice.
export const recordExpense = (supabase: SupabaseClient, recordId: string, spaceId: string, e: { description: string; cents: number; payer: string; people: string[] }) =>
  supabase.rpc("record_expense", {
    record_id: recordId, target_space_id: spaceId, expense_description: e.description,
    total_cents: e.cents, payer_id: e.payer, participant_ids: e.people,
  });

export const recordSettlement = (supabase: SupabaseClient, recordId: string, spaceId: string, s: { from: string; to: string; cents: number }) =>
  supabase.rpc("record_settlement", { record_id: recordId, target_space_id: spaceId, payer_id: s.from, receiver_id: s.to, total_cents: s.cents });

export const cancelExpense = (supabase: SupabaseClient, id: string) => supabase.rpc("cancel_expense", { record_id: id });
export const cancelSettlement = (supabase: SupabaseClient, id: string) => supabase.rpc("cancel_settlement", { record_id: id });
export const setMyName = (supabase: SupabaseClient, spaceId: string, name: string) =>
  supabase.rpc("set_my_space_name", { target_space_id: spaceId, new_name: name });
