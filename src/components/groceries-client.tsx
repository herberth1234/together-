
"use client";

import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Search,
  Trash2,
  Check,
  ShoppingBasket,
  Camera,
  Package,
  Utensils,
  Sparkles,
  Clock,
  ChefHat,
  ImagePlus,
  X,
  LoaderCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type GroceryList = {
  id: string;
  space_id: string;
  name: string;
  description: string | null;
  created_at: string;
};

type GroceryCategory = {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
};

type GroceryItem = {
  id: string;
  list_id: string;
  name: string;
  quantity: number;
  unit: string | null;
  category: string | null;
  notes: string | null;
  is_purchased: boolean;
  position: number;
  created_at: string;
  category_id: string | null;
};

type Recipe = {
  name: string;
  description: string;
  time: string;
  difficulty: string;
  ingredients: string[];
  instructions: string[];
  extraIngredients: string[];
};

type ScanResult = {
  ingredients: string[];
  recipes: Recipe[];
};

type Props = {
  spaceId: string;
  spaceName: string;
  userId: string;
  initialLists: GroceryList[];
  initialCategories: GroceryCategory[];
  initialItems: GroceryItem[];
};

export default function GroceriesClient({
  spaceId,
  spaceName,
  userId,
  initialLists,
  initialCategories,
  initialItems,
}: Props) {
  const supabase = createClient();

  const [lists, setLists] = useState(initialLists);
  const [categories] = useState(initialCategories);
  const [items, setItems] = useState(initialItems);
  const [activeListId, setActiveListId] = useState(initialLists[0]?.id ?? "");
  const [itemName, setItemName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [newListName, setNewListName] = useState("");
  const [search, setSearch] = useState("");
  const [showNewList, setShowNewList] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deletingListId, setDeletingListId] = useState("");
  const [error, setError] = useState("");

  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState("");

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  async function selectList(listId: string) {
    setActiveListId(listId);
    setItems([]);
    setError("");

    const { data, error: fetchError } = await supabase
      .from("grocery_items")
      .select(
        "id, list_id, name, quantity, unit, category, notes, is_purchased, position, created_at, category_id"
      )
      .eq("list_id", listId)
      .order("position", { ascending: true });

    if (fetchError) {
      setError(fetchError.message);
      return;
    }

    setItems((data ?? []) as GroceryItem[]);
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!itemName.trim() || !activeListId) return;

    const selectedCategory = categories.find(
      (category) => category.id === categoryId
    );

    setLoading(true);
    setError("");

    const { data, error: insertError } = await supabase
      .from("grocery_items")
      .insert({
        list_id: activeListId,
        name: itemName.trim(),
        quantity: Math.max(0.01, Number(quantity) || 1),
        unit: unit.trim() || null,
        category_id: categoryId || null,
        category: selectedCategory?.name ?? null,
        added_by: userId,
        position: items.length,
      })
      .select(
        "id, list_id, name, quantity, unit, category, notes, is_purchased, position, created_at, category_id"
      )
      .single();

    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }

    setItems((current) => [...current, data as GroceryItem]);
    setItemName("");
    setQuantity("1");
    setUnit("");
    setCategoryId("");
    setLoading(false);
  }

  async function togglePurchased(item: GroceryItem) {
    setError("");

    const { error: updateError } = await supabase
      .from("grocery_items")
      .update({ is_purchased: !item.is_purchased })
      .eq("id", item.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setItems((current) =>
      current.map((currentItem) =>
        currentItem.id === item.id
          ? { ...currentItem, is_purchased: !item.is_purchased }
          : currentItem
      )
    );
  }

  async function deleteItem(itemId: string) {
    setError("");

    const { error: deleteError } = await supabase
      .from("grocery_items")
      .delete()
      .eq("id", itemId);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    setItems((current) => current.filter((item) => item.id !== itemId));
  }

  async function createList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newListName.trim()) return;

    setLoading(true);
    setError("");

    const { data, error: insertError } = await supabase
      .from("grocery_lists")
      .insert({
        space_id: spaceId,
        name: newListName.trim(),
        created_by: userId,
      })
      .select("id, space_id, name, description, created_at")
      .single();

    if (insertError) {
      setError(insertError.message);
      setLoading(false);
      return;
    }

    const newList = data as GroceryList;

    setLists((current) => [...current, newList]);
    setNewListName("");
    setShowNewList(false);
    setActiveListId(newList.id);
    setItems([]);
    setLoading(false);
  }

  async function deleteList(list: GroceryList) {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${list.name}"? All items in this list will also be deleted. This cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingListId(list.id);
    setError("");

    const { error: deleteError } = await supabase
      .from("grocery_lists")
      .delete()
      .eq("id", list.id)
      .eq("space_id", spaceId);

    if (deleteError) {
      setError(deleteError.message);
      setDeletingListId("");
      return;
    }

    const remainingLists = lists.filter(
      (currentList) => currentList.id !== list.id
    );

    setLists(remainingLists);
    setItems((current) =>
      current.filter((item) => item.list_id !== list.id)
    );

    if (activeListId === list.id) {
      const nextList = remainingLists[0];

      if (nextList) {
        await selectList(nextList.id);
      } else {
        setActiveListId("");
        setItems([]);
      }
    }

    setDeletingListId("");
  }

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setScanError("Please select a JPG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setScanError("Your image must be smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    setSelectedImage(file);
    setImagePreview(URL.createObjectURL(file));
    setScanResult(null);
    setScanError("");
  }

  async function scanIngredients() {
    if (!selectedImage) {
      setScanError("Please select a photo first.");
      return;
    }

    setScanLoading(true);
    setScanError("");
    setScanResult(null);

    try {
      const formData = new FormData();
      formData.append("image", selectedImage);

      const response = await fetch("/api/recipes", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not analyze your photo.");
      }

      if (!Array.isArray(data.ingredients) || !Array.isArray(data.recipes)) {
        throw new Error("The AI returned an unexpected response. Please try again.");
      }

      setScanResult(data as ScanResult);
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setScanLoading(false);
    }
  }

  function clearScan() {
    setSelectedImage(null);
    setImagePreview("");
    setScanResult(null);
    setScanError("");

    const uploadInput = document.getElementById(
      "ingredient-photo"
    ) as HTMLInputElement | null;
    const cameraInput = document.getElementById(
      "ingredient-camera"
    ) as HTMLInputElement | null;

    if (uploadInput) uploadInput.value = "";
    if (cameraInput) cameraInput.value = "";
  }

  const pendingItems = items.filter(
    (item) =>
      !item.is_purchased &&
      item.name.toLowerCase().includes(search.toLowerCase())
  );

  const purchasedItems = items.filter(
    (item) =>
      item.is_purchased &&
      item.name.toLowerCase().includes(search.toLowerCase())
  );

  const activeList = lists.find((list) => list.id === activeListId);
  const purchasedCount = items.filter((item) => item.is_purchased).length;
  const progress =
    items.length > 0
      ? Math.round((purchasedCount / items.length) * 100)
      : 0;

  return (
    <main className="min-h-screen bg-[#f3f4f6] text-[#202124]">
      <header className="sticky top-0 z-20 border-b border-[#30343a] bg-[#17191c] text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8">
          <Link href="/spaces" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center bg-[#76b900] text-[#17191c]">
              <ShoppingBasket size={21} />
            </span>
            <span className="text-xl font-bold tracking-tight">
              Together<span className="text-[#76b900]">.</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-[#c4c7ca] md:flex">
            <Link href="/spaces" className="transition hover:text-white">
              Spaces
            </Link>
            <span className="border-b-2 border-[#76b900] py-5 font-semibold text-white">
              Groceries
            </span>
            <span className="py-5">Pantry</span>
            <span className="py-5">Expenses</span>
            <span className="py-5">Recipes</span>
          </nav>

          <Link
            href="/spaces"
            className="flex items-center gap-2 text-sm text-[#c4c7ca] transition hover:text-white"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">All Spaces</span>
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8 lg:px-8">
        <div className="mb-8 border-b border-[#dfe2e5] pb-6">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#6b7280]">
            HOUSEHOLD / {spaceName}
          </p>

          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Grocery management
              </h1>
              <p className="mt-2 text-sm text-[#6b7280]">
                Manage shopping lists and keep your household organized.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowNewList((current) => !current)}
              className="inline-flex items-center gap-2 bg-[#76b900] px-5 py-3 text-sm font-bold text-[#17191c] transition hover:bg-[#659f00]"
            >
              <Plus size={17} />
              Create list
            </button>
          </div>
        </div>

        <div className="mb-7 grid gap-4 sm:grid-cols-3">
          <div className="border border-[#e0e3e6] bg-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#737980]">
              Total items
            </p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {items.length}
            </p>
            <p className="mt-1 text-xs text-[#8a9097]">
              In this shopping list
            </p>
          </div>

          <div className="border border-[#e0e3e6] bg-white p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#737980]">
              Still needed
            </p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {items.length - purchasedCount}
            </p>
            <p className="mt-1 text-xs text-[#8a9097]">
              Items to purchase
            </p>
          </div>

          <div className="border border-[#e0e3e6] bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#737980]">
                Shopping progress
              </p>
              <span className="text-sm font-bold text-[#659f00]">
                {progress}%
              </span>
            </div>
            <div className="mt-4 h-2 bg-[#e8eaed]">
              <div
                className="h-full bg-[#76b900] transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#8a9097]">
              {purchasedCount} of {items.length} completed
            </p>
          </div>
        </div>

        {showNewList && (
          <form
            onSubmit={createList}
            className="mb-7 border border-[#e0e3e6] bg-white p-5"
          >
            <h2 className="mb-4 text-lg font-bold">
              Create a shopping list
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                value={newListName}
                onChange={(event) => setNewListName(event.target.value)}
                placeholder="Example: Weekly groceries"
                className="min-w-0 flex-1 border border-[#d5d9dd] bg-white px-4 py-3 text-sm outline-none focus:border-[#76b900]"
                required
              />
              <button
                type="submit"
                disabled={loading}
                className="bg-[#76b900] px-6 py-3 text-sm font-bold text-[#17191c] hover:bg-[#659f00] disabled:opacity-50"
              >
                {loading ? "Creating..." : "Create list"}
              </button>
            </div>
          </form>
        )}

        {lists.length > 0 && (
          <div className="mb-7 flex flex-wrap items-center gap-2 border-b border-[#dfe2e5] pb-4">
            <span className="mr-2 text-xs font-bold uppercase tracking-wider text-[#737980]">
              Lists
            </span>

            {lists.map((list) => (
              <div key={list.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => selectList(list.id)}
                  className={`px-4 py-2 text-sm font-semibold transition ${
                    activeListId === list.id
                      ? "bg-[#25282c] text-white"
                      : "border border-[#d9dde1] bg-white text-[#555b62] hover:border-[#aeb4ba]"
                  }`}
                >
                  {list.name}
                </button>

                <button
                  type="button"
                  onClick={() => deleteList(list)}
                  disabled={deletingListId === list.id}
                  title={`Delete ${list.name}`}
                  aria-label={`Delete ${list.name}`}
                  className="flex h-9 w-9 items-center justify-center border border-[#d9dde1] bg-white text-[#858b92] transition hover:border-[#e7b9b2] hover:bg-[#fff0ed] hover:text-[#bd4b3b] disabled:opacity-40"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        <section className="mb-7 border border-[#dfe2e5] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center bg-[#edf6df] text-[#659f00]">
                <Sparkles size={21} />
              </span>
              <div>
                <h2 className="text-base font-bold">AI ingredient scanner</h2>
                <p className="mt-1 text-xs text-[#737980]">
                  Take a photo and discover what you can cook.
                </p>
              </div>
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#659f00]">
              Powered by AI
            </span>
          </div>

          <div className="grid gap-6 p-5 md:grid-cols-[240px_minmax(0,1fr)]">
            <div>
              {imagePreview ? (
                <div className="relative">
                  <img
                    src={imagePreview}
                    alt="Selected ingredients"
                    className="h-52 w-full border border-[#e0e3e6] object-cover"
                  />
                  <button
                    type="button"
                    onClick={clearScan}
                    aria-label="Remove selected photo"
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center bg-[#17191c] text-white hover:bg-black"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <div className="flex h-52 flex-col items-center justify-center border-2 border-dashed border-[#cfd5da] bg-[#fafbfc] px-4 text-center">
                  <ImagePlus size={34} className="text-[#76b900]" />
                  <span className="mt-3 text-sm font-bold">
                    Add a photo of your ingredients
                  </span>
                  <span className="mt-1 text-xs text-[#858b92]">
                    JPG, PNG or WebP · Max 5 MB
                  </span>
                </div>
              )}

              <input
                id="ingredient-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImageChange}
                className="hidden"
              />

              <input
                id="ingredient-camera"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageChange}
                className="hidden"
              />

              <div className="mt-3 grid grid-cols-2 gap-2">
                <label
                  htmlFor="ingredient-photo"
                  className="flex cursor-pointer items-center justify-center gap-2 border border-[#d5d9dd] px-2 py-3 text-xs font-semibold text-[#555b62] transition hover:border-[#76b900] hover:bg-[#f7faef]"
                >
                  <ImagePlus size={16} />
                  Upload photo
                </label>

                <label
                  htmlFor="ingredient-camera"
                  className="flex cursor-pointer items-center justify-center gap-2 bg-[#25282c] px-2 py-3 text-xs font-semibold text-white transition hover:bg-black"
                >
                  <Camera size={16} />
                  Take a photo
                </label>
              </div>

              {imagePreview && (
                <button
                  type="button"
                  onClick={clearScan}
                  className="mt-2 w-full border border-[#d5d9dd] px-3 py-2 text-xs font-semibold text-[#555b62] hover:bg-[#f7f8f9]"
                >
                  Remove photo
                </button>
              )}
            </div>

            <div className="flex flex-col items-start justify-center">
              <h3 className="text-lg font-bold">
                Turn your ingredients into meals
              </h3>
              <p className="mt-2 max-w-xl text-sm leading-6 text-[#737980]">
                Take a picture of your fridge, countertop, or groceries. The AI
                will identify the ingredients it can recognize and suggest
                recipes you can make with them.
              </p>

              <button
                type="button"
                onClick={scanIngredients}
                disabled={!selectedImage || scanLoading}
                className="mt-5 inline-flex items-center gap-2 bg-[#76b900] px-5 py-3 text-sm font-bold text-[#17191c] transition hover:bg-[#659f00] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanLoading ? (
                  <>
                    <LoaderCircle size={17} className="animate-spin" />
                    Analyzing ingredients...
                  </>
                ) : (
                  <>
                    <Sparkles size={17} />
                    Scan ingredients
                  </>
                )}
              </button>

              {scanError && (
                <p role="alert" className="mt-3 text-sm text-[#bd4b3b]">
                  {scanError}
                </p>
              )}
            </div>
          </div>

          {scanLoading && (
            <div className="border-t border-[#e7e9eb] bg-[#fafbfc] px-5 py-5">
              <div className="flex items-center gap-3 text-sm text-[#555b62]">
                <LoaderCircle
                  size={19}
                  className="animate-spin text-[#76b900]"
                />
                Looking at your ingredients and preparing recipe ideas...
              </div>
            </div>
          )}

          {scanResult && (
            <div className="border-t border-[#e7e9eb] p-5">
              <div className="mb-6">
                <div className="flex items-center gap-2">
                  <Check size={19} className="text-[#659f00]" />
                  <h3 className="text-base font-bold">
                    Ingredients identified
                  </h3>
                </div>

                {scanResult.ingredients.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {scanResult.ingredients.map((ingredient, index) => (
                      <span
                        key={`${ingredient}-${index}`}
                        className="border border-[#dce8ca] bg-[#f4f9ec] px-3 py-2 text-xs font-semibold text-[#476b19]"
                      >
                        {ingredient}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-[#737980]">
                    No ingredients could be confidently identified.
                  </p>
                )}
              </div>

              <div className="mb-4 flex items-center gap-2">
                <ChefHat size={20} className="text-[#659f00]" />
                <h3 className="text-lg font-bold">Recipes you can make</h3>
              </div>

              {scanResult.recipes.length === 0 ? (
                <p className="text-sm text-[#737980]">
                  No recipes were returned. Try another photo with the
                  ingredients more clearly visible.
                </p>
              ) : (
                <div className="grid gap-4 lg:grid-cols-3">
                  {scanResult.recipes.map((recipe, index) => (
                    <article
                      key={`${recipe.name}-${index}`}
                      className="flex flex-col border border-[#e0e3e6] bg-white"
                    >
                      <div className="border-b border-[#e7e9eb] bg-[#fafbfc] p-4">
                        <span className="text-xs font-bold uppercase tracking-wider text-[#659f00]">
                          RECIPE {index + 1}
                        </span>
                        <h4 className="mt-2 text-base font-bold">
                          {recipe.name}
                        </h4>
                        <p className="mt-2 text-sm leading-5 text-[#737980]">
                          {recipe.description}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-3 text-xs font-semibold text-[#626970]">
                          <span className="flex items-center gap-1">
                            <Clock size={14} className="text-[#76b900]" />
                            {recipe.time}
                          </span>
                          <span className="flex items-center gap-1">
                            <ChefHat size={14} className="text-[#76b900]" />
                            {recipe.difficulty}
                          </span>
                        </div>
                      </div>

                      <div className="flex-1 p-4">
                        <h5 className="text-xs font-bold uppercase tracking-wider">
                          Ingredients
                        </h5>
                        <ul className="mt-3 space-y-2">
                          {(recipe.ingredients ?? []).map((ingredient, i) => (
                            <li
                              key={i}
                              className="flex gap-2 text-sm text-[#555b62]"
                            >
                              <span className="text-[#76b900]">•</span>
                              {ingredient}
                            </li>
                          ))}
                        </ul>

                        {(recipe.extraIngredients ?? []).length > 0 && (
                          <div className="mt-4 border-t border-[#edf0f2] pt-3">
                            <p className="text-xs font-bold text-[#737980]">
                              OPTIONAL EXTRAS
                            </p>
                            <p className="mt-2 text-sm text-[#737980]">
                              {recipe.extraIngredients.join(", ")}
                            </p>
                          </div>
                        )}

                        <div className="mt-5 border-t border-[#edf0f2] pt-4">
                          <h5 className="text-xs font-bold uppercase tracking-wider">
                            Instructions
                          </h5>
                          <ol className="mt-3 space-y-3">
                            {(recipe.instructions ?? []).map((step, i) => (
                              <li key={i} className="flex gap-3 text-sm">
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-[#edf6df] text-xs font-bold text-[#659f00]">
                                  {i + 1}
                                </span>
                                <span className="leading-5 text-[#555b62]">
                                  {step}
                                </span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {!activeListId ? (
          <section className="border border-[#e0e3e6] bg-white px-6 py-16 text-center">
            <ShoppingBasket
              size={38}
              className="mx-auto text-[#76b900]"
              strokeWidth={1.5}
            />
            <h2 className="mt-5 text-xl font-bold">
              Your first shopping list starts here
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#737980]">
              Create a list for {spaceName} and start adding groceries.
            </p>
            <button
              type="button"
              onClick={() => setShowNewList(true)}
              className="mt-6 bg-[#76b900] px-6 py-3 text-sm font-bold text-[#17191c] hover:bg-[#659f00]"
            >
              <Plus size={16} className="mr-2 inline" />
              Create your first list
            </button>
          </section>
        ) : (
          <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">
                    {activeList?.name ?? "Shopping list"}
                  </h2>
                  <p className="mt-1 text-sm text-[#737980]">
                    Add and manage the items your household needs.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search
                    size={17}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8a9097]"
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search items"
                    className="w-full border border-[#d5d9dd] bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#76b900]"
                  />
                </div>
              </div>

              <div className="mb-6 border border-[#e0e3e6] bg-white">
                <div className="border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
                  <h3 className="text-sm font-bold">Add an item</h3>
                </div>

                <form
                  onSubmit={addItem}
                  className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-12"
                >
                  <input
                    value={itemName}
                    onChange={(event) => setItemName(event.target.value)}
                    placeholder="Product name"
                    className="border border-[#d5d9dd] px-3 py-3 text-sm outline-none focus:border-[#76b900] sm:col-span-2 xl:col-span-5"
                    required
                  />

                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={quantity}
                    onChange={(event) => setQuantity(event.target.value)}
                    aria-label="Quantity"
                    className="border border-[#d5d9dd] px-3 py-3 text-sm outline-none focus:border-[#76b900] xl:col-span-2"
                  />

                  <input
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                    placeholder="Unit"
                    aria-label="Unit"
                    className="border border-[#d5d9dd] px-3 py-3 text-sm outline-none focus:border-[#76b900] xl:col-span-2"
                  />

                  <select
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                    aria-label="Category"
                    className="border border-[#d5d9dd] bg-white px-3 py-3 text-sm outline-none focus:border-[#76b900] xl:col-span-3"
                  >
                    <option value="">Category</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.icon ? `${category.icon} ` : ""}
                        {category.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="submit"
                    disabled={loading}
                    className="bg-[#76b900] px-5 py-3 text-sm font-bold text-[#17191c] transition hover:bg-[#659f00] disabled:opacity-50 sm:col-span-2 xl:col-span-12"
                  >
                    {loading ? "Adding item..." : "+ Add to list"}
                  </button>
                </form>
              </div>

              <div className="border border-[#e0e3e6] bg-white">
                <div className="flex items-center justify-between border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
                  <h3 className="text-sm font-bold">Items to purchase</h3>
                  <span className="text-xs font-semibold text-[#737980]">
                    {pendingItems.length} ITEMS
                  </span>
                </div>

                {pendingItems.length === 0 ? (
                  <div className="px-5 py-10 text-center">
                    <Check
                      size={28}
                      className="mx-auto text-[#76b900]"
                    />
                    <p className="mt-3 text-sm font-semibold">
                      No outstanding items
                    </p>
                    <p className="mt-1 text-xs text-[#8a9097]">
                      Add something above or enjoy an empty shopping list.
                    </p>
                  </div>
                ) : (
                  pendingItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-4 border-b border-[#edf0f2] px-5 py-4 last:border-b-0 hover:bg-[#fafbfc]"
                    >
                      <input
                        type="checkbox"
                        checked={item.is_purchased}
                        onChange={() => togglePurchased(item)}
                        aria-label={`Mark ${item.name} as purchased`}
                        className="h-4 w-4 accent-[#76b900]"
                      />

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {item.name}
                        </p>
                        <p className="mt-1 text-xs text-[#858b92]">
                          {item.quantity}
                          {item.unit ? ` ${item.unit}` : ""}
                          {item.category ? ` · ${item.category}` : ""}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => deleteItem(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="p-2 text-[#858b92] transition hover:bg-[#fff0ed] hover:text-[#bd4b3b]"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {purchasedItems.length > 0 && (
                <div className="mt-6 border border-[#e0e3e6] bg-white">
                  <div className="border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
                    <h3 className="text-sm font-bold">
                      Purchased items ({purchasedItems.length})
                    </h3>
                  </div>

                  {purchasedItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-4 border-b border-[#edf0f2] px-5 py-4 last:border-b-0"
                    >
                      <input
                        type="checkbox"
                        checked={item.is_purchased}
                        onChange={() => togglePurchased(item)}
                        aria-label={`Mark ${item.name} as not purchased`}
                        className="h-4 w-4 accent-[#76b900]"
                      />

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-[#8a9097] line-through">
                          {item.name}
                        </p>
                        <p className="mt-1 text-xs text-[#a0a5ab]">
                          {item.quantity}
                          {item.unit ? ` ${item.unit}` : ""}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => deleteItem(item.id)}
                        aria-label={`Remove ${item.name}`}
                        className="p-2 text-[#858b92] transition hover:bg-[#fff0ed] hover:text-[#bd4b3b]"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <aside className="space-y-5">
              <div className="border border-[#e0e3e6] bg-white">
                <div className="border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
                  <h3 className="text-sm font-bold">Shopping summary</h3>
                </div>
                <div className="space-y-4 p-5">
                  <div className="flex justify-between text-sm">
                    <span className="text-[#737980]">Total products</span>
                    <span className="font-bold">{items.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#737980]">Purchased</span>
                    <span className="font-bold">{purchasedCount}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-[#737980]">Remaining</span>
                    <span className="font-bold">
                      {items.length - purchasedCount}
                    </span>
                  </div>
                  <div className="border-t border-[#e7e9eb] pt-4">
                    <div className="mb-2 flex justify-between text-xs font-semibold">
                      <span>COMPLETION</span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-2 bg-[#e8eaed]">
                      <div
                        className="h-full bg-[#76b900]"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="border border-[#e0e3e6] bg-white">
                <div className="border-b border-[#e7e9eb] bg-[#fafbfc] px-5 py-4">
                  <h3 className="text-sm font-bold">More household tools</h3>
                </div>
                <div className="divide-y divide-[#edf0f2]">
                  <div className="flex items-center gap-3 p-4">
                    <Package size={19} className="text-[#76b900]" />
                    <div>
                      <p className="text-sm font-semibold">Pantry</p>
                      <p className="text-xs text-[#858b92]">
                        Track what you already have
                      </p>
                    </div>
                    <span className="ml-auto text-xs text-[#858b92]">
                      Planned
                    </span>
                  </div>

                  <div className="flex items-center gap-3 p-4">
                    <Utensils size={19} className="text-[#76b900]" />
                    <div>
                      <p className="text-sm font-semibold">Recipes</p>
                      <p className="text-xs text-[#858b92]">
                        Discover meals from ingredients
                      </p>
                    </div>
                    <span className="ml-auto text-xs text-[#858b92]">
                      Available above
                    </span>
                  </div>

                  <div className="flex items-center gap-3 p-4">
                    <Camera size={19} className="text-[#76b900]" />
                    <div>
                      <p className="text-sm font-semibold">AI ingredient scan</p>
                      <p className="text-xs text-[#858b92]">
                        Identify food from a photo
                      </p>
                    </div>
                    <span className="ml-auto text-xs font-semibold text-[#659f00]">
                      Available
                    </span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-6 border border-[#e7b9b2] bg-[#fff4f2] px-4 py-3 text-sm text-[#a33f32]"
          >
            {error}
          </div>
        )}

        <footer className="mt-12 border-t border-[#dfe2e5] py-6 text-xs text-[#858b92]">
          Together · Shared household management · {spaceName}
        </footer>
      </div>
    </main>
  );
}
