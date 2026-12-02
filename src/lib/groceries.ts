import type { SupabaseClient } from "@supabase/supabase-js";

// Hand-written row types for the existing production grocery tables. No generated DB types yet.
export type GroceryList = { id: string; name: string };
export type GroceryCategory = { id: string; name: string; icon: string | null };
export type GroceryItem = {
  id: string;
  name: string;
  quantity: number;
  unit: string | null;
  category: string | null;
  category_id: string | null;
  notes: string | null;
  is_purchased: boolean;
  added_by: string | null;
  purchased_by: string | null;
};
export type PurchaseRecord = {
  id: string;
  item_name: string;
  quantity: number;
  unit: string | null;
  purchased_by: string | null;
  purchased_at: string;
};
export type GroceryData = {
  list: GroceryList | null;
  items: GroceryItem[];
  categories: GroceryCategory[];
  history: PurchaseRecord[];
};

// The MVP uses one list per Space: the oldest active one. If two people press "Start list" at the
// same moment, two rows may exist, but everyone still resolves to the same list.
export async function fetchGroceries(supabase: SupabaseClient, spaceId: string): Promise<GroceryData> {
  const [lists, categories, history] = await Promise.all([
    supabase.from("grocery_lists").select("id,name").eq("space_id", spaceId).is("archived_at", null)
      .order("created_at").order("id").limit(1),
    supabase.from("grocery_categories").select("id,name,icon").eq("space_id", spaceId).order("name"),
    supabase.from("grocery_purchase_history").select("id,item_name,quantity,unit,purchased_by,purchased_at")
      .eq("space_id", spaceId).order("purchased_at", { ascending: false }).limit(20),
  ]);
  const failed = lists.error ?? categories.error ?? history.error;
  if (failed) throw failed;

  const list: GroceryList | null = lists.data?.[0] ?? null;
  let items: GroceryItem[] = [];
  if (list) {
    const result = await supabase.from("grocery_items")
      .select("id,name,quantity,unit,category,category_id,notes,is_purchased,added_by,purchased_by")
      .eq("list_id", list.id).order("is_purchased").order("created_at").order("id");
    if (result.error) throw result.error;
    items = result.data ?? [];
  }
  return { list, items, categories: categories.data ?? [], history: history.data ?? [] };
}
