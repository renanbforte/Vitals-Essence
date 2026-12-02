// ============================================================================
// trip-toll-estimate — estimativa APROXIMADA de pedágios num trajeto de carro.
// ----------------------------------------------------------------------------
// Não há API gratuita confiável de pedágios no Brasil; aqui a IA dá uma
// estimativa com base no conhecimento das rodovias. É aproximado — confirmar.
// ============================================================================
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY nao configurada");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const ANON = Deno.env.get("SUPABASE_ANON_KEY");

    const authed = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: u } = await authed.auth.getUser();
    if (!u?.user) {
      return new Response(JSON.stringify({ error: "Nao autenticado" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const origin = String(body.origin || "").slice(0, 200);
    const destination = String(body.destination || "").slice(0, 200);
    const distanceKm = Number(body.distanceKm) || null;
    if (!origin || !destination) {
      return new Response(JSON.stringify({ error: "Informe origem e destino." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const sys = `Voce estima PEDAGIOS de trajetos de carro no Brasil. Dado origem e destino, estime a rota rodoviaria mais comum e o custo APROXIMADO total dos pedagios em UM sentido (somando as pracas), em reais. Devolva SOMENTE um objeto JSON:
{ "has_tolls": boolean, "toll_cost": numero, "note": string }
Regras:
- Se for trajeto urbano/curto ou sem rodovia pedagiada, has_tolls=false e toll_cost=0.
- Valores sao APROXIMADOS (os precos mudam); nao finja precisao. Em "note", cite brevemente a(s) rodovia(s)/praca(s) se souber e deixe claro que e estimativa.
- Nada de texto fora do JSON.`;
    const user = `Origem: ${origin}\nDestino: ${destination}${distanceKm ? `\nDistancia aproximada: ${distanceKm} km` : ""}\nEstime os pedagios de carro em um sentido.`;

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        max_tokens: 400,
        response_format: { type: "json_object" },
      }),
    });
    if (!resp.ok) {
      const t = await resp.text();
      throw new Error(`OpenAI ${resp.status}: ${t}`);
    }
    const j = await resp.json();
    let parsed = {};
    try { parsed = JSON.parse(j.choices?.[0]?.message?.content || "{}"); } catch { parsed = {}; }

    const toll_cost = Math.max(0, Math.round((Number(parsed.toll_cost) || 0) * 100) / 100);
    const has_tolls = typeof parsed.has_tolls === "boolean" ? parsed.has_tolls : toll_cost > 0;
    const note = String(parsed.note || "").slice(0, 300);

    return new Response(JSON.stringify({ has_tolls, toll_cost, note }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
