
import { redirect } from "next/navigation";
import SpacesClient from "@/components/spaces-client";
import { createClient } from "@/lib/supabase/server";

type SpaceRow = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
};

type MembershipRow = {
  role: string;
  spaces: SpaceRow | SpaceRow[] | null;
};

export default async function SpacesPage() {
  let supabase;

  try {
    supabase = await createClient();
  } catch (error) {
    console.error("SUPABASE CLIENT ERROR:", error);
    redirect("/");
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    console.error("AUTH ERROR:", authError.message);
  }

  if (!user) {
    redirect("/login");
  }

  const {
    data: memberships,
    error: membershipError,
  } = await supabase
    .from("space_members")
    .select("role, spaces(id,name,description,created_at)")
    .eq("user_id", user.id);

  if (membershipError) {
    console.error("SPACES QUERY ERROR:", membershipError.message);
  }

  const spaces = (memberships ?? []).flatMap(
    (membership: MembershipRow) => {
      const space = Array.isArray(membership.spaces)
        ? membership.spaces[0]
        : membership.spaces;

      return space
        ? [{ ...space, role: membership.role }]
        : [];
    }
  );

  console.log("TOGETHER USER ID:", user.id);
  console.log("SPACE MEMBERSHIPS:", memberships);
  console.log("SPACES FOUND:", spaces);

  return (
    <SpacesClient
      email={user.email ?? ""}
      initialSpaces={spaces}
    />
  );
}
