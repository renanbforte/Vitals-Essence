// ============================================================================
// TripDestinations — "Destinos" como TRAJETOS (origem → destino).
// ----------------------------------------------------------------------------
// Cada destino pode ser uma jornada de um ponto a outro: escolhe-se o meio de
// transporte e o app calcula o TEMPO APROXIMADO. No horário, a pessoa decide
// "Sair às X" OU "Chegar às X" — e o app calcula o outro usando o tempo
// estimado. Os endereços abrem a rota no Waze/Google Maps.
// ============================================================================
import { useState, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { Plus, ChevronDown, ChevronUp, Edit2, Trash2, Copy, ArrowRight, ArrowLeftRight, Clock, Loader2, MapPin } from 'lucide-react';
import { format } from 'date-fns';
import type { TripDestination } from '@/types/trips';
import { supabase } from '@/integrations/supabase/client';
import { geocodeAddress } from '@/lib/geocode';
import { formatCurrency } from '@/lib/finance';
import {
  TRANSPORT_MODES, transportModeInfo, estimateTravel, formatDuration, formatDistance,
  parseLocalDateTime, shiftLocalDateTime,
} from '@/lib/travelEstimate';
import { AddressNav } from './AddressNav';
import { useConfirm } from '@/hooks/useConfirm';
import { dayLabel, timeOf, dayNumber, dayToDate } from '@/lib/tripDates';

interface Props {
  sectionImage: string;
  items: TripDestination[];
  dayMode?: boolean;
  onCreate: (data: Record<string, any>) => void;
  onUpdate: (id: string, data: Record<string, any>) => void;
  onDelete: (id: string) => void;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export default function TripDestinations({ sectionImage, items, dayMode = false, onCreate, onUpdate, onDelete }: Props) {
  const confirm = useConfirm();
  // "dd/MM HH:mm" (com data) OU "Dia N · HH:mm" (sem data).
  const fmtDT = (dt: string | null) => {
    if (!dt) return '';
    if (dayMode) return dayLabel(dt);
    const d = parseLocalDateTime(dt);
    return d ? format(d, "dd/MM HH:mm") : '';
  };
  const fmtHora = (dt: string | null) => {
    if (!dt) return '';
    if (dayMode) return timeOf(dt) || dayLabel(dt, false);
    const d = parseLocalDateTime(dt);
    return d ? format(d, "HH:mm") : '';
  };

  // Campo de horário: datetime-local (com data) OU "Dia N + hora" (sem data).
  const renderWhen = (value: string, onChange: (v: string) => void) => (
    dayMode ? (
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Dia</span>
          <Input type="number" min={1} placeholder="Nº" className="pl-10" value={dayNumber(value) ?? ''}
            onChange={(e) => { const n = Number(e.target.value); onChange(n ? dayToDate(n, timeOf(value)) : ''); }} />
        </div>
        <Input type="time" className="w-28" value={timeOf(value)}
          onChange={(e) => onChange(dayToDate(dayNumber(value) || 1, e.target.value))} />
      </div>
    ) : (
      <Input type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} />
    )
  );

  // Mostra os trajetos SEMPRE em ordem de data (saída). Quem não tem data vai
  // para o fim. A ordenação é só na exibição — não altera os dados salvos.
  const sortedItems = useMemo(() => {
    const chave = (d: TripDestination) => d.depart_at || d.start_date || d.arrive_at || '';
    return [...items].sort((a, b) => {
      const ka = chave(a), kb = chave(b);
      if (!ka && !kb) return 0;
      if (!ka) return 1;
      if (!kb) return -1;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }, [items]);

  const [expanded, setExpanded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Campos do formulário.
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [mode, setMode] = useState<string>('carro');
  // Horário: a pessoa ancora em "sair", "chegar" (o app calcula o outro) OU
  // escolhe "os dois" e informa saída e chegada na mão (sem cálculo).
  const [anchor, setAnchor] = useState<'depart' | 'arrive' | 'both'>('depart');
  const [departTime, setDepartTime] = useState('');
  const [arriveTime, setArriveTime] = useState('');
  const [notes, setNotes] = useState('');

  // Estimativa (prévia e estado de cálculo).
  const [calc, setCalc] = useState(false);
  const [preview, setPreview] = useState<{ distanceKm: number; minutes: number } | 'erro' | null>(null);
  // Custo (carro): R$/km, pedágio e estimativa de pedágio pela IA.
  const [costPerKm, setCostPerKm] = useState<number>(1.25);
  const [tollCost, setTollCost] = useState<string>('');
  const [tollNote, setTollNote] = useState<string>('');
  const [estTolls, setEstTolls] = useState(false);

  // Minutos de viagem disponíveis (da prévia calculada).
  const durationMin = preview && preview !== 'erro' ? preview.minutes : null;
  // A outra ponta do horário, calculada a partir do tempo estimado.
  const computedArrive = anchor === 'depart' && departTime && durationMin != null ? shiftLocalDateTime(departTime, durationMin) : null;
  const computedDepart = anchor === 'arrive' && arriveTime && durationMin != null ? shiftLocalDateTime(arriveTime, -durationMin) : null;

  // Custo (só faz sentido de carro): combustível (km × R$/km) + pedágio.
  const isCarro = mode === 'carro';
  const distKm = preview && preview !== 'erro' ? preview.distanceKm : null;
  const fuelCost = isCarro && distKm != null ? Math.round(distKm * (costPerKm || 0) * 100) / 100 : null;
  const tollNum = tollCost !== '' ? (Number(tollCost) || 0) : null;
  const totalCost = (fuelCost != null || tollNum != null) ? Math.round(((fuelCost || 0) + (tollNum || 0)) * 100) / 100 : null;

  // IA estima os pedágios do trajeto (aproximado).
  const estimarPedagio = async () => {
    if (!origin.trim() || !destination.trim()) return;
    setEstTolls(true);
    try {
      const { data, error } = await supabase.functions.invoke('trip-toll-estimate', {
        body: { origin, destination, distanceKm: distKm },
      });
      if (error) {
        let m = error.message;
        try { const b = await (error as any).context?.json?.(); if (b?.error) m = b.error; } catch { /* ignore */ }
        throw new Error(m);
      }
      if (data?.error) throw new Error(data.error);
      setTollCost(data?.toll_cost != null ? String(data.toll_cost) : '0');
      setTollNote(data?.note || (data?.has_tolls ? '' : 'Sem pedágios na rota estimada.'));
    } catch {
      setTollNote('Não consegui estimar os pedágios agora.');
    } finally {
      setEstTolls(false);
    }
  };

  const reset = () => {
    setOrigin(''); setDestination(''); setMode('carro');
    setAnchor('depart'); setDepartTime(''); setArriveTime(''); setNotes('');
    setCostPerKm(1.25); setTollCost(''); setTollNote('');
    setPreview(null); setEditingId(null);
  };

  const openNew = () => { reset(); setShowForm(true); };
  const openEdit = (d: TripDestination) => {
    setOrigin(d.origin || ''); setDestination(d.destination || d.location || '');
    setMode(d.transport_mode || 'carro');
    setDepartTime(d.depart_at || '');
    setArriveTime(d.arrive_at || '');
    // Se já tem os dois horários salvos, abre no modo manual para não recalcular.
    setAnchor(d.depart_at && d.arrive_at ? 'both' : (d.arrive_at && !d.depart_at ? 'arrive' : 'depart'));
    setNotes(d.notes || '');
    setPreview(d.duration_min != null && d.distance_km != null ? { distanceKm: d.distance_km, minutes: d.duration_min } : null);
    setCostPerKm(d.cost_per_km ?? 1.25);
    setTollCost(d.toll_cost != null ? String(d.toll_cost) : '');
    setTollNote('');
    setEditingId(d.id); setShowForm(true);
  };

  // Geocodifica origem e destino e calcula a estimativa (prévia, sem salvar).
  const calcular = async (): Promise<{ distanceKm: number; minutes: number } | null> => {
    if (!origin.trim() || !destination.trim()) return null;
    setCalc(true);
    try {
      const [a, b] = await Promise.all([geocodeAddress(origin), geocodeAddress(destination)]);
      if (!a || !b) { setPreview('erro'); return null; }
      const r = estimateTravel(a, b, mode);
      const out = { distanceKm: round1(r.distanceKm), minutes: r.minutes };
      setPreview(out);
      return out;
    } finally {
      setCalc(false);
    }
  };

  const handleSave = async () => {
    const est = preview && preview !== 'erro' ? preview : await calcular();
    const dur = est?.minutes ?? null;

    // Custo: combustível (km × R$/km, só carro) + pedágio.
    const distForCost = est?.distanceKm ?? null;
    const fuel = isCarro && distForCost != null ? Math.round(distForCost * (costPerKm || 0) * 100) / 100 : null;
    const toll = tollCost !== '' ? (Number(tollCost) || 0) : null;
    const total = (fuel != null || toll != null) ? Math.round(((fuel || 0) + (toll || 0)) * 100) / 100 : null;

    // Resolve partida e chegada a partir da ponta escolhida + tempo estimado.
    let depart_at: string | null = null;
    let arrive_at: string | null = null;
    if (anchor === 'both') {
      // A pessoa informa os dois horários na mão — não calcula nada.
      depart_at = departTime || null;
      arrive_at = arriveTime || null;
    } else if (anchor === 'depart' && departTime) {
      depart_at = departTime;
      arrive_at = dur != null ? shiftLocalDateTime(departTime, dur) : null;
    } else if (anchor === 'arrive' && arriveTime) {
      arrive_at = arriveTime;
      depart_at = dur != null ? shiftLocalDateTime(arriveTime, -dur) : null;
    }

    const payload: Record<string, any> = {
      origin: origin.trim() || null,
      destination: destination.trim() || null,
      transport_mode: mode,
      distance_km: est?.distanceKm ?? null,
      duration_min: dur,
      depart_at,
      arrive_at,
      start_date: depart_at ? depart_at.slice(0, 10) : null,
      end_date: arrive_at ? arrive_at.slice(0, 10) : null,
      location: [origin.trim(), destination.trim()].filter(Boolean).join(' → ') || origin.trim() || destination.trim() || 'Destino',
      notes: notes.trim() || null,
      cost_per_km: isCarro ? (costPerKm || null) : null,
      toll_cost: toll,
      cost: total,
    };
    if (editingId) onUpdate(editingId, payload);
    else onCreate(payload);
    reset(); setShowForm(false);
  };

  const duplicar = (d: TripDestination) => {
    onCreate({
      origin: d.origin, destination: d.destination, transport_mode: d.transport_mode,
      distance_km: d.distance_km, duration_min: d.duration_min,
      depart_at: d.depart_at, arrive_at: d.arrive_at,
      start_date: d.start_date, end_date: d.end_date,
      location: d.location, notes: d.notes,
      cost_per_km: d.cost_per_km, toll_cost: d.toll_cost, cost: d.cost,
    });
  };

  // Cria a VOLTA: um novo trajeto com origem e destino trocados (mesma distância,
  // tempo e custos). Os horários vêm junto para a pessoa só ajustar a data.
  const inverter = (d: TripDestination) => {
    const origem = d.origin || '';
    const destino = d.destination || '';
    onCreate({
      origin: destino || null, destination: origem || null, transport_mode: d.transport_mode,
      distance_km: d.distance_km, duration_min: d.duration_min,
      depart_at: d.depart_at, arrive_at: d.arrive_at,
      start_date: d.start_date, end_date: d.end_date,
      location: [destino, origem].filter(Boolean).join(' → ') || d.location,
      notes: d.notes,
      cost_per_km: d.cost_per_km, toll_cost: d.toll_cost, cost: d.cost,
    });
  };

  // Troca origem ↔ destino DENTRO do formulário (enquanto preenche/edita).
  const inverterCampos = () => {
    const o = origin, dst = destination;
    setOrigin(dst); setDestination(o); setPreview(null);
  };

  const onFieldChange = (fn: () => void) => { fn(); setPreview(null); };

  return (
    <>
      <Card className="overflow-hidden">
        <button onClick={() => setExpanded(!expanded)} className="flex w-full items-center justify-between overflow-hidden rounded-t-xl text-left transition-colors hover:bg-muted/30">
          <div className="flex min-w-0 flex-1 items-center gap-0">
            <div className="relative h-14 w-20 shrink-0 overflow-hidden">
              <img src={sectionImage} alt="Destinos" className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" />
            </div>
            <div className="min-w-0 flex-1 px-3">
              <h3 className="text-sm font-semibold">Destinos</h3>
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
              <p className="py-4 text-center text-xs text-muted-foreground">Nenhum destino. Clique + para adicionar um trajeto (de um local a outro).</p>
            ) : sortedItems.map((d) => {
              const m = transportModeInfo(d.transport_mode);
              const ehTrajeto = !!(d.origin && d.destination);
              return (
                <div key={d.id} className="group rounded-lg bg-muted/30 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {ehTrajeto ? (
                        <>
                          <div className="flex items-center gap-1.5 text-sm font-medium">
                            <span className="truncate">{d.origin}</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{d.destination}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{m.emoji} {m.label}</span>
                            {d.duration_min != null ? (
                              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                <Clock className="h-3 w-3" /> ≈ {formatDuration(d.duration_min)}
                                {d.distance_km != null && <span className="font-normal text-muted-foreground">· {formatDistance(d.distance_km)}</span>}
                              </span>
                            ) : (
                              <span className="italic">tempo não estimado</span>
                            )}
                          </div>
                          {d.cost != null && d.cost > 0 && (
                            <p className="mt-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              💰 {formatCurrency(d.cost)}
                              {d.toll_cost != null && d.toll_cost > 0 && <span className="font-normal text-muted-foreground"> · pedágio {formatCurrency(d.toll_cost)}</span>}
                            </p>
                          )}
                          {(d.depart_at || d.arrive_at) && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {d.depart_at && <>Sai <b className="font-medium text-foreground">{fmtDT(d.depart_at)}</b></>}
                              {d.depart_at && d.arrive_at && ' · '}
                              {d.arrive_at && <>Chega <b className="font-medium text-foreground">{fmtHora(d.arrive_at)}</b></>}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                            <AddressNav address={d.origin} className="max-w-[200px]" />
                            <AddressNav address={d.destination} className="max-w-[200px]" />
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-medium">{d.location}</p>
                          <AddressNav address={d.location} className="mt-0.5 max-w-[220px]" />
                        </>
                      )}
                      {d.notes && <p className="mt-1 text-xs text-muted-foreground">{d.notes}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(d)} title="Editar"><Edit2 className="h-3.5 w-3.5" /></Button>
                      {ehTrajeto && (
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => inverter(d)} title="Criar volta (inverter origem e destino)"><ArrowLeftRight className="h-3.5 w-3.5" /></Button>
                      )}
                      <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => duplicar(d)} title="Duplicar"><Copy className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={async () => { if (await confirm({ description: 'Excluir este destino?', confirmText: 'Excluir', destructive: true })) onDelete(d.id); }} title="Excluir"><Trash2 className="h-3.5 w-3.5" /></Button>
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
            <DialogTitle>{editingId ? 'Editar destino' : 'De um local a outro'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Origem (de onde)</Label>
              <LocationAutocomplete value={origin} onChange={(v) => onFieldChange(() => setOrigin(v))} placeholder="Ponto de partida..." />
            </div>
            <div className="flex justify-center">
              <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-muted-foreground" onClick={inverterCampos} disabled={!origin && !destination} title="Trocar origem e destino">
                <ArrowLeftRight className="h-3.5 w-3.5" /> Inverter
              </Button>
            </div>
            <div>
              <Label className="text-xs">Destino (para onde)</Label>
              <LocationAutocomplete value={destination} onChange={(v) => onFieldChange(() => setDestination(v))} placeholder="Ponto de chegada..." />
            </div>
            <div>
              <Label className="text-xs">Como vou (transporte)</Label>
              <Select value={mode} onValueChange={(v) => onFieldChange(() => setMode(v))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRANSPORT_MODES.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.emoji} {m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Estimativa de tempo */}
            <div className="rounded-xl border border-dashed border-border bg-muted/30 p-3">
              {preview && preview !== 'erro' ? (
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><Clock className="h-4 w-4 text-sky-500" /> ≈ {formatDuration(preview.minutes)}</span>
                  <span className="text-xs text-muted-foreground">{formatDistance(preview.distanceKm)} · {transportModeInfo(mode).label}</span>
                </div>
              ) : preview === 'erro' ? (
                <p className="text-xs text-amber-600">Não consegui localizar um dos endereços. Você pode salvar mesmo assim (sem o tempo) ou ajustar os endereços.</p>
              ) : (
                <Button type="button" variant="outline" size="sm" className="w-full gap-1.5" disabled={calc || !origin.trim() || !destination.trim()} onClick={() => calcular()}>
                  {calc ? <><Loader2 className="h-4 w-4 animate-spin" /> Calculando...</> : <><MapPin className="h-4 w-4" /> Calcular tempo aproximado</>}
                </Button>
              )}
              <p className="mt-1.5 text-[11px] text-muted-foreground">Estimativa pela distância e velocidade média do transporte — não é uma rota com trânsito em tempo real.</p>
            </div>

            {/* Custo do carro: R$/km (combustível) + pedágio */}
            {isCarro && (
              <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Custo (carro)</Label>
                  {totalCost != null && <span className="text-sm font-bold">{formatCurrency(totalCost)}</span>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">R$ por km</Label>
                    <Input type="number" step="0.01" min="0" value={costPerKm} onChange={(e) => setCostPerKm(Math.max(0, Number(e.target.value) || 0))} />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Pedágio (R$)</Label>
                    <Input type="number" step="0.01" min="0" value={tollCost} onChange={(e) => setTollCost(e.target.value)} placeholder="0,00" />
                  </div>
                </div>
                <Button type="button" variant="outline" size="sm" className="w-full gap-1.5" disabled={estTolls || !origin.trim() || !destination.trim()} onClick={estimarPedagio}>
                  {estTolls ? <><Loader2 className="h-4 w-4 animate-spin" /> Verificando pedágios...</> : <><MapPin className="h-4 w-4" /> Estimar pedágios com IA</>}
                </Button>
                {fuelCost != null
                  ? <p className="text-[11px] text-muted-foreground">Combustível ≈ {formatCurrency(fuelCost)} ({formatDistance(distKm)} × {formatCurrency(costPerKm)}/km){tollNum ? ` + pedágio ${formatCurrency(tollNum)}` : ''}.</p>
                  : <p className="text-[11px] text-muted-foreground">Calcule o tempo acima para estimar o combustível pela distância.</p>}
                {tollNote && <p className="text-[11px] text-amber-600">{tollNote} (estimativa — confirme no trajeto real)</p>}
              </div>
            )}

            {/* Horário: sair às / chegar às (calcula o outro) OU os dois na mão */}
            <div className="space-y-2">
              <Label className="text-xs">Horário</Label>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
                {([['depart', 'Sair às'], ['arrive', 'Chegar às'], ['both', 'Os dois']] as const).map(([a, rotulo]) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAnchor(a)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${anchor === a ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>

              {anchor === 'both' ? (
                // Dois campos: a pessoa define saída e chegada manualmente.
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Saída</Label>
                    {renderWhen(departTime, setDepartTime)}
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Chegada</Label>
                    {renderWhen(arriveTime, setArriveTime)}
                  </div>
                </div>
              ) : anchor === 'depart' ? (
                <>
                  {renderWhen(departTime, setDepartTime)}
                  {departTime && (
                    durationMin != null ? (
                      <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">Chega aproximadamente <b>{fmtDT(computedArrive)}</b>.</p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Calcule o tempo acima para ver o horário de chegada (ou use “Os dois”).</p>
                    )
                  )}
                </>
              ) : (
                <>
                  {renderWhen(arriveTime, setArriveTime)}
                  {arriveTime && (
                    durationMin != null ? (
                      <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">Precisa sair aproximadamente <b>{fmtDT(computedDepart)}</b>.</p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Calcule o tempo acima para ver o horário de saída (ou use “Os dois”).</p>
                    )
                  )}
                </>
              )}
            </div>

            <div><Label className="text-xs">Observações</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-[60px]" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
            <Button className="bg-sky-500 hover:bg-sky-600" disabled={calc || (!origin.trim() && !destination.trim())} onClick={handleSave}>
              {calc ? <Loader2 className="h-4 w-4 animate-spin" /> : editingId ? 'Salvar' : 'Adicionar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
