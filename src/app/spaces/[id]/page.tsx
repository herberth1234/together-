import { redirect } from "next/navigation";
import GroceryClient from "@/components/grocery-client";
import { fetchGroceries, type GroceryData } from "@/lib/groceries";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function SpacePage({ params }: { params: Promise<{ id: string }> }) {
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

  let initial: GroceryData | null = null;
  try { initial = await fetchGroceries(supabase, space.id); } catch { /* The client shows an error and retries. */ }
  return <GroceryClient key={space.id} spaceId={space.id} spaceName={space.name} userId={user.id} initial={initial}/>;
}
