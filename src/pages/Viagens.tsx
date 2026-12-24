// ============================================================================
// Viagens  —  LISTA DE VIAGENS (rota /viagens)
// ----------------------------------------------------------------------------
// Tela inicial do módulo de viagens. Mostra os convites pendentes, a lista de
// viagens do usuário em cartões e um botão "Nova Viagem" que abre um formulário.
// Clicar em um cartão abre os detalhes daquela viagem (tela TripDetail).
// ============================================================================

// Ferramentas do React (estado e efeitos) e navegação entre telas.
import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveLocation } from '@/lib/geocode';
// Dados do usuário logado.
import { useAuth } from '@/contexts/AuthContext';
// Hooks que buscam/gravam as viagens e os convites no banco (Supabase).
import { useTrips } from '@/hooks/useTrips';
import { useTripInvitations } from '@/hooks/useTripMembers';
// Lista de status possíveis de uma viagem (planejada, em andamento, etc.).
import { TRIP_STATUSES } from '@/types/trips';
// Formatação de datas e acesso direto ao banco/armazenamento Supabase.
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';

/** Parse date string as local (avoids UTC off-by-one) */
// Converte um texto de data (ex.: "2026-07-28") em data local, evitando que o
// fuso horário faça a data "voltar" um dia por engano.
function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.substring(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

import { motion } from 'framer-motion';
import { Plus, Plane, MapPin, Calendar, ArrowLeft, DollarSign, Bell, Check, X, Map as MapIcon, ChevronDown, ChevronUp, CheckCircle2, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PlacesMap } from '@/components/encontros/PlacesMap';
import { TRAVEL_CATEGORIES } from '@/components/encontros/travelCategories';

export default function Viagens() {
  const navigate = useNavigate();
  // Usuário logado e se a autenticação ainda está carregando.
  const { user, loading } = useAuth();
  // Lista de viagens do usuário, indicador de carregamento e ação de criar viagem.
  const { trips, isLoading, createTrip, updateTrip } = useTrips();
  // Convites de viagem recebidos e a ação de aceitar/recusar.
  const { invitations, respond } = useTripInvitations();

  // Viagens SEMPRE em ordem de data de início (acontecimento). Quem não tem
  // data vai para o fim. Ordenação só na exibição — não altera nada no banco.
  const sortedTrips = useMemo(() => {
    return [...(trips as any[])].sort((a, b) => {
      const da = a.start_date || '', db = b.start_date || '';
      if (!da && !db) return 0;
      if (!da) return 1;
      if (!db) return -1;
      return da < db ? -1 : da > db ? 1 : 0;
    });
  }, [trips]);

  // Separa as viagens já concluídas (status "completed") das demais. As duas
  // listas seguem em ordem de data. As concluídas vão para uma seção recolhida.
  const activeTrips = useMemo(() => sortedTrips.filter(t => t.status !== 'completed'), [sortedTrips]);
  const doneTrips = useMemo(() => sortedTrips.filter(t => t.status === 'completed'), [sortedTrips]);
  // Seção "Concluídas" começa recolhida.
  const [showDone, setShowDone] = useState(false);

  // --- Busca e filtro por período (cobre concluídas e não concluídas) ------
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const hasFilter = !!(search.trim() || fromDate || toDate);
  const clearFilters = () => { setSearch(''); setFromDate(''); setToDate(''); };

  // Resultado filtrado (sobre TODAS as viagens, em ordem de data).
  const filteredTrips = useMemo(() => {
    // Ignora maiúsculas E acentos (ex.: "formula" acha "FÓRMULA").
    const semAcento = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const q = semAcento(search.trim());
    return sortedTrips.filter(t => {
      if (q) {
        const hay = semAcento(`${t.name || ''} ${t.main_destination || ''}`);
        if (!hay.includes(q)) return false;
      }
      if (fromDate || toDate) {
        const s = (t.start_date || t.end_date || '').slice(0, 10);
        const e = (t.end_date || t.start_date || '').slice(0, 10);
        if (!s) return false;                       // sem data não entra no período
        if (fromDate && e < fromDate) return false; // termina antes do período
        if (toDate && s > toDate) return false;     // começa depois do período
      }
      return true;
    });
  }, [sortedTrips, search, fromDate, toDate]);
  // Controla se o formulário "Nova Viagem" está aberto.
  const [showNew, setShowNew] = useState(false);
  // Guarda o que o usuário digita no formulário de nova viagem.
  const [form, setForm] = useState({ name: '', main_destination: '', start_date: '', end_date: '', budget: '', maps_url: '' });
  // Guarda os links temporários das imagens de capa de cada viagem (por id).
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});

  // Ao carregar as viagens, gera um link temporário (válido por 1 hora) para a
  // imagem de capa de cada uma, já que o armazenamento é privado.
  useEffect(() => {
    if (!trips.length) return;
    const tripsWithCover = trips.filter((t: any) => t.cover_image);
    if (!tripsWithCover.length) return;
    Promise.all(
      tripsWithCover.map(async (t: any) => {
        const { data } = await supabase.storage.from('trip-files').createSignedUrl(t.cover_image, 3600);
        return { id: t.id, url: data?.signedUrl || null };
      })
    ).then(results => {
      const map: Record<string, string> = {};
      results.forEach(r => { if (r.url) map[r.id] = r.url; });
      setCoverUrls(map);
    });
  }, [trips]);

  // Posiciona no mapa as viagens que ainda não têm coordenadas, usando o link do
  // Maps ou o destino principal. Faz uma vez por viagem (guarda as já tentadas).
  const geocodedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    (async () => {
      for (const t of trips as any[]) {
        if (t.lat != null || geocodedRef.current.has(t.id)) continue;
        if (!t.maps_url && !t.main_destination) continue;
        if (t.user_id !== user?.id) continue; // só mexe nas próprias viagens
        geocodedRef.current.add(t.id);
        const point = await resolveLocation(t.main_destination, t.maps_url);
        if (point) updateTrip.mutate({ id: t.id, lat: point.lat, lng: point.lng });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips]);

  // Viagens já posicionadas viram marcadores no mapa (clicáveis para abrir o plano).
  const tripMarkers = useMemo(
    () => (trips as any[])
      .filter(t => t.lat != null && t.lng != null)
      .map(t => ({
        id: t.id,
        name: t.name,
        lat: t.lat as number,
        lng: t.lng as number,
        emoji: '✈️',
        color: '#0ea5e9',
        subtitle: t.main_destination || undefined,
        actionLabel: 'Abrir viagem',
        onAction: () => navigate(`/viagens/${t.id}`),
      })),
    [trips, navigate],
  );

  // Enquanto valida o login não mostra nada; se não houver usuário, manda para o login.
  if (loading) return null;
  if (!user) { navigate('/auth'); return null; }

  // Cria uma nova viagem com os dados do formulário. Antes de salvar, tenta
  // descobrir a posição no mapa (pelo link do Google Maps ou pelo destino).
  const handleCreate = async () => {
    const point = await resolveLocation(form.main_destination, form.maps_url);
    const isDays = (form as any).date_mode === 'days';
    createTrip.mutate({
      name: form.name,
      main_destination: form.main_destination || undefined,
      start_date: isDays ? null : (form.start_date || undefined),
      end_date: isDays ? null : (form.end_date || undefined),
      date_mode: isDays ? 'days' : 'dates',
      duration_days: isDays ? (Number((form as any).duration_days) || null) : null,
      budget: form.budget ? Number(form.budget) : undefined,
      maps_url: form.maps_url || null,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
    }, {
      onSuccess: () => {
        setShowNew(false);
        setForm({ name: '', main_destination: '', start_date: '', end_date: '', budget: '', maps_url: '' });
      }
    });
  };

  // Descobre o status (rótulo e cor) de uma viagem a partir do seu código.
  const getStatus = (s: string) => TRIP_STATUSES.find(st => st.value === s) || TRIP_STATUSES[0];

  // Toca no selo de status: marca a viagem como concluída ("já fui") — ou, se já
  // estiver concluída, reabre (volta para "Planejando"). Não abre a viagem.
  const toggleConcluida = (e: React.MouseEvent, trip: any) => {
    e.stopPropagation();
    updateTrip.mutate({ id: trip.id, status: trip.status === 'completed' ? 'planning' : 'completed' });
  };

  // Desenha um cartão de viagem (usado nas listas de ativas e de concluídas).
  const renderCard = (trip: any) => {
    const status = getStatus(trip.status);
    const coverPublicUrl = coverUrls[trip.id] || null;
    const isDone = trip.status === 'completed';
    return (
      <motion.div key={trip.id} whileTap={{ scale: 0.98 }}>
        {/* Cartão clicável que leva para /viagens/{id} (tela de detalhes) */}
        <div
          className="cursor-pointer rounded-2xl overflow-hidden shadow hover:shadow-lg transition-shadow relative"
          onClick={() => navigate(`/viagens/${trip.id}`)}
          style={{ minHeight: 100 }}
        >
          {/* Fundo do cartão: usa a foto de capa se existir, senão um degradê azul */}
          {coverPublicUrl ? (
            <>
              <img src={coverPublicUrl} alt={trip.name} className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/20" />
            </>
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-sky-500 to-blue-600" />
          )}
          {/* Conteúdo do cartão: nome, destino, status e (embaixo) datas e valor */}
          <div className="relative p-4">
            <div className="flex items-start justify-between mb-2">
              <div>
                <h3 className="font-bold text-base uppercase text-white drop-shadow">{trip.name}</h3>
                {trip.main_destination && (
                  <p className="text-sm text-white/80 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5" />
                    {trip.main_destination}
                  </p>
                )}
              </div>
              {/* Selo de status CLICÁVEL: toca para marcar como concluída / reabrir */}
              <button
                type="button"
                onClick={(e) => toggleConcluida(e, trip)}
                title={isDone ? 'Reabrir (voltar para Planejando)' : 'Marcar como concluída — já fui'}
                className="shrink-0 transition-transform active:scale-95"
              >
                <Badge variant="outline" style={{ borderColor: status.color, color: status.color, background: 'rgba(0,0,0,0.4)' }} className="text-[10px] gap-1 backdrop-blur-sm">
                  {isDone ? <CheckCircle2 className="h-3 w-3" /> : <Check className="h-3 w-3 opacity-70" />}
                  {status.label}
                </Badge>
              </button>
            </div>
            <div className="flex items-center gap-4 text-xs text-white/70 mt-3">
              {trip.date_mode === 'days' ? (
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {trip.duration_days ? `${trip.duration_days} dia(s)` : 'Sem data'} · a definir
                </span>
              ) : trip.start_date && (
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {format(parseLocalDate(trip.start_date), "dd/MM/yy")}
                  {trip.end_date && ` – ${format(parseLocalDate(trip.end_date), "dd/MM/yy")}`}
                </span>
              )}
              {(trip.total_spent != null ? trip.total_spent > 0 : trip.budget > 0) && (
                <span className="flex items-center gap-1">
                  <DollarSign className="w-3.5 h-3.5" />
                  {Number(trip.total_spent ?? trip.budget).toLocaleString('pt-BR', { style: 'currency', currency: trip.currency || 'BRL' })}
                </span>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Cabeçalho azul com título "Viagens" e a contagem de viagens cadastradas */}
      <div className="bg-gradient-to-br from-sky-500 to-blue-600 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute -top-20 -right-20 w-72 h-72 bg-white rounded-full blur-3xl" />
        </div>
        <div className="relative container mx-auto px-4 pt-6 pb-10">
          {/* Linha do topo: seta para voltar ao início + botão de nova viagem */}
          <div className="flex items-center justify-between mb-6">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')} className="text-white/80 hover:text-white hover:bg-white/10">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            {/* Abre o formulário de cadastro de nova viagem */}
            <Button onClick={() => setShowNew(true)} size="sm" className="bg-white/20 hover:bg-white/30 text-white border-0 gap-2">
              <Plus className="w-4 h-4" />
              Nova Viagem
            </Button>
          </div>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <h1 className="text-white text-2xl font-bold flex items-center gap-3">
              <Plane className="w-7 h-7" />
              Viagens
            </h1>
            <p className="text-white/70 text-sm mt-1">{trips.length} viagem(ns) cadastrada(s)</p>
          </motion.div>
        </div>
      </div>

      <Tabs defaultValue="viagens" className="container mx-auto px-4 py-6">
        {/* Abas: lista de Viagens e o Mapa de lugares (quero ir / já fui) */}
        <TabsList className="grid w-full grid-cols-2 h-11 rounded-xl bg-card border border-border p-1 mb-4">
          <TabsTrigger value="viagens" className="gap-1.5 rounded-lg text-xs font-bold data-[state=active]:bg-sky-500 data-[state=active]:text-white">
            <Plane className="w-4 h-4" /> Viagens
          </TabsTrigger>
          <TabsTrigger value="mapa" className="gap-1.5 rounded-lg text-xs font-bold data-[state=active]:bg-emerald-500 data-[state=active]:text-white">
            <MapIcon className="w-4 h-4" /> Mapa
          </TabsTrigger>
        </TabsList>

        <TabsContent value="viagens" className="space-y-4 mt-0">
        {/* Convites pendentes: só aparece se houver convites. Cada convite mostra
            a viagem e dois botões (verde = aceitar, vermelho = recusar) */}
        {invitations.length > 0 && (
          <Card className="border-sky-200 bg-sky-50 dark:bg-sky-950/30 dark:border-sky-800">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400 font-semibold text-sm">
                <Bell className="w-4 h-4" />
                Convites pendentes
              </div>
              {invitations.map((inv: any) => (
                <div key={inv.id} className="flex items-center justify-between bg-white dark:bg-card rounded-lg p-3 shadow-sm">
                  <div>
                    <p className="font-medium text-sm">{inv.trips?.name || 'Viagem'}</p>
                    <p className="text-xs text-muted-foreground">{inv.trips?.main_destination}</p>
                  </div>
                  <div className="flex gap-2">
                    {/* Aceitar o convite */}
                    <Button size="sm" variant="ghost" className="text-green-600 h-8 w-8 p-0" onClick={() => respond.mutate({ id: inv.id, accept: true })}>
                      <Check className="w-4 h-4" />
                    </Button>
                    {/* Recusar o convite */}
                    <Button size="sm" variant="ghost" className="text-red-500 h-8 w-8 p-0" onClick={() => respond.mutate({ id: inv.id, accept: false })}>
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Busca + filtro por período (aparece quando há viagens) */}
        {!isLoading && trips.length > 0 && (
          <div className="mb-3 space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por nome ou destino..." className="pl-9" />
              </div>
              <Button variant={(showFilters || fromDate || toDate) ? 'default' : 'outline'} size="icon" onClick={() => setShowFilters(v => !v)} title="Filtrar por período">
                <SlidersHorizontal className="w-4 h-4" />
              </Button>
            </div>
            {showFilters && (
              <div className="flex items-end gap-2 rounded-xl border border-border bg-card p-3">
                <div className="flex-1">
                  <Label className="text-xs text-muted-foreground">De</Label>
                  <Input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
                </div>
                <div className="flex-1">
                  <Label className="text-xs text-muted-foreground">Até</Label>
                  <Input type="date" value={toDate} onChange={e => setToDate(e.target.value)} />
                </div>
                {(fromDate || toDate) && (
                  <Button variant="ghost" size="icon" onClick={() => { setFromDate(''); setToDate(''); }} title="Limpar período"><X className="w-4 h-4" /></Button>
                )}
              </div>
            )}
            {hasFilter && (
              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span>{filteredTrips.length} resultado(s) · inclui concluídas</span>
                <button type="button" onClick={clearFilters} className="font-medium text-primary">Limpar filtro</button>
              </div>
            )}
          </div>
        )}

        {/* Área principal: carregando, vazio, filtro, ou lista normal */}
        {isLoading ? (
          <div className="text-center py-12 text-muted-foreground">Carregando...</div>
        ) : trips.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <Plane className="w-12 h-12 text-muted-foreground/40 mb-4" />
              <h3 className="font-semibold text-lg mb-1">Nenhuma viagem</h3>
              <p className="text-sm text-muted-foreground mb-4">Crie sua primeira viagem para começar a planejar!</p>
              <Button onClick={() => setShowNew(true)} className="gap-2 bg-sky-500 hover:bg-sky-600">
                <Plus className="w-4 h-4" />
                Nova Viagem
              </Button>
            </CardContent>
          </Card>
        ) : hasFilter ? (
          // Com filtro ativo: lista única (ativas + concluídas) em ordem de data.
          <motion.div className="space-y-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {filteredTrips.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">Nenhuma viagem encontrada com esse filtro.</p>
            ) : filteredTrips.map(renderCard)}
          </motion.div>
        ) : (
          // Lista de cartões (ativas) + seção recolhida de "Concluídas".
          <motion.div className="space-y-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {activeTrips.map(renderCard)}

            {activeTrips.length === 0 && doneTrips.length > 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma viagem em aberto. As concluídas estão logo abaixo.</p>
            )}

            {/* Seção recolhida: viagens concluídas ("já fui"), em ordem de data */}
            {doneTrips.length > 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowDone(v => !v)}
                  className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Concluídas
                    <span className="font-normal text-muted-foreground">({doneTrips.length})</span>
                  </span>
                  {showDone ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                </button>
                {showDone && (
                  <div className="mt-3 space-y-3">
                    {doneTrips.map(renderCard)}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
        </TabsContent>

        {/* Aba Mapa: lugares da viagem que quero conhecer / já fui, no mapa */}
        <TabsContent value="mapa" className="mt-0 max-w-2xl mx-auto">
          <PlacesMap
            scope="travel"
            categories={TRAVEL_CATEGORIES}
            defaultCategory="ponto_turistico"
            dialogTitle="lugar"
            namePlaceholder="Cristo Redentor"
            priceLabel="Custo estimado (R$)"
            emptyText="Comece marcando os lugares que quer conhecer nas suas viagens."
            extraMarkers={tripMarkers}
            extraLegend="Suas viagens — toque no marcador para abrir o plano"
          />
        </TabsContent>
      </Tabs>

      {/* Janela (modal) do formulário de Nova Viagem: nome, destino, datas e orçamento */}
      <Dialog open={showNew} onOpenChange={setShowNew}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nova Viagem</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Nome da viagem *</Label>
              <Input placeholder="Ex: Chile 2026" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="uppercase" />
            </div>
            <div>
              <Label>Destino principal</Label>
              <LocationAutocomplete placeholder="Ex: Santiago, Chile" value={form.main_destination} onChange={v => setForm(f => ({ ...f, main_destination: v }))} />
            </div>
            <div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 mb-2">
                {([['dates', 'Com datas'], ['days', 'Sem data (dias)']] as const).map(([m, rotulo]) => (
                  <button key={m} type="button" onClick={() => setForm(f => ({ ...f, date_mode: m } as any))}
                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${((form as any).date_mode || 'dates') === m ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
                    {rotulo}
                  </button>
                ))}
              </div>
              {((form as any).date_mode || 'dates') === 'days' ? (
                <div>
                  <Label>Duração (dias)</Label>
                  <Input type="number" min={1} placeholder="Ex.: 5" value={(form as any).duration_days || ''} onChange={e => setForm(f => ({ ...f, duration_days: e.target.value } as any))} />
                  <p className="mt-1 text-[11px] text-muted-foreground">Ainda sem data? Planeje por Dia 1, Dia 2… Depois é só colocar a data e o app converte tudo.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Ida</Label>
                    <Input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} />
                  </div>
                  <div>
                    <Label>Volta</Label>
                    <Input type="date" value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} />
                  </div>
                </div>
              )}
            </div>
            <div>
              <Label>Orçamento previsto (R$)</Label>
              <Input type="number" placeholder="0" value={form.budget} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} />
            </div>
            <div>
              <Label>Link do Google Maps (opcional)</Label>
              <Input placeholder="Cole o link do destino no Maps" value={form.maps_url} onChange={e => setForm(f => ({ ...f, maps_url: e.target.value }))} />
              <p className="text-[11px] text-muted-foreground mt-1">Para a viagem aparecer no mapa. Se não colar, o app tenta pelo destino.</p>
            </div>
          </div>
          {/* Rodapé do formulário: cancelar ou criar. O botão "Criar" fica
              desativado se não houver nome ou enquanto a criação está em andamento. */}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNew(false)}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={!form.name || createTrip.isPending} className="bg-sky-500 hover:bg-sky-600">
              Criar Viagem
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
