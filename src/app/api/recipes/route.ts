
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    // Require a valid signed-in Supabase user.
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please sign in to use the ingredient scanner." },
        { status: 401 }
      );
    }

    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "The AI service is not configured." },
        { status: 500 }
      );
    }

    const formData = await request.formData();
    const image = formData.get("image");

    if (!(image instanceof File)) {
      return NextResponse.json(
        { error: "Please upload an ingredient photo." },
        { status: 400 }
      );
    }

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(image.type)) {
      return NextResponse.json(
        { error: "Please use a JPG, PNG, or WebP image." },
        { status: 400 }
      );
    }

    if (image.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "The image must be smaller than 5 MB." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await image.arrayBuffer());
    const base64Image = buffer.toString("base64");
    const imageUrl = `data:${image.type};base64,${base64Image}`;

    const openAIResponse = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: `
Analyze this food and ingredient photo.

Identify the visible food ingredients. Then suggest exactly 3 realistic recipes that can be prepared using as many of those ingredients as possible.

Return ONLY valid JSON using this exact structure:

{
  "ingredients": ["ingredient 1", "ingredient 2"],
  "recipes": [
    {
      "name": "Recipe name",
      "description": "Short description",
      "time": "20 minutes",
      "difficulty": "Easy",
      "ingredients": ["Ingredient with quantity"],
      "extraIngredients": ["Optional ingredients not visible in the photo"],
      "instructions": ["First cooking step", "Second cooking step"]
    }
  ]
}

Important:
- Return exactly 3 recipes.
- Each recipe must have a name and description.
- Include realistic quantities.
- Keep instructions clear and practical.
- Use ingredients visible in the photo whenever possible.
- Do not invent ingredients that are not visible.
- Put additional ingredients in extraIngredients.
- If you cannot identify an ingredient confidently, do not guess.
- Return valid JSON only. Do not use Markdown.
                  `,
                },
                {
                  type: "input_image",
                  image_url: imageUrl,
                },
              ],
            },
          ],
          text: {
            format: {
              type: "json_object",
            },
          },
        }),
      }
    );

    const result = await openAIResponse.json();

    if (!openAIResponse.ok) {
      console.error("OpenAI API error:", result);

      return NextResponse.json(
        {
          error:
            result.error?.message ||
            "The AI service could not analyze your image.",
        },
        { status: openAIResponse.status }
      );
    }

    let outputText = result.output_text;

    if (!outputText && Array.isArray(result.output)) {
      for (const output of result.output) {
        if (Array.isArray(output.content)) {
          const textContent = output.content.find(
            (item: { type?: string; text?: string }) =>
              item.type === "output_text" && item.text
          );

          if (textContent) {
            outputText = textContent.text;
            break;
          }
        }
      }
    }

    if (!outputText) {
      return NextResponse.json(
        { error: "The AI returned an empty response. Please try again." },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(outputText);

    if (
      !Array.isArray(parsed.ingredients) ||
      !Array.isArray(parsed.recipes)
    ) {
      return NextResponse.json(
        { error: "The AI response did not contain valid recipes." },
        { status: 502 }
      );
    }

    const recipes = parsed.recipes.map((recipe: any) => ({
      name: recipe.name || "Suggested recipe",
      description: recipe.description || "",
      time: recipe.time || "Not specified",
      difficulty: recipe.difficulty || "Easy",
      ingredients: Array.isArray(recipe.ingredients)
        ? recipe.ingredients
        : [],
      extraIngredients: Array.isArray(recipe.extraIngredients)
        ? recipe.extraIngredients
        : [],
      instructions: Array.isArray(recipe.instructions)
        ? recipe.instructions
        : [],
    }));

    return NextResponse.json({
      ingredients: parsed.ingredients,
      recipes,
    });
  } catch (error) {
    console.error("Recipe API error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Something went wrong while analyzing your photo.",
      },
      { status: 500 }
    );
  }
}
