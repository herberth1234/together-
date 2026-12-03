
import { redirect, notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import GroceriesClient from "@/components/groceries-client";

type Props = {
  params: Promise<{ spaceId: string }>;
};

export default async function GroceriesPage({ params }: Props) {
  const { spaceId } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: membership } = await supabase
    .from("space_members")
    .select("role, spaces(id, name)")
    .eq("space_id", spaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership) notFound();

  const spaceData = membership.spaces;
  const space = Array.isArray(spaceData) ? spaceData[0] : spaceData;

  if (!space) notFound();

  const { data: lists, error: listsError } = await supabase
    .from("grocery_lists")
    .select("id, space_id, name, description, created_at")
    .eq("space_id", spaceId)
    .is("archived_at", null)
    .order("created_at", { ascending: true });

  if (listsError) {
    console.error("GROCERY LIST ERROR:", listsError.message);
  }

  const { data: categories, error: categoriesError } = await supabase
    .from("grocery_categories")
    .select("id, name, icon, color")
    .eq("space_id", spaceId)
    .order("name");

  if (categoriesError) {
    console.error("GROCERY CATEGORY ERROR:", categoriesError.message);
  }

  const initialLists = lists ?? [];
  const initialCategories = categories ?? [];

  let initialItems = [];

  if (initialLists.length > 0) {
    const { data: items, error: itemsError } = await supabase
      .from("grocery_items")
      .select(
        "id, list_id, name, quantity, unit, category, notes, is_purchased, position, created_at, category_id"
      )
      .eq("list_id", initialLists[0].id)
      .order("position", { ascending: true });

    if (itemsError) {
      console.error("GROCERY ITEMS ERROR:", itemsError.message);
    }

    initialItems = items ?? [];
  }

  return (
    <GroceriesClient
      spaceId={spaceId}
      spaceName={space.name}
      userId={user.id}
      initialLists={initialLists}
      initialCategories={initialCategories}
      initialItems={initialItems}
    />
  );
}
