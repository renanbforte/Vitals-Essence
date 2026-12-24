// ============================================================================
// TripTimeline (Linha do Tempo da Viagem)
// Reúne voos, hospedagens, eventos, transportes E endereços de uma viagem,
// ordena tudo por data/hora e mostra em uma linha do tempo vertical.
// Cada endereço é clicável e abre a rota no Waze ou no Google Maps a partir
// de onde a pessoa estiver. Dá para adicionar um endereço direto daqui.
// ============================================================================
import { useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { Plane, Hotel, CalendarDays, Car, MapPin, Plus, Navigation } from 'lucide-react';
import { format } from 'date-fns';
import type { TripFlight, TripAccommodation, TripEvent, TripTransport, TripDestination } from '@/types/trips';
import { transportModeInfo, formatDuration } from '@/lib/travelEstimate';
import { dayLabel } from '@/lib/tripDates';
import { AddressNav } from './AddressNav';

// Converte um texto de data (ex: "2026-07-28T14:30") em uma data no fuso local,
// sem sofrer com conversões de fuso horário que poderiam mudar o dia/hora.
function parseLocal(dateStr: string): Date {
  const s = dateStr.substring(0, 16);
  const [datePart, timePart] = s.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  if (timePart) {
    const [h, min] = timePart.split(':').map(Number);
    return new Date(y, m - 1, d, h, min);
  }
  return new Date(y, m - 1, d);
}

// Agora (yyyy-MM-ddTHH:mm) para pré-preencher o campo de data/hora.
function agoraLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

interface Props {
  flights: TripFlight[];
  accommodations: TripAccommodation[];
  events: TripEvent[];
  transport: TripTransport[];
  destinations: TripDestination[];
  dayMode?: boolean;
  // Adiciona um endereço à linha do tempo (gravado como um "evento" com local e data).
  onAddAddress?: (data: { title: string; location: string; event_date: string }) => void;
}

interface TimelineItem {
  id: string;
  date: Date;
  type: 'flight' | 'accommodation' | 'event' | 'transport' | 'address' | 'journey';
  title: string;
  subtitle?: string;  // texto simples (ex.: rota do voo)
  address?: string;   // endereço navegável (abre Waze/Google Maps)
}

export default function TripTimeline({ flights, accommodations, events, transport, destinations, dayMode = false, onAddAddress }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [addr, setAddr] = useState('');
  const [nome, setNome] = useState('');

  // Mostra "Dia N · HH:mm" (sem data) ou a data real.
  const whenLabel = (d: Date) => {
    const p = (n: number) => String(n).padStart(2, '0');
    const ymd = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
    return dayMode ? dayLabel(`${ymd}T${hm}`) : format(d, "dd/MM/yy HH:mm");
  };
  const [quando, setQuando] = useState(agoraLocal());

  // Monta a lista única de itens da linha do tempo e ordena por data.
  const items = useMemo(() => {
    const all: TimelineItem[] = [];

    // Opções (alternativas não escolhidas) não entram na linha do tempo.
    flights.forEach(f => {
      if ((f as any).is_option) return;
      if (f.departure_date) all.push({ id: f.id, date: parseLocal(f.departure_date), type: 'flight', title: `${f.airline || ''} ${f.flight_code || ''}`.trim() || 'Voo', subtitle: `${f.origin || ''} → ${f.destination || ''}` });
    });
    accommodations.forEach(a => {
      if ((a as any).is_option) return;
      if (a.checkin_date) all.push({ id: a.id + '-in', date: parseLocal(a.checkin_date), type: 'accommodation', title: `Check-in: ${a.name}`, address: a.address || undefined });
      if (a.checkout_date) all.push({ id: a.id + '-out', date: parseLocal(a.checkout_date), type: 'accommodation', title: `Check-out: ${a.name}`, address: a.address || undefined });
    });
    events.forEach(e => {
      if (!e.event_date) return;
      let sub: string | undefined;
      if (e.event_end) {
        const mins = Math.round((parseLocal(e.event_end).getTime() - parseLocal(e.event_date).getTime()) / 60000);
        sub = `até ${format(parseLocal(e.event_end), 'HH:mm')}${mins > 0 ? ` · ${formatDuration(mins)}` : ''}`;
      }
      all.push({ id: e.id, date: parseLocal(e.event_date), type: 'event', title: e.title, subtitle: sub, address: e.location || undefined });
    });
    transport.forEach(t => {
      if ((t as any).is_option) return;
      if (t.start_date) all.push({ id: t.id, date: parseLocal(t.start_date), type: 'transport', title: t.transport_type, subtitle: `${t.pickup_location || ''}${t.dropoff_location ? ` → ${t.dropoff_location}` : ''}`, address: t.dropoff_location || t.pickup_location || undefined });
    });
    // Destinos: trajetos (origem → destino) e lugares com data entram na linha do tempo.
    destinations.forEach(d => {
      const quando = d.depart_at || d.start_date;
      if (!quando) return;
      if (d.origin && d.destination) {
        const m = transportModeInfo(d.transport_mode);
        const tempo = d.duration_min != null ? ` · ≈ ${formatDuration(d.duration_min)}` : '';
        all.push({ id: 'dest-' + d.id, date: parseLocal(quando), type: 'journey', title: `${d.origin} → ${d.destination}`, subtitle: `${m.emoji} ${m.label}${tempo}`, address: d.destination });
      } else if (d.location) {
        all.push({ id: 'dest-' + d.id, date: parseLocal(quando), type: 'address', title: d.location, address: d.location });
      }
    });

    return all.sort((a, b) => a.date.getTime() - b.date.getTime());
  }, [flights, accommodations, events, transport, destinations]);

  const icons = { flight: Plane, accommodation: Hotel, event: CalendarDays, transport: Car, address: MapPin, journey: Navigation };
  const colors = { flight: 'text-blue-500', accommodation: 'text-amber-500', event: 'text-violet-500', transport: 'text-emerald-500', address: 'text-rose-500', journey: 'text-indigo-500' };

  const salvarEndereco = () => {
    if (!addr.trim() || !onAddAddress) return;
    onAddAddress({ title: nome.trim() || addr.trim(), location: addr.trim(), event_date: quando });
    setAddr(''); setNome(''); setQuando(agoraLocal()); setShowForm(false);
  };

  return (
    <Card>
      <CardContent className="p-4">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Linha do Tempo</h3>
          {onAddAddress && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => { setQuando(agoraLocal()); setShowForm(true); }}>
              <Plus className="w-4 h-4" /> Endereço
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Adicione voos, hospedagens, eventos, transportes — ou um endereço aqui mesmo — para ver a linha do tempo.
          </p>
        ) : (
          <div className="relative">
            {/* Linha vertical que liga todos os pontos */}
            <div className="absolute left-4 top-0 bottom-0 w-px bg-border" />
            <div className="space-y-4">
              {items.map(item => {
                const Icon = icons[item.type];
                return (
                  <div key={item.id} className="relative flex gap-3">
                    <div className={`z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-border bg-background ${colors[item.type]}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 pt-1.5">
                      <p className="text-xs font-medium text-muted-foreground">{whenLabel(item.date)}</p>
                      <p className="text-sm font-medium">{item.title}</p>
                      {item.subtitle && <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>}
                      {item.address && <AddressNav address={item.address} className="mt-0.5 max-w-[240px]" />}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>

      {/* Adicionar endereço (vira um ponto na linha do tempo) */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar endereço</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Endereço *</Label>
              <LocationAutocomplete value={addr} onChange={setAddr} placeholder="Buscar endereço..." />
            </div>
            <div>
              <Label className="text-xs">Nome do local (opcional)</Label>
              <Input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Restaurante, Museu..." />
            </div>
            <div>
              <Label className="text-xs">Data e hora</Label>
              <Input type="datetime-local" value={quando} onChange={e => setQuando(e.target.value)} />
            </div>
            <p className="text-[11px] text-muted-foreground">Depois é só tocar no endereço na linha do tempo para abrir a rota no Waze ou no Google Maps.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
            <Button className="bg-sky-500 hover:bg-sky-600" disabled={!addr.trim()} onClick={salvarEndereco}>Adicionar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
