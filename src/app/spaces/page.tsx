import { redirect } from "next/navigation";
import SpacesClient from "@/components/spaces-client";
import { createClient } from "@/lib/supabase/server";

export default async function SpacesPage() {
  let supabase;
  try { supabase = await createClient(); } catch { redirect("/"); }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: memberships } = await supabase.from("space_members").select("role, spaces(id,name,description,created_at)").eq("user_id", user.id);
  const spaces = (memberships ?? []).flatMap((m: any) => m.spaces ? [{ ...m.spaces, role: m.role }] : []);
  return <SpacesClient email={user.email ?? ""} initialSpaces={spaces}/>;
}
