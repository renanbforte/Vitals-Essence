// ============================================================================
// TripEmergency — "Emergência": hospitais, farmácias, pronto-socorro, contatos.
// ----------------------------------------------------------------------------
// Acesso rápido: o telefone liga direto (toque) e o endereço abre a rota no
// Waze/Google Maps. Pensado para olhar na hora do aperto.
// ============================================================================
import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { Plus, ChevronDown, ChevronUp, Edit2, Trash2, Phone, Siren } from 'lucide-react';
import type { TripEmergency as TripEmergencyItem } from '@/types/trips';
import { AddressNav } from './AddressNav';
import { useConfirm } from '@/hooks/useConfirm';

const KINDS = [
  { value: 'hospital', label: 'Hospital', emoji: '🏥' },
  { value: 'pronto_socorro', label: 'Pronto-socorro', emoji: '🚑' },
  { value: 'farmacia', label: 'Farmácia', emoji: '💊' },
  { value: 'policia', label: 'Polícia', emoji: '🚓' },
  { value: 'contato', label: 'Contato', emoji: '📞' },
  { value: 'outro', label: 'Outro', emoji: '📍' },
] as const;

const kindInfo = (k: string | null | undefined) => KINDS.find((x) => x.value === k) ?? KINDS[KINDS.length - 1];
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

interface Props {
  items: TripEmergencyItem[];
  onCreate: (data: Record<string, any>) => void;
  onUpdate: (id: string, data: Record<string, any>) => void;
  onDelete: (id: string) => void;
}

export default function TripEmergency({ items, onCreate, onUpdate, onDelete }: Props) {
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<string>('hospital');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const reset = () => { setName(''); setKind('hospital'); setPhone(''); setAddress(''); setNotes(''); setEditingId(null); };
  const openNew = () => { reset(); setShowForm(true); };
  const openEdit = (e: TripEmergencyItem) => {
    setName(e.name || ''); setKind(e.kind || 'hospital'); setPhone(e.phone || '');
    setAddress(e.address || ''); setNotes(e.notes || ''); setEditingId(e.id); setShowForm(true);
  };

  const handleSave = () => {
    const payload = {
      name: name.trim() || null,
      kind,
      phone: phone.trim() || null,
      address: address.trim() || null,
      notes: notes.trim() || null,
    };
    if (editingId) onUpdate(editingId, payload);
    else onCreate(payload);
    reset(); setShowForm(false);
  };

  return (
    <>
      <Card className="overflow-hidden border-red-200 dark:border-red-900/40">
        <button onClick={() => setExpanded(!expanded)} className="flex w-full items-center justify-between overflow-hidden rounded-t-xl text-left transition-colors hover:bg-muted/30">
          <div className="flex min-w-0 flex-1 items-center gap-0">
            <div className="flex h-14 w-20 shrink-0 items-center justify-center bg-gradient-to-br from-red-500 to-rose-600">
              <Siren className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0 flex-1 px-3">
              <h3 className="text-sm font-semibold">Emergência</h3>
              <p className="text-xs text-muted-foreground">{items.length} item(ns)</p>
            </div>
          </div>
          <div className="flex items-center gap-2 pr-3">
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={(e) => { e.stopPropagation(); openNew(); }}>
              <Plus className="h-4 w-4" />
            </Button>
            {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
          </div>
        </button>

        {expanded && (
          <CardContent className="space-y-2 px-4 pb-4 pt-0">
            {items.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">Nenhum local de emergência. Clique + para adicionar hospital, farmácia, contato…</p>
            ) : items.map((e) => {
              const k = kindInfo(e.kind);
              return (
                <div key={e.id} className="group rounded-lg bg-muted/30 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <span className="mr-1">{k.emoji}</span>{e.name || k.label}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                        {e.phone && (
                          <a href={telHref(e.phone)} onClick={(ev) => ev.stopPropagation()} className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline dark:text-red-400">
                            <Phone className="h-3 w-3" /> {e.phone}
                          </a>
                        )}
                        <AddressNav address={e.address} className="max-w-[240px]" />
                      </div>
                      {e.notes && <p className="mt-1 text-xs text-muted-foreground">{e.notes}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(e)}><Edit2 className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={async () => { if (await confirm({ description: 'Excluir este item?', confirmText: 'Excluir', destructive: true })) onDelete(e.id); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        )}
      </Card>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Editar' : 'Adicionar'} emergência</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Tipo</Label>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.emoji} {k.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Nome</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Santa Casa, Droga Raia..." />
            </div>
            <div>
              <Label className="text-xs">Telefone</Label>
              <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(16) 3509-1100" />
            </div>
            <div>
              <Label className="text-xs">Endereço</Label>
              <LocationAutocomplete value={address} onChange={setAddress} placeholder="Buscar endereço..." />
            </div>
            <div>
              <Label className="text-xs">Observações</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-[60px]" placeholder="Ex.: perto do hotel Ibis, 24h..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
            <Button className="bg-red-500 hover:bg-red-600" onClick={handleSave}>{editingId ? 'Salvar' : 'Adicionar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
