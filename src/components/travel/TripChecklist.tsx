// ============================================================================
// TripChecklist (Checklist de Bagagem)
// Componente que mostra a lista de itens a levar em uma viagem, organizados
// por categoria (roupas, higiene, eletronicos, etc). O usuario pode adicionar,
// marcar como "arrumado", excluir itens e ainda salvar/reaproveitar a lista
// como um "modelo" reutilizavel em outras viagens. Os dados ficam no Supabase.
// ============================================================================
import { useState, useEffect } from 'react';
import { CheckSquare, Plus, Trash2, Save, Download, Sparkles, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

// Formato de um item da checklist (o que aparece em cada linha da lista).
interface ChecklistItem {
  id: string;
  category: string;
  item_name: string;
  quantity: number;
  packed: boolean;
}

// Formato de um "modelo" de checklist salvo para reutilizar em outras viagens.
interface Template {
  id: string;
  name: string;
  created_at: string;
}

// Lista fixa de categorias disponiveis, cada uma com um emoji/icone e rotulo.
const CATEGORIES = [
  { value: 'roupas', label: '👕 Roupas', icon: '👕' },
  { value: 'higiene', label: '🧴 Higiene/Banheiro', icon: '🧴' },
  { value: 'eletronicos', label: '📱 Eletrônicos', icon: '📱' },
  { value: 'documentos', label: '📄 Documentos', icon: '📄' },
  { value: 'saude', label: '💊 Saúde/Remédios', icon: '💊' },
  { value: 'acessorios', label: '🎒 Acessórios', icon: '🎒' },
  { value: 'alimentacao', label: '🍫 Alimentação', icon: '🍫' },
  { value: 'outros', label: '📦 Outros', icon: '📦' },
];

// Dados que o componente recebe de fora: apenas o identificador da viagem.
interface Props {
  tripId: string;
  tripDays?: number | null;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

export default function TripChecklist({ tripId, tripDays, destination, startDate, endDate }: Props) {
  // Usuario logado (necessario para salvar itens e modelos vinculados a ele).
  const { user } = useAuth();
  // Lista de itens da checklist atual carregados do banco.
  const [items, setItems] = useState<ChecklistItem[]>([]);
  // Texto digitado para o nome do novo item.
  const [newItem, setNewItem] = useState('');
  // Categoria escolhida para o novo item (comeca em "roupas").
  const [newCategory, setNewCategory] = useState('roupas');
  // Quantidade escolhida para o novo item (comeca em 1).
  const [newQty, setNewQty] = useState(1);
  // Controla se o formulario de "adicionar item" esta aberto.
  const [showAdd, setShowAdd] = useState(false);
  // Indica que a IA esta montando a checklist.
  const [generating, setGenerating] = useState(false);

  // --- Estados dos modelos (templates) reutilizaveis ---
  // Lista de modelos salvos do usuario.
  const [templates, setTemplates] = useState<Template[]>([]);
  // Controla a abertura da janela de "salvar como modelo".
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  // Controla a abertura da janela de "usar modelo salvo".
  const [showLoadDialog, setShowLoadDialog] = useState(false);
  // Texto digitado para o nome do modelo que sera salvo.
  const [templateName, setTemplateName] = useState('');

  // Ao abrir/trocar de viagem, busca no banco os itens da checklist dela.
  useEffect(() => {
    supabase
      .from('trip_checklist_items')
      .select('*')
      .eq('trip_id', tripId)
      .order('category')
      .order('order_index')
      .then(({ data }) => {
        if (data) setItems(data as ChecklistItem[]);
      });
  }, [tripId]);

  // Load templates list
  const fetchTemplates = async () => {
    if (!user) return;
    const { data } = await supabase
      .from('trip_checklist_templates')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (data) setTemplates(data as Template[]);
  };

  // Adiciona um novo item na checklist (grava no banco e na tela).
  const addItem = async () => {
    if (!newItem.trim() || !user) return;
    const { data, error } = await supabase
      .from('trip_checklist_items')
      .insert({ trip_id: tripId, user_id: user.id, item_name: newItem.trim(), category: newCategory, quantity: newQty })
      .select()
      .single();
    if (error) { toast.error('Erro ao adicionar item'); return; }
    setItems(prev => [...prev, data as ChecklistItem]);
    setNewItem('');
    setNewQty(1);
  };

  // Marca/desmarca um item como "arrumado na mala" (alterna o estado).
  const togglePacked = async (item: ChecklistItem) => {
    const packed = !item.packed;
    await supabase.from('trip_checklist_items').update({ packed }).eq('id', item.id);
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, packed } : i));
  };

  // Exclui um item da checklist (remove do banco e da tela).
  const deleteItem = async (id: string) => {
    await supabase.from('trip_checklist_items').delete().eq('id', id);
    setItems(prev => prev.filter(i => i.id !== id));
  };

  // Save current checklist as template
  const saveAsTemplate = async () => {
    if (!templateName.trim() || !user || items.length === 0) return;
    const { data: tmpl, error } = await supabase
      .from('trip_checklist_templates')
      .insert({ user_id: user.id, name: templateName.trim() })
      .select()
      .single();
    if (error || !tmpl) { toast.error('Erro ao salvar modelo'); return; }

    const templateItems = items.map((item, idx) => ({
      template_id: (tmpl as Template).id,
      category: item.category,
      item_name: item.item_name,
      quantity: item.quantity,
      order_index: idx,
    }));

    const { error: itemsError } = await supabase
      .from('trip_checklist_template_items')
      .insert(templateItems);

    if (itemsError) { toast.error('Erro ao salvar itens do modelo'); return; }

    toast.success('Modelo salvo com sucesso!');
    setShowSaveDialog(false);
    setTemplateName('');
  };

  // Load template into current trip
  // Carrega os itens de um modelo salvo para dentro da viagem atual,
  // ignorando os que ja existem (evita duplicar itens iguais).
  const loadTemplate = async (templateId: string) => {
    if (!user) return;
    const { data: templateItems } = await supabase
      .from('trip_checklist_template_items')
      .select('*')
      .eq('template_id', templateId)
      .order('order_index');

    if (!templateItems || templateItems.length === 0) {
      toast.error('Modelo vazio');
      return;
    }

    const existingNames = new Set(items.map(i => `${i.category}::${i.item_name.toLowerCase()}`));
    const newItems = (templateItems as any[]).filter(
      ti => !existingNames.has(`${ti.category}::${ti.item_name.toLowerCase()}`)
    );

    if (newItems.length === 0) {
      toast.info('Todos os itens já existem na checklist');
      setShowLoadDialog(false);
      return;
    }

    const toInsert = newItems.map(ti => ({
      trip_id: tripId,
      user_id: user.id,
      category: ti.category,
      item_name: ti.item_name,
      quantity: ti.quantity,
      order_index: ti.order_index,
    }));

    const { data: inserted, error } = await supabase
      .from('trip_checklist_items')
      .insert(toInsert)
      .select();

    if (error) { toast.error('Erro ao carregar modelo'); return; }

    setItems(prev => [...prev, ...(inserted as ChecklistItem[])]);
    toast.success(`${newItems.length} itens adicionados!`);
    setShowLoadDialog(false);
  };

  // A IA monta uma checklist-base pelo tempo/destino da viagem e adiciona os
  // itens (sem repetir os que já existem).
  const gerarComIA = async () => {
    if (!user) return;
    setGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke('trip-checklist', {
        body: { days: tripDays, destination, startDate, endDate },
      });
      if (error) {
        let msg = error.message;
        try { const b = await (error as any).context?.json?.(); if (b?.error) msg = b.error; } catch { /* ignore */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      const gerados: { category: string; item_name: string; quantity: number }[] = Array.isArray(data?.items) ? data.items : [];
      if (gerados.length === 0) { toast.info('A IA não retornou itens. Tente novamente.'); return; }

      const existing = new Set(items.map(i => `${i.category}::${i.item_name.toLowerCase()}`));
      const toInsert = gerados
        .filter(it => it.item_name && !existing.has(`${it.category}::${it.item_name.toLowerCase()}`))
        .map((it, idx) => ({ trip_id: tripId, user_id: user.id, category: it.category, item_name: it.item_name, quantity: it.quantity || 1, order_index: idx }));

      if (toInsert.length === 0) { toast.info('Os itens sugeridos já estão na sua checklist.'); return; }

      const { data: inserted, error: insErr } = await supabase
        .from('trip_checklist_items')
        .insert(toInsert)
        .select();
      if (insErr) throw insErr;

      setItems(prev => [...prev, ...(inserted as ChecklistItem[])]);
      toast.success(`${toInsert.length} itens adicionados pela IA!`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'erro desconhecido';
      toast.error(`Não consegui montar a checklist: ${msg}`);
    } finally {
      setGenerating(false);
    }
  };

  // Exclui um modelo salvo da lista de modelos do usuario.
  const deleteTemplate = async (id: string) => {
    await supabase.from('trip_checklist_templates').delete().eq('id', id);
    setTemplates(prev => prev.filter(t => t.id !== id));
    toast.success('Modelo excluído');
  };

  // Quantos itens ja foram marcados como arrumados (para o contador/barra).
  const packedCount = items.filter(i => i.packed).length;
  // Agrupa os itens por categoria e descarta categorias sem nenhum item.
  const grouped = CATEGORIES.map(cat => ({
    ...cat,
    items: items.filter(i => i.category === cat.value),
  })).filter(g => g.items.length > 0);

  return (
    <>
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-violet-100 dark:bg-violet-900/30">
                <CheckSquare className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              </div>
              <div>
                <h3 className="font-semibold text-sm">Checklist de Bagagem</h3>
                <p className="text-xs text-muted-foreground">
                  {items.length === 0 ? '0 itens' : `${packedCount}/${items.length} prontos`}
                </p>
              </div>
            </div>
            {items.length > 0 && (
              <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-violet-500 rounded-full transition-all"
                  style={{ width: `${(packedCount / items.length) * 100}%` }}
                />
              </div>
            )}
          </div>

          {/* Montar com IA pelo tempo da viagem */}
          <Button
            onClick={gerarComIA}
            disabled={generating}
            className="w-full gap-1.5 bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white hover:opacity-90 text-xs"
          >
            {generating
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Montando sua checklist...</>
              : <><Sparkles className="w-3.5 h-3.5" /> Montar com IA (pelo tempo da viagem)</>}
          </Button>

          {/* Template actions */}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 text-xs"
              onClick={() => { fetchTemplates(); setShowLoadDialog(true); }}
            >
              <Download className="w-3.5 h-3.5 mr-1" /> Usar modelo salvo
            </Button>
            {items.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="flex-1 text-xs"
                onClick={() => setShowSaveDialog(true)}
              >
                <Save className="w-3.5 h-3.5 mr-1" /> Salvar como modelo
              </Button>
            )}
          </div>

          {/* Add new item */}
          {!showAdd ? (
            <Button variant="outline" size="sm" className="w-full text-xs" onClick={() => setShowAdd(true)}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Adicionar item
            </Button>
          ) : (
            <div className="bg-muted/30 rounded-lg p-3 space-y-2">
              <div className="flex gap-2">
                <Input
                  placeholder="Nome do item..."
                  value={newItem}
                  onChange={e => setNewItem(e.target.value)}
                  className="text-sm"
                  onKeyDown={e => e.key === 'Enter' && addItem()}
                />
                <Input
                  type="number"
                  min={1}
                  value={newQty}
                  onChange={e => setNewQty(Math.max(1, Number(e.target.value)))}
                  className="w-16 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <Select value={newCategory} onValueChange={setNewCategory}>
                  <SelectTrigger className="text-xs flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map(c => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={addItem} className="bg-violet-500 hover:bg-violet-600 text-xs">Adicionar</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)} className="text-xs">✕</Button>
              </div>
            </div>
          )}

          {/* Grouped items */}
          {grouped.length === 0 && !showAdd && (
            <p className="text-xs text-muted-foreground text-center py-4">Nenhum item na checklist.</p>
          )}
          {grouped.map(group => {
            const groupPacked = group.items.filter(i => i.packed).length;
            const allPacked = groupPacked === group.items.length;
            return (
              <div key={group.value} className="border border-border/50 rounded-lg overflow-hidden">
                <div className={`flex items-center justify-between px-3 py-2 ${allPacked ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-muted/30'}`}>
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <span>{group.icon}</span>
                    <span>{group.label.replace(group.icon + ' ', '')}</span>
                  </p>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${allPacked ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                    {groupPacked}/{group.items.length}
                  </span>
                </div>
                <div className="divide-y divide-border/30">
                  {group.items.map(item => (
                    <div key={item.id} className="flex items-center gap-2 group px-3 py-1.5">
                      <Checkbox
                        checked={item.packed}
                        onCheckedChange={() => togglePacked(item)}
                      />
                      <span className={`flex-1 text-sm ${item.packed ? 'line-through text-muted-foreground' : ''}`}>
                        {item.item_name}
                      </span>
                      {item.quantity > 1 && (
                        <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-medium">×{item.quantity}</span>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 opacity-0 group-hover:opacity-100 text-destructive"
                        onClick={() => deleteItem(item.id)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Save template dialog */}
      <Dialog open={showSaveDialog} onOpenChange={setShowSaveDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Salvar como modelo</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Salve esta lista para reutilizar em outras viagens. ({items.length} itens)
          </p>
          <Input
            placeholder="Nome do modelo (ex: Praia, Internacional...)"
            value={templateName}
            onChange={e => setTemplateName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && saveAsTemplate()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSaveDialog(false)}>Cancelar</Button>
            <Button onClick={saveAsTemplate} disabled={!templateName.trim()} className="bg-violet-500 hover:bg-violet-600">
              <Save className="w-4 h-4 mr-1" /> Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Load template dialog */}
      <Dialog open={showLoadDialog} onOpenChange={setShowLoadDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Modelos salvos</DialogTitle></DialogHeader>
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Nenhum modelo salvo ainda. Crie uma checklist e salve como modelo para reutilizar.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {templates.map(t => (
                <div key={t.id} className="flex items-center justify-between bg-muted/30 rounded-lg px-3 py-2.5">
                  <div>
                    <p className="text-sm font-medium">{t.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(t.created_at).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="outline" className="text-xs h-7" onClick={() => loadTemplate(t.id)}>
                      Usar
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      onClick={() => deleteTemplate(t.id)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
