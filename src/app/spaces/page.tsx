import { redirect } from "next/navigation";
import SpacesClient from "@/components/spaces-client";
import { createClient } from "@/lib/supabase/server";

type SpaceRow = { id: string; name: string; description: string | null; created_at: string };
// space_members.space_id -> spaces is many-to-one, so PostgREST returns an object (or null);
// the untyped client infers an array, so accept both shapes.
type MembershipRow = { role: string; spaces: SpaceRow | SpaceRow[] | null };

export default async function SpacesPage() {
  let supabase;
  try { supabase = await createClient(); } catch { redirect("/"); }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: memberships } = await supabase.from("space_members").select("role, spaces(id,name,description,created_at)").eq("user_id", user.id);
  const spaces = (memberships ?? []).flatMap((m: MembershipRow) => {
    const space = Array.isArray(m.spaces) ? m.spaces[0] : m.spaces;
    return space ? [{ ...space, role: m.role }] : [];
  });
  return <SpacesClient email={user.email ?? ""} initialSpaces={spaces}/>;
}
