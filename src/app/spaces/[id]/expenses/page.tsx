import { redirect } from "next/navigation";
import ExpensesClient from "@/components/expenses-client";
import { fetchExpenses, type ExpenseData } from "@/lib/expenses";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ExpensesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let supabase;
  try { supabase = await createClient(); } catch { redirect("/"); }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!UUID.test(id)) redirect("/spaces");

  // RLS returns no row when the signed-in user isn't a member of this Space.
  const { data: space, error } = await supabase.from("spaces").select("id,name").eq("id", id).maybeSingle();
  if (error) throw new Error("Couldn't load this Space.");
  if (!space) redirect("/spaces");

  let initial: ExpenseData | null = null;
  try { initial = await fetchExpenses(supabase, space.id); } catch { /* The client shows an error and retries. */ }
  return <ExpensesClient key={space.id} spaceId={space.id} spaceName={space.name} userId={user.id} initial={initial}/>;
}
