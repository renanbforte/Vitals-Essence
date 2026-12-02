// ============================================================================
// TripShoppingLink — vincula a viagem a uma LISTA DE COMPRAS (módulo Compras).
// ----------------------------------------------------------------------------
// Em Alimentação/Mercado, dá pra ligar uma lista de compras (sessão do módulo
// Compras) à viagem. Os itens aparecem aqui (com marcação de carrinho) e também
// no módulo Compras — é a mesma lista nos dois lugares.
// ============================================================================
import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ShoppingCart, ExternalLink, Link2, Link2Off, Plus, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useShoppingSessions, useSessionItems, useShoppingProducts } from '@/hooks/useShoppingData';

interface Props {
  tripId: string;
  linkedSessionId: string | null;
  tripTitle?: string | null;
  onChange?: (id: string | null) => void;
}

export default function TripShoppingLink({ tripId, linkedSessionId, tripTitle, onChange }: Props) {
  const navigate = useNavigate();
  const [sessionId, setSessionId] = useState<string | null>(linkedSessionId);
  const [showPicker, setShowPicker] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [saving, setSaving] = useState(false);

  const { sessions, create } = useShoppingSessions();
  const { products } = useShoppingProducts();
  const { items, updateItem } = useSessionItems(sessionId || undefined);

  const nomeProduto = (pid: string) => products.find((p) => p.id === pid)?.name_caps || 'Item';
  const sessaoAtual = sessions.find((s) => s.id === sessionId);
  const noCarrinho = items.filter((i) => i.in_cart).length;
  const placeholderNome = tripTitle ? `Mercado — ${tripTitle}` : 'Lista do mercado';

  const vincular = async (id: string | null) => {
    setSaving(true);
    const { error } = await supabase.from('trips').update({ shopping_session_id: id }).eq('id', tripId);
    setSaving(false);
    if (error) return;
    setSessionId(id); onChange?.(id); setShowPicker(false);
  };

  const criarEVincular = async () => {
    setSaving(true);
    try {
      const s = await create.mutateAsync({ title: (novoNome.trim() || placeholderNome).slice(0, 80) });
      if ((s as { id?: string })?.id) await vincular((s as { id: string }).id);
    } catch { /* o hook já mostra o erro */ } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><ShoppingCart className="h-4 w-4 text-rose-500" /> Lista de compras do mercado</h3>
          {sessionId ? (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => navigate('/lista-compras')}><ExternalLink className="h-3.5 w-3.5" /> Abrir</Button>
              <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs text-muted-foreground" onClick={() => vincular(null)} disabled={saving}><Link2Off className="h-3.5 w-3.5" /> Desvincular</Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => setShowPicker(true)}><Link2 className="h-3.5 w-3.5" /> Vincular lista</Button>
          )}
        </div>

        {sessionId ? (
          <div className="mt-3">
            <p className="mb-2 text-xs text-muted-foreground">{sessaoAtual?.title || 'Lista vinculada'} · {noCarrinho}/{items.length} no carrinho</p>
            {items.length === 0 ? (
              <p className="text-xs text-muted-foreground">A lista está vazia. Toque em “Abrir” para adicionar itens no módulo Compras.</p>
            ) : (
              <div className="max-h-72 space-y-1 overflow-y-auto">
                {items.map((it) => (
                  <label key={it.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/40">
                    <Checkbox checked={it.in_cart} onCheckedChange={(c) => updateItem.mutate({ id: it.id, in_cart: !!c })} />
                    <span className={`flex-1 text-sm ${it.in_cart ? 'text-muted-foreground line-through' : ''}`}>{nomeProduto(it.product_id)}</span>
                    {it.quantity > 1 && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">×{it.quantity}</span>}
                  </label>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">Vincule uma lista de compras (do módulo Compras) para ver e marcar os itens do mercado aqui mesmo.</p>
        )}
      </CardContent>

      <Dialog open={showPicker} onOpenChange={setShowPicker}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Vincular lista de compras</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Suas listas</p>
              {sessions.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhuma lista ainda — crie uma abaixo.</p>
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {sessions.map((s) => (
                    <button key={s.id} onClick={() => vincular(s.id)} disabled={saving} className="w-full rounded-lg border px-3 py-2 text-left hover:border-rose-400 hover:bg-rose-50/50 dark:hover:bg-rose-950/20">
                      <p className="text-sm font-medium">{s.title}</p>
                      <p className="text-[10px] text-muted-foreground">{s.status}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t pt-3">
              <p className="mb-1.5 text-xs text-muted-foreground">Ou crie uma nova</p>
              <div className="flex gap-2">
                <Input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} placeholder={placeholderNome} />
                <Button onClick={criarEVincular} disabled={saving} className="gap-1 bg-rose-500 hover:bg-rose-600">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Criar
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
