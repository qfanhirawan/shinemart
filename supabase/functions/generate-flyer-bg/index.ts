// Supabase Edge Function: generate-flyer-bg
// Generates a 100% text-free, logo-free retail flyer background using Google Gemini API
// Auth: Requires a valid Supabase Admin Auth Bearer token verified via /auth/v1/user.
// Deploy:
//   npx supabase secrets set GEMINI_API_KEY=your_key_here
//   npx supabase functions deploy generate-flyer-bg --no-verify-jwt

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_ASPECT_RATIOS = new Set(["1:1", "3:4", "4:3", "16:9", "9:16", "21:9"]);

const THEME_PROMPTS: Record<string, string> = {
  shinemart_signature:
    "Vibrant modern minimarket promotional background in Shinemart signature cyan sky blue (#0077d6, #38b6ff) blended with energetic hot pink (#ff66c4) light streaks, soft glossy sunburst rays, subtle golden sparkles, clean floating confetti dots, bright studio retail energy, crisp high-contrast gradients.",
  flash_sale:
    "High-energy flash sale payday retail promo background in bold crimson red (#dc2626), bright scarlet, and electric warm gold (#facc15) light bursts, dynamic diagonal speed rays, glossy 3D metallic confetti and subtle lightning glow streaks, intense supermarket promo atmosphere.",
  frozen_fresh:
    "Crisp refreshing frozen food & chilled beverage promo background in icy arctic blue (#0284c7, #38bdf8), cool mint cyan (#2dd4bf), frosty crystal bokeh, soft swirling cold mist, sparkling ice cube accents around the outer corners, super clean and appetizing.",
  sembako_hemat:
    "Warm welcoming daily groceries and household essentials promo background in cheerful sunny amber, fresh sky blue, and bright emerald accents, soft rounded geometric waves, clean glowing rays, friendly modern Indonesian minimarket shopping feel.",
  ramadhan_lebaran:
    "Elegant festive Ramadhan & Idul Fitri retail promo background in deep emerald green (#047857, #065f46) with rich luxurious warm gold (#f59e0b, #fde047) arabesque light bokeh, subtle hanging lantern silhouettes and glowing crescent sparkles tucked neatly along the outer corners.",
  natal_tahunbaru:
    "Festive Christmas & New Year retail celebration background in rich ruby red, deep royal blue or forest pine accents, glowing warm gold bokeh lights, subtle sparkling stars, gift ribbon flourishes and holiday shimmer placed strictly near the far edges and corners.",
  kemerdekaan_ri:
    "Proud energetic Indonesian Independence Day (17 Agustus) retail promo background in vibrant patriotic red (#dc2626) and crisp gleaming white with golden celebratory rays, subtle waving silk ribbon curves, sparkling festive confetti strictly on the outer edges.",
  pastel_cute:
    "Playful bright pop pastel promo background for snacks, dairy, and kids treats in sky blue, bubblegum pink, butter yellow, and soft mint gradients, cute smooth 3D spheres, glossy wavy shapes, subtle star sparkles placed cleanly near the outer borders.",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function buildHybridPrompt(payload: {
  tagline: string;
  subtitle: string;
  period: string;
  theme: string;
  extraPrompt: string;
  canvasMode: string;
  headerPos: string;
}) {
  const themeStyle = THEME_PROMPTS[payload.theme] || THEME_PROMPTS.shinemart_signature;
  const isLeft = payload.headerPos === "left";

  const layoutInstruction = isLeft
    ? "COMPOSITION: The left 24% column must be a clean, smooth, high-contrast decorative backdrop suitable for overlaid logo and headline text, with festive/retail ornaments placed ONLY near the top-left and bottom-left corners. The right 76% area is a vibrant framed backdrop behind a white product catalog grid board, with colorful glowing outer borders and corner accents."
    : "COMPOSITION: The top 22% horizontal banner area must be a clean, smooth, high-contrast decorative backdrop suitable for overlaid logo and headline text, with subtle 3D retail/festive accents placed ONLY at the far left and far right edges (keeping the center completely uncluttered and calm for crisp overlaid typography). The lower 78% area frames a product catalog grid board with rich colorful outer borders, subtle glow, and playful corner sparkles.";

  const moodContext = [payload.tagline, payload.subtitle, payload.period]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" — ");

  const moodLine = moodContext
    ? `The promotional campaign mood/theme is inspired by: "${moodContext}" (use this ONLY for visual mood and color energy, DO NOT draw these words).`
    : "";

  const extraLine = payload.extraPrompt.trim()
    ? `Extra visual details requested: ${payload.extraPrompt.trim()}.`
    : "";

  return [
    `Create a polished, studio-quality retail supermarket promotional flyer background designed for canvas format "${payload.canvasMode}".`,
    `ART DIRECTION: ${themeStyle}`,
    layoutInstruction,
    moodLine,
    extraLine,
    "CRITICAL RULE: Generate a 100% TEXT-FREE and LOGO-FREE background illustration. Do NOT render any text, letters, words, numbers, price tags, signs, watermarks, UI cards, product packaging, or brand logos anywhere in the image.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function extractImagePart(json: Record<string, unknown>): { data: string; mimeType: string } | null {
  const candidates = json?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const parts = (candidates[0] as Record<string, unknown>)?.content as Record<string, unknown> | undefined;
  const partList = parts?.parts;
  if (!Array.isArray(partList)) return null;

  for (const rawPart of partList) {
    const part = rawPart as Record<string, unknown>;
    const inlineData = (part.inlineData || part.inline_data) as Record<string, unknown> | undefined;
    if (inlineData && typeof inlineData.data === "string" && inlineData.data.length > 0) {
      const mimeType =
        (typeof inlineData.mimeType === "string" && inlineData.mimeType) ||
        (typeof inlineData.mime_type === "string" && inlineData.mime_type) ||
        "image/png";
      return { data: inlineData.data, mimeType };
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Gunakan POST." }, 405);
  }

  // 1. Verify authenticated Admin Supabase session
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse(
      { error: "Unauthorized: Token login Admin tidak ditemukan.", code: "UNAUTHORIZED" },
      401,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const apiKeyHeader = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl) {
    return jsonResponse({ error: "Konfigurasi SUPABASE_URL tidak ditemukan di runtime." }, 500);
  }

  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: authHeader,
        apikey: apiKeyHeader,
      },
    });
    if (!userRes.ok) {
      return jsonResponse(
        {
          error: "Sesi login Admin tidak valid atau sudah berakhir. Silakan login ulang.",
          code: "UNAUTHORIZED",
        },
        401,
      );
    }
  } catch (authErr) {
    return jsonResponse(
      {
        error: `Gagal memverifikasi sesi Admin: ${authErr instanceof Error ? authErr.message : String(authErr)}`,
        code: "UNAUTHORIZED",
      },
      401,
    );
  }

  // 2. Check GEMINI_API_KEY secret
  const geminiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!geminiKey) {
    return jsonResponse(
      {
        error: "Secret GEMINI_API_KEY belum diatur di Supabase Edge Functions.",
        code: "MISSING_GEMINI_KEY",
      },
      503,
    );
  }

  // 3. Parse request body
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  const tagline = String(body.tagline || "").slice(0, 140);
  const subtitle = String(body.subtitle || "").slice(0, 180);
  const period = String(body.period || "").slice(0, 80);
  const theme = String(body.theme || "shinemart_signature");
  const extraPrompt = String(body.extraPrompt || "").slice(0, 260);
  const canvasMode = String(body.canvasMode || "a4_portrait");
  const headerPos = body.headerPos === "left" ? "left" : "top";
  const rawAspect = String(body.aspectRatio || "3:4");
  const safeAspectRatio = ALLOWED_ASPECT_RATIOS.has(rawAspect) ? rawAspect : "3:4";

  const fullPrompt = buildHybridPrompt({
    tagline,
    subtitle,
    period,
    theme,
    extraPrompt,
    canvasMode,
    headerPos,
  });

  // 4. Call Gemini Image Generation REST API with model fallback
  const customModel = Deno.env.get("GEMINI_IMAGE_MODEL")?.trim();
  const candidateModels = [
    customModel,
    "gemini-3.1-flash-image-preview",
    "gemini-2.5-flash-image",
    "gemini-3-pro-image-preview",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

  let lastErrorMessage = "Gemini API tidak mengembalikan gambar.";
  let sawFreeTierLimitZero = false;

  for (const model of candidateModels) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    const attemptCall = async (includeImageConfig: boolean) => {
      const generationConfig: Record<string, unknown> = {
        responseModalities: ["TEXT", "IMAGE"],
      };
      if (includeImageConfig) {
        generationConfig.imageConfig = { aspectRatio: safeAspectRatio };
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: fullPrompt }] }],
          generationConfig,
        }),
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        // leave empty
      }
      return { res, text, parsed };
    };

    try {
      let attempt = await attemptCall(true);

      // Retry once without imageConfig if the model rejects imageConfig / aspectRatio
      if (attempt.res.status === 400) {
        const lower = attempt.text.toLowerCase();
        if (lower.includes("imageconfig") || lower.includes("aspectratio")) {
          attempt = await attemptCall(false);
        }
      }

      if (!attempt.res.ok) {
        const errObj = attempt.parsed?.error as Record<string, unknown> | undefined;
        const apiMsg =
          (typeof errObj?.message === "string" && errObj.message) ||
          attempt.text.slice(0, 260) ||
          `HTTP ${attempt.res.status}`;
        if (
          attempt.res.status === 429 &&
          /limit:\s*0|free_tier|free tier/i.test(apiMsg)
        ) {
          sawFreeTierLimitZero = true;
        }
        lastErrorMessage = `[${model}] ${apiMsg}`;
        continue;
      }

      const imgPart = extractImagePart(attempt.parsed);
      if (imgPart) {
        return jsonResponse({
          ok: true,
          model,
          mimeType: imgPart.mimeType,
          imageBase64: imgPart.data,
        });
      }

      lastErrorMessage = `[${model}] Response berhasil tetapi tidak mengandung data gambar.`;
    } catch (err) {
      lastErrorMessage = `[${model}] ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  if (sawFreeTierLimitZero) {
    return jsonResponse(
      {
        error:
          "Kuota gratis Gemini Image API adalah 0 (limit: 0). Aktifkan Billing (Tier 1) di Google AI Studio, atau gunakan mode Grafis Instan / AI Gratis.",
        code: "GEMINI_QUOTA_FREE_TIER",
      },
      429,
    );
  }

  return jsonResponse({ error: lastErrorMessage, code: "GEMINI_API_ERROR" }, 502);
});
