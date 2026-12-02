// ============================================================================
// trip-checklist — IA monta uma checklist de bagagem base para a viagem.
// ----------------------------------------------------------------------------
// Recebe duração (dias), destino e datas e devolve itens já nas categorias do
// app, dimensionados pelo tempo de viagem e pelo destino/clima.
// ============================================================================
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const CATEGORIAS = ["roupas", "higiene", "eletronicos", "documentos", "saude", "acessorios", "alimentacao", "outros"];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY não configurada");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const ANON = Deno.env.get("SUPABASE_ANON_KEY");

    // Identifica o usuário pelo JWT.
    const authed = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: u } = await authed.auth.getUser();
    if (!u?.user) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const days = Number(body.days) || null;
    const destination = String(body.destination || "").slice(0, 200);
    const startDate = String(body.startDate || "");
    const endDate = String(body.endDate || "");

    const sys = `Você monta checklists de bagagem para viagens. Devolva SOMENTE um objeto JSON:
{ "items": [ { "category": "...", "item_name": "...", "quantity": número } ] }
"category" DEVE ser um destes: ${CATEGORIAS.join(", ")}.
Regras:
- Dimensione pela DURAÇÃO: nº de camisetas, roupa íntima e meias ≈ dias de viagem (com uma folga). Não exagere em viagens curtas.
- Considere o DESTINO e a época (datas) para o clima e o tipo de roupa (frio/calor/praia/chuva/evento).
- Inclua o essencial: documentos, carregador, adaptador se fizer sentido, higiene, remédios básicos.
- 20 a 35 itens, nomes curtos e objetivos em português. Nada de texto fora do JSON.`;
    const user = `Viagem de ${days ?? "?"} dia(s) para ${destination || "destino não informado"}${startDate ? `, de ${startDate} a ${endDate}` : ""}. Monte a checklist base de bagagem.`;

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        max_tokens: 1500,
        response_format: { type: "json_object" },
      }),
    });
    if (!resp.ok) {
      const t = await resp.text();
      throw new Error(`OpenAI ${resp.status}: ${t}`);
    }
    const j = await resp.json();
    const content = j.choices?.[0]?.message?.content || "{}";
    let parsed: { items?: unknown } = {};
    try { parsed = JSON.parse(content); } catch { parsed = {}; }

    const allowed = new Set(CATEGORIAS);
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((it: Record<string, unknown>) => ({
            category: allowed.has(String(it.category)) ? String(it.category) : "outros",
            item_name: String(it.item_name || "").slice(0, 80).trim(),
            quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
          }))
          .filter((it: { item_name: string }) => it.item_name)
      : [];

    return new Response(JSON.stringify({ items }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
