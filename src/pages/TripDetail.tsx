// ============================================================================
// TripDetail  —  DETALHES DE UMA VIAGEM (rota /viagens/:tripId)
// ----------------------------------------------------------------------------
// Tela que abre uma viagem específica. No topo mostra a capa e o resumo; abaixo
// há abas: Itens (destinos, voos, hospedagens, transporte, agenda, alimentação,
// documentos), Timeline, Custos, Checklist e Dicas. O usuário pode editar a
// viagem, trocar a foto de capa, excluir a viagem e gerenciar cada item.
// ============================================================================

// Ferramentas do React e leitura do id da viagem que está na URL.
import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
// Hooks que buscam/gravam a viagem e seus itens no banco (Supabase).
import { useTrips } from '@/hooks/useTrips';
import { useTripItems } from '@/hooks/useTripItems';
// Lista de status e os "tipos" (formato dos dados) de cada categoria de item.
import { TRIP_STATUSES, type TripDestination, type TripFlight, type TripAccommodation, type TripTransport, type TripEvent, type TripDocument, type TripExpense, type TripMeal, type TripSplitParticipant, type TripEmergency } from '@/types/trips';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';

/** Parse ISO/timestamp string preserving wall-clock time (no UTC→local shift) */
// Converte texto de data/hora em data local mantendo a hora exata digitada
// (evita que o fuso horário mude o horário mostrado, ex.: em voos).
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
import { motion } from 'framer-motion';
import { ArrowLeft, MapPin, CalendarDays, DollarSign, Trash2, Edit2, Camera, Loader2, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import TripItemBlock from '@/components/travel/TripItemBlock';
import TripExpenseSummary from '@/components/travel/TripExpenseSummary';
import TripTimeline from '@/components/travel/TripTimeline';
import TripDestinations from '@/components/travel/TripDestinations';
import TripEmergency from '@/components/travel/TripEmergency';
import { formatDuration } from '@/lib/travelEstimate';
import TripSharingCard from '@/components/travel/TripSharingCard';
import TripExpenseSplit from '@/components/travel/TripExpenseSplit';
import TripChecklist from '@/components/travel/TripChecklist';
import TripShoppingLink from '@/components/travel/TripShoppingLink';
import { AddressNav } from '@/components/travel/AddressNav';
import { ShareTripDialog } from '@/components/travel/ShareTripDialog';
import { useConfirm } from '@/hooks/useConfirm';
import TripRecommendations from '@/components/travel/TripRecommendations';
import { shiftDateStr, daysBetweenYmd } from '@/lib/shiftDate';
import { isDayMode, dayLabel, timeOf, DAY_BASE } from '@/lib/tripDates';
import { toast } from 'sonner';

// Imagens ilustrativas de cada seção de itens e a capa padrão da viagem.
import imgDestinos from '@/assets/trip-destinos.png';
import imgVoos from '@/assets/trip-voos.png';
import imgHospedagem from '@/assets/trip-hospedagem.png';
import imgTransporte from '@/assets/trip-transporte.png';
import imgAgenda from '@/assets/trip-agenda.png';
import imgAlimentacao from '@/assets/trip-alimentacao.png';
import imgDocumentos from '@/assets/trip-documentos.png';
import heroViagens from '@/assets/hero-viagens.png';

export default function TripDetail() {
  // Pega o id da viagem que está na URL (ex.: /viagens/123).
  const { tripId } = useParams<{ tripId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const confirm = useConfirm();
  // Ações de atualizar/excluir viagem e a viagem atual (encontrada pelo id).
  const { trips, updateTrip, deleteTrip } = useTrips();
  const trip = trips.find((t: any) => t.id === tripId);
  // Viagem "sem data": organizada por Dia 1, Dia 2... (date_mode = 'days').
  const dayMode = isDayMode(trip);

  // Cada linha abaixo carrega uma categoria de itens da viagem do banco.
  // Cada uma já traz a lista (items) e as ações de criar/editar/remover.
  const destinations = useTripItems<TripDestination>('trip_destinations', tripId!);
  const flights = useTripItems<TripFlight>('trip_flights', tripId!);
  const accommodations = useTripItems<TripAccommodation>('trip_accommodations', tripId!);
  const transport = useTripItems<TripTransport>('trip_transport', tripId!);
  const events = useTripItems<TripEvent>('trip_events', tripId!);
  const documents = useTripItems<TripDocument>('trip_documents', tripId!);
  const expenses = useTripItems<TripExpense>('trip_expenses', tripId!);
  const meals = useTripItems<TripMeal>('trip_meals', tripId!);
  const splitParticipants = useTripItems<TripSplitParticipant>('trip_split_participants', tripId!);
  const emergency = useTripItems<TripEmergency>('trip_emergency', tripId!);

  // editTrip: se o formulário de editar viagem está aberto.
  // tripForm: dados digitados nesse formulário.
  // coverUploading: se uma nova foto de capa está sendo enviada.
  // coverUrl: link temporário da foto de capa atual.
  const [editTrip, setEditTrip] = useState(false);
  const [tripForm, setTripForm] = useState<any>({});
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);

  // Guarda os nomes das pessoas que participam da viagem (dono + membros aceitos).
  const [tripMemberProfiles, setTripMemberProfiles] = useState<{ user_id: string; name: string }[]>([]);
  // Busca no banco os participantes da viagem e seus nomes para exibir depois.
  useEffect(() => {
    if (!tripId) return;
    const fetchProfiles = async () => {
      const { data: members } = await supabase.from('trip_members').select('user_id').eq('trip_id', tripId).eq('status', 'accepted');
      const { data: tripData } = await supabase.from('trips').select('user_id').eq('id', tripId).single();
      const uids = new Set<string>();
      if (tripData) uids.add(tripData.user_id);
      members?.forEach(m => uids.add(m.user_id));
      if (uids.size > 0) {
        const { data: profiles } = await supabase.from('profiles').select('user_id, name').in('user_id', Array.from(uids));
        setTripMemberProfiles(profiles || []);
      }
    };
    fetchProfiles();
  }, [tripId]);

  // Gera o link temporário da foto de capa (o armazenamento é privado, então
  // é preciso um link assinado válido por 1 hora para conseguir exibir a imagem).
  useEffect(() => {
    if (!trip?.cover_image) { setCoverUrl(null); return; }
    supabase.storage.from('trip-files').createSignedUrl(trip.cover_image, 3600).then(({ data }) => {
      setCoverUrl(data?.signedUrl || null);
    });
  }, [trip?.cover_image]);


  // Monta uma lista única de "quem pagou" para os seletores de despesa,
  // juntando os membros da viagem com participantes externos (só para dividir contas).
  const paidByParticipants = useMemo(() => {
    const list: { id: string; label: string; type: 'member' | 'external'; userId?: string; externalId?: string }[] = [];
    tripMemberProfiles.forEach(m => {
      list.push({ id: `member_${m.user_id}`, label: m.name, type: 'member', userId: m.user_id });
    });
    splitParticipants.items.forEach(p => {
      list.push({ id: `external_${p.id}`, label: p.name, type: 'external', externalId: p.id });
    });
    return list;
  }, [tripMemberProfiles, splitParticipants.items]);

  // isOwner: se o usuário logado é o dono da viagem (pode excluí-la).
  const isOwner = trip?.user_id === user?.id;
  // status: rótulo e cor do estado atual da viagem.
  const status = TRIP_STATUSES.find(s => s.value === trip?.status) || TRIP_STATUSES[0];

  // Calcula o custo de um item: se for "por unidade", multiplica valor x quantidade.
  const getTotal = (e: any) => {
    const amount = Number(e.amount || e.cost) || 0;
    return e.cost_mode === 'unit' ? amount * (Number(e.quantity) || 1) : amount;
  };
  // Soma o custo total da viagem: despesas avulsas + custos de voos, hospedagens,
  // transporte, eventos e alimentação.
  const totalSpent = useMemo(() => {
    const expTotal = expenses.items.reduce((s, e) => s + getTotal(e), 0);
    // Opções (alternativas não escolhidas) não contam no custo.
    const itemTotal = [...flights.items, ...accommodations.items, ...transport.items, ...events.items, ...meals.items, ...destinations.items]
      .filter((i: any) => !i.is_option)
      .reduce((s, i) => s + getTotal(i), 0);
    return expTotal + itemTotal;
  }, [expenses.items, flights.items, accommodations.items, transport.items, events.items, meals.items, destinations.items]);

  // Envia a nova foto de capa: faz upload para o armazenamento, salva o caminho
  // na viagem e avisa com um "toast" de sucesso ou erro.
  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !trip) return;
    setCoverUploading(true);
    try {
      const ext = file.name.split('.').pop();
      const path = `${user.id}/cover-${trip.id}.${ext}`;
      const { error: upErr } = await supabase.storage.from('trip-files').upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      await updateTrip.mutateAsync({ id: trip.id, cover_image: path });
      toast.success('Capa atualizada!');
    } catch {
      toast.error('Erro ao fazer upload da capa');
    } finally {
      setCoverUploading(false);
      e.target.value = '';
    }
  };

  // Sem id na URL não há o que mostrar. Enquanto a viagem não foi encontrada
  // (ainda carregando), mostra uma tela simples de "Carregando" com botão voltar.
  if (!tripId) return null;
  if (!trip) return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="text-center">
        <p className="text-muted-foreground mb-4">Carregando viagem...</p>
        <Button variant="outline" onClick={() => navigate('/viagens')}>Voltar</Button>
      </div>
    </div>
  );

  // Abre o formulário de edição já preenchido com os dados atuais da viagem.
  const openEditTrip = () => {
    setTripForm({
      name: trip.name, main_destination: trip.main_destination || '',
      start_date: trip.start_date || '', end_date: trip.end_date || '',
      date_mode: trip.date_mode || 'dates', duration_days: trip.duration_days || '',
      budget: trip.budget || 0, currency: trip.currency || 'BRL', status: trip.status, notes: trip.notes || '',
    });
    setEditTrip(true);
  };

  // Desloca TODAS as datas de dentro da viagem em `delta` dias, mantendo a
  // posição relativa (quem estava no 3º dia continua no 3º dia) e o horário.
  const shiftAllTripDates = async (delta: number) => {
    const groups: { items: any[]; update: any; fields: string[] }[] = [
      { items: destinations.items, update: destinations.update, fields: ['depart_at', 'arrive_at', 'start_date', 'end_date'] },
      { items: flights.items, update: flights.update, fields: ['departure_date', 'arrival_date'] },
      { items: accommodations.items, update: accommodations.update, fields: ['checkin_date', 'checkout_date'] },
      { items: transport.items, update: transport.update, fields: ['start_date', 'end_date'] },
      { items: events.items, update: events.update, fields: ['event_date', 'event_end'] },
      { items: meals.items, update: meals.update, fields: ['meal_date'] },
    ];
    let count = 0;
    for (const g of groups) {
      for (const it of g.items) {
        const payload: Record<string, any> = {};
        for (const f of g.fields) {
          if (it[f]) payload[f] = shiftDateStr(it[f], delta);
        }
        if (Object.keys(payload).length) { await g.update.mutateAsync({ id: it.id, ...payload }); count++; }
      }
    }
    return count;
  };

  // Verdadeiro se há algum item com data que possa ser deslocado.
  const hasDatedItems = () =>
    destinations.items.some((d: any) => d.depart_at || d.arrive_at || d.start_date) ||
    flights.items.some((f: any) => f.departure_date || f.arrival_date) ||
    accommodations.items.some((a: any) => a.checkin_date || a.checkout_date) ||
    transport.items.some((t: any) => t.start_date || t.end_date) ||
    events.items.some((e: any) => e.event_date) ||
    meals.items.some((m: any) => m.meal_date);

  // Salva as alterações da viagem, tratando também a troca entre "com datas" e
  // "só dias", e deslocando o conteúdo datado quando a data de início muda.
  const saveTrip = async () => {
    const wasDay = trip.date_mode === 'days';
    const nowDay = tripForm.date_mode === 'days';
    const payload: Record<string, any> = { ...tripForm };
    let shiftDelta = 0;
    let needAsk = false;

    if (nowDay) {
      // Vira (ou continua) "sem data": organizada por dias, sem datas reais.
      payload.date_mode = 'days';
      payload.start_date = null;
      payload.end_date = null;
      payload.duration_days = Number(tripForm.duration_days) || null;
      if (!wasDay) {
        // Datas → dias: re-ancora tudo (Dia 1 = antiga ida).
        const oldStart = (trip.start_date || '').slice(0, 10);
        if (oldStart) shiftDelta = daysBetweenYmd(oldStart, DAY_BASE);
      }
    } else {
      // Vira (ou continua) "com datas".
      payload.date_mode = 'dates';
      payload.duration_days = null;
      const newStart = (tripForm.start_date || '').slice(0, 10);
      if (wasDay) {
        // Dias → datas: converte Dia N em datas reais a partir da nova ida.
        if (newStart) shiftDelta = daysBetweenYmd(DAY_BASE, newStart);
        if (!tripForm.end_date && trip.duration_days && newStart) {
          payload.end_date = shiftDateStr(newStart, trip.duration_days - 1);
        }
      } else {
        // Continua em datas: deslocamento normal se a ida mudou.
        const oldStart = (trip.start_date || '').slice(0, 10);
        const d = (oldStart && newStart) ? daysBetweenYmd(oldStart, newStart) : 0;
        if (d !== 0) {
          shiftDelta = d;
          needAsk = true;
          if (tripForm.end_date && (tripForm.end_date || '').slice(0, 10) === (trip.end_date || '').slice(0, 10)) {
            payload.end_date = shiftDateStr(tripForm.end_date, d);
          }
        }
      }
    }

    updateTrip.mutate({ id: trip.id, ...payload });
    setEditTrip(false);

    if (shiftDelta !== 0 && hasDatedItems()) {
      // Troca de modo (datas↔dias) ajusta sempre; só pergunta quando continua em
      // datas e a pessoa apenas moveu a ida.
      let doShift = true;
      if (needAsk) {
        doShift = await confirm({
          title: 'Ajustar o restante da viagem?',
          description: `Você moveu a data de início em ${shiftDelta > 0 ? '+' : ''}${shiftDelta} dia(s). Deslocar também o cronograma, voos, hospedagens, trajetos e tudo que tem data pela mesma diferença (mantendo horários e a ordem)?`,
          confirmText: 'Sim, ajustar tudo',
          cancelText: 'Só a viagem',
        });
      }
      if (doShift) {
        const n = await shiftAllTripDates(shiftDelta);
        if (needAsk) toast.success(`Datas ajustadas — ${n} item(ns) movido(s).`);
      }
    }
  };

  // Exclui a viagem (e todos os itens) após confirmação, voltando para a lista.
  const handleDelete = async () => {
    if (await confirm({ title: 'Excluir viagem', description: 'Excluir esta viagem e todos os itens? Isso não pode ser desfeito.', confirmText: 'Excluir', destructive: true })) {
      deleteTrip.mutate(trip.id, { onSuccess: () => navigate('/viagens') });
    }
  };

  // Imagem de fundo do topo: a capa da viagem, ou a imagem padrão se não houver.
  const bgImage = coverUrl || heroViagens;

  return (
    <div className="min-h-screen bg-background pb-8">
      {/* Topo com a foto de capa, botões de ação e o resumo da viagem por cima */}
      <div className="relative overflow-hidden" style={{ minHeight: 180 }}>
        <img src={bgImage} alt={trip.name} className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/70" />
        <div className="relative container mx-auto px-4 pt-6 pb-8">
          <div className="flex items-center justify-between mb-4">
            <Button variant="ghost" size="icon" onClick={() => navigate('/viagens')} className="text-white/80 hover:text-white hover:bg-white/10">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            {/* Botões do topo (direita): trocar capa, editar e (só o dono) excluir */}
            <div className="flex gap-2">
              {/* Trocar a foto de capa: o clique abre o seletor de arquivo escondido */}
              <label className="cursor-pointer">
                <input type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} disabled={coverUploading} />
                <Button size="sm" variant="ghost" className="text-white/80 hover:text-white hover:bg-white/10 pointer-events-none" asChild>
                  <span>
                    {coverUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  </span>
                </Button>
              </label>
              {/* Compartilhar o roteiro da viagem como imagem */}
              <Button size="sm" variant="ghost" onClick={() => setShowShare(true)} className="text-white/80 hover:text-white hover:bg-white/10">
                <Share2 className="w-4 h-4" />
              </Button>
              {/* Editar dados da viagem */}
              <Button size="sm" variant="ghost" onClick={openEditTrip} className="text-white/80 hover:text-white hover:bg-white/10">
                <Edit2 className="w-4 h-4" />
              </Button>
              {/* Excluir a viagem — só aparece para o dono */}
              {isOwner && (
                <Button size="sm" variant="ghost" onClick={handleDelete} className="text-white/80 hover:text-red-300 hover:bg-white/10">
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
          {/* Resumo por cima da capa: nome, status, destino, datas e custo total */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-white text-xl font-bold uppercase drop-shadow-lg">{trip.name}</h1>
              <Badge variant="outline" className="text-white border-white/40 text-[10px]">{status.label}</Badge>
            </div>
            {trip.main_destination && (
              <p className="text-white/80 text-sm flex items-center gap-1 drop-shadow"><MapPin className="w-3.5 h-3.5" />{trip.main_destination}</p>
            )}
            <div className="flex flex-wrap gap-4 mt-3 text-white/70 text-xs">
              {dayMode ? (
                <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />
                  {trip.duration_days ? `${trip.duration_days} dia(s)` : 'Sem data'} · sem data definida
                </span>
              ) : trip.start_date && (
                <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />
                  {format(new Date(trip.start_date), "dd/MM/yy")}{trip.end_date && ` – ${format(new Date(trip.end_date), "dd/MM/yy")}`}
                </span>
              )}
              <span className="flex items-center gap-1"><DollarSign className="w-3.5 h-3.5" />
                Custo Total: {totalSpent.toLocaleString('pt-BR', { style: 'currency', currency: trip.currency || 'BRL' })}
              </span>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Abas da viagem: Itens, Timeline, Custos, Checklist e Dicas */}
      <div className="container mx-auto px-4 py-6 space-y-4">
        <Tabs defaultValue="items" className="w-full">
          {/* Barra que troca entre as abas */}
          <TabsList className="w-full grid grid-cols-5 mb-4">
            <TabsTrigger value="items" className="text-xs">Itens</TabsTrigger>
            <TabsTrigger value="timeline" className="text-xs">Timeline</TabsTrigger>
            <TabsTrigger value="costs" className="text-xs">Custos</TabsTrigger>
            <TabsTrigger value="checklist" className="text-xs">Checklist</TabsTrigger>
            <TabsTrigger value="recommendations" className="text-xs">✨ Dicas</TabsTrigger>
          </TabsList>

          {/* ABA ITENS: cartão de compartilhamento + os blocos de cada categoria.
              Cada <TripItemBlock> é uma seção que lista itens e permite adicionar,
              editar e apagar, com os campos definidos em "fields". */}
          <TabsContent value="items" className="space-y-3 mt-0">
            {/* Compartilhar a viagem com outras pessoas (convidar membros) */}
            <TripSharingCard tripId={tripId!} isOwner={isOwner} />

            {/* Destinos: trajetos de um local a outro, com transporte e tempo aproximado */}
            <TripDestinations
              sectionImage={imgDestinos}
              items={destinations.items}
              dayMode={dayMode}
              onCreate={destinations.create.mutate}
              onUpdate={(id, data) => destinations.update.mutate({ id, ...data })}
              onDelete={destinations.remove.mutate}
            />

            {/* Voos: ida e volta, companhia, horários, localizador e custo */}
            <TripItemBlock
              title="Voos" sectionImage={imgVoos} color="blue"
              tripId={tripId!} parentType="flight" dayMode={dayMode} optionsEnabled swapFields={['origin', 'destination']}
              items={flights.items} onCreate={flights.create.mutate}
              onUpdate={(id, data) => flights.update.mutate({ id, ...data })}
              onDelete={flights.remove.mutate}
              fields={[
                { key: 'direction', label: 'Trecho', type: 'select', options: [
                  { value: 'outbound', label: 'Ida' },
                  { value: 'return', label: 'Volta' },
                ]},
                { key: 'airline', label: 'Companhia' },
                { key: 'flight_code', label: 'Código (ex: LA1234)' },
                { key: 'origin', label: 'Origem (aeroporto/cidade)', type: 'location' },
                { key: 'destination', label: 'Destino (aeroporto/cidade)', type: 'location' },
                { key: 'departure_date', label: 'Saída', type: 'datetime-local' },
                { key: 'arrival_date', label: 'Chegada', type: 'datetime-local' },
                { key: 'duration_min', label: 'Duração do voo (se não souber o horário)', type: 'duration' },
                { key: 'terminal', label: 'Terminal' },
                { key: 'gate', label: 'Portão' },
                { key: 'baggage', label: 'Bagagem' },
                { key: 'booking_code', label: 'Localizador' },
                { key: 'contact', label: 'Contato' },
                { key: 'email', label: 'Email' },
                { key: 'cost', label: 'Custo', type: 'number' },
                { key: 'link', label: 'Link', type: 'url' },
                { key: 'status', label: 'Status', type: 'select', options: [
                  { value: 'planned', label: 'Planejado' },
                  { value: 'purchased', label: 'Comprado' },
                  { value: 'checked_in', label: 'Check-in feito' },
                ]},
                { key: 'notes', label: 'Observações', type: 'textarea' },
                { key: 'paid_by_key', label: 'Quem pagou?', type: 'paid_by' as any },
              ]}
              paidByOptions={paidByParticipants}
              renderItem={(item: TripFlight) => (
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${item.direction === 'return' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' : 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400'}`}>
                      {item.direction === 'return' ? 'Volta' : 'Ida'}
                    </span>
                    <p className="font-medium text-sm">{item.airline} {item.flight_code}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.origin} → {item.destination}</p>
                  {item.departure_date && <p className="text-xs text-muted-foreground">{dayMode ? dayLabel(item.departure_date) : format(parseLocal(item.departure_date), "dd/MM HH:mm")}{item.arrival_date && ` → ${dayMode ? dayLabel(item.arrival_date) : format(parseLocal(item.arrival_date), "dd/MM HH:mm")}`}</p>}
                  {!item.departure_date && (item as any).duration_min ? <p className="text-xs text-muted-foreground">⏱️ ≈ {formatDuration((item as any).duration_min)} de voo</p> : null}
                  {(item.cost ?? 0) > 0 && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{getTotal(item).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}</p>}
                </div>
              )}
            />

            {/* Hospedagens: hotéis/estadias com check-in, check-out e reserva */}
            <TripItemBlock
              title="Hospedagens" sectionImage={imgHospedagem} color="amber"
              tripId={tripId!} parentType="accommodation" dayMode={dayMode} optionsEnabled
              costUnitModeLabel="Por diária" costQtyLabel="Noites" autoQtyFrom={['checkin_date', 'checkout_date']}
              items={accommodations.items} onCreate={accommodations.create.mutate}
              onUpdate={(id, data) => accommodations.update.mutate({ id, ...data })}
              onDelete={accommodations.remove.mutate}
              fields={[
                { key: 'name', label: 'Nome *', required: true },
                { key: 'address', label: 'Endereço' },
                { key: 'map_link', label: 'Link mapa', type: 'url' },
                { key: 'checkin_date', label: 'Check-in', type: 'datetime-local' },
                { key: 'checkout_date', label: 'Check-out', type: 'datetime-local' },
                { key: 'policy', label: 'Política (cancelamento, café, etc.)', type: 'textarea' },
                { key: 'booking_code', label: 'Reserva/código' },
                { key: 'contact', label: 'Contato (telefone)' },
                { key: 'email', label: 'Email' },
                { key: 'cost', label: 'Custo', type: 'number' },
                { key: 'link', label: 'Link', type: 'url' },
                { key: 'notes', label: 'Observações', type: 'textarea' },
                { key: 'paid_by_key', label: 'Quem pagou?', type: 'paid_by' as any },
              ]}
              paidByOptions={paidByParticipants}
              renderItem={(item: TripAccommodation) => (
                <div>
                  <p className="font-medium text-sm">{item.name}</p>
                  <AddressNav address={item.address || item.name} className="mt-0.5" />
                  {item.checkin_date && <p className="text-xs text-muted-foreground">Check-in: {dayMode ? dayLabel(item.checkin_date) : format(parseLocal(item.checkin_date), "dd/MM HH:mm")}{item.checkout_date && ` · Check-out: ${dayMode ? dayLabel(item.checkout_date) : format(parseLocal(item.checkout_date), "dd/MM HH:mm")}`}</p>}
                  {(item.contact || (item as any).email) && <p className="text-xs text-muted-foreground">{item.contact}{item.contact && (item as any).email && ' · '}{(item as any).email}</p>}
                  {(item.cost ?? 0) > 0 && (
                    <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      {getTotal(item).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}
                      {(item as any).cost_mode === 'unit' && <span className="font-normal text-muted-foreground"> · {Number(item.cost).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}/noite × {Number((item as any).quantity) || 1} noite(s)</span>}
                    </p>
                  )}
                </div>
              )}
            />

            {/* Transporte local: carros, transfers, trem, metrô, Uber, etc. */}
            <TripItemBlock
              title="Transporte Local" sectionImage={imgTransporte} color="emerald"
              tripId={tripId!} parentType="transport" dayMode={dayMode} optionsEnabled swapFields={['pickup_location', 'dropoff_location']}
              items={transport.items} onCreate={transport.create.mutate}
              onUpdate={(id, data) => transport.update.mutate({ id, ...data })}
              onDelete={transport.remove.mutate}
              fields={[
                { key: 'transport_type', label: 'Tipo', type: 'select', options: [
                  { value: 'car', label: 'Carro' }, { value: 'transfer', label: 'Transfer' },
                  { value: 'train', label: 'Trem' }, { value: 'bus', label: 'Ônibus' },
                  { value: 'metro', label: 'Metrô' }, { value: 'uber', label: 'Uber/Taxi' },
                  { value: 'boat', label: 'Barco' }, { value: 'other', label: 'Outros' },
                ]},
                { key: 'start_date', label: 'Data/hora início', type: 'datetime-local' },
                { key: 'end_date', label: 'Data/hora fim', type: 'datetime-local' },
                { key: 'duration_min', label: 'Duração (se não souber o horário)', type: 'duration' },
                { key: 'pickup_location', label: 'Local de partida', type: 'location' },
                { key: 'dropoff_location', label: 'Local de chegada', type: 'location' },
                { key: 'booking_code', label: 'Reserva' },
                { key: 'contact', label: 'Contato' },
                { key: 'email', label: 'Email' },
                { key: 'cost', label: 'Custo', type: 'number' },
                { key: 'link', label: 'Link', type: 'url' },
                { key: 'notes', label: 'Observações', type: 'textarea' },
                { key: 'paid_by_key', label: 'Quem pagou?', type: 'paid_by' as any },
              ]}
              paidByOptions={paidByParticipants}
              renderItem={(item: TripTransport) => (
                <div>
                  <p className="font-medium text-sm capitalize">{item.transport_type}</p>
                  <p className="text-xs text-muted-foreground">{item.pickup_location} {item.dropoff_location && `→ ${item.dropoff_location}`}</p>
                  {item.start_date && <p className="text-xs text-muted-foreground">{dayMode ? dayLabel(item.start_date) : format(parseLocal(item.start_date), "dd/MM HH:mm")}{item.end_date && ` → ${dayMode ? dayLabel(item.end_date) : format(parseLocal(item.end_date), "dd/MM HH:mm")}`}</p>}
                  {!item.start_date && (item as any).duration_min ? <p className="text-xs text-muted-foreground">⏱️ ≈ {formatDuration((item as any).duration_min)}</p> : null}
                  {(item.cost ?? 0) > 0 && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{getTotal(item).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}</p>}
                </div>
              )}
            />

            {/* Programação/Agenda: passeios e compromissos, com prioridade e horário */}
            <TripItemBlock
              title="Programação / Agenda" sectionImage={imgAgenda} color="violet"
              tripId={tripId!} parentType="event" dayMode={dayMode}
              items={events.items} onCreate={events.create.mutate}
              onUpdate={(id, data) => events.update.mutate({ id, ...data })}
              onDelete={events.remove.mutate}
              fields={[
                { key: 'title', label: 'Título *', required: true },
                { key: 'event_date', label: 'Início (data/hora)', type: 'datetime-local' },
                { key: 'event_end', label: 'Fim (data/hora)', type: 'datetime-local' },
                { key: 'location', label: 'Local' },
                { key: 'location_link', label: 'Link do local', type: 'url' },
                { key: 'booking_code', label: 'Ingressos/reserva' },
                { key: 'contact', label: 'Contato' },
                { key: 'email', label: 'Email' },
                { key: 'cost', label: 'Custo', type: 'number' },
                { key: 'priority', label: 'Prioridade', type: 'select', options: [
                  { value: 'high', label: 'Alta' }, { value: 'medium', label: 'Média' }, { value: 'low', label: 'Baixa' },
                ]},
                { key: 'notes', label: 'Observações', type: 'textarea' },
                { key: 'paid_by_key', label: 'Quem pagou?', type: 'paid_by' as any },
              ]}
              paidByOptions={paidByParticipants}
              renderItem={(item: TripEvent) => {
                const durMin = item.event_date && item.event_end
                  ? Math.round((parseLocal(item.event_end).getTime() - parseLocal(item.event_date).getTime()) / 60000)
                  : null;
                return (
                <div className="flex items-center gap-2">
                  {item.priority === 'high' && <div className="w-2 h-2 rounded-full bg-red-500 shrink-0" />}
                  <div>
                    <p className="font-medium text-sm">{item.title}</p>
                    {item.event_date && (
                      <p className="text-xs text-muted-foreground">
                        {dayMode ? dayLabel(item.event_date) : format(parseLocal(item.event_date), "dd/MM HH:mm")}
                        {item.event_end && ` → ${dayMode ? (timeOf(item.event_end) || dayLabel(item.event_end)) : format(parseLocal(item.event_end), "HH:mm")}`}
                        {durMin != null && durMin > 0 && ` · ${formatDuration(durMin)}`}
                        {item.location && ` · ${item.location}`}
                      </p>
                    )}
                    {(item.cost ?? 0) > 0 && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{getTotal(item).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}</p>}
                  </div>
                </div>
                );
              }}
            />

            {/* Alimentação/Mercado: refeições e compras, com data e custo */}
            <TripItemBlock
              title="Alimentação / Mercado" sectionImage={imgAlimentacao} color="rose"
              tripId={tripId!} parentType="meal" dayMode={dayMode}
              items={meals.items} onCreate={meals.create.mutate}
              onUpdate={(id, data) => meals.update.mutate({ id, ...data })}
              onDelete={meals.remove.mutate}
              fields={[
                { key: 'title', label: 'Descrição *', required: true },
                { key: 'description', label: 'Detalhes', type: 'textarea' },
                { key: 'address', label: 'Endereço (restaurante/mercado)', type: 'location' },
                { key: 'meal_date', label: 'Data', type: 'date' },
                { key: 'contact', label: 'Contato' },
                { key: 'email', label: 'Email' },
                { key: 'cost', label: 'Custo', type: 'number' },
                { key: 'link', label: 'Link', type: 'url' },
                { key: 'notes', label: 'Observações', type: 'textarea' },
                { key: 'paid_by_key', label: 'Quem pagou?', type: 'paid_by' as any },
              ]}
              paidByOptions={paidByParticipants}
              renderItem={(item: TripMeal) => (
                <div>
                  <p className="font-medium text-sm">{item.title}</p>
                  {item.description && <p className="text-xs text-muted-foreground line-clamp-1">{item.description}</p>}
                  {(item as any).address && <AddressNav address={(item as any).address} className="mt-0.5" />}
                  {item.meal_date && <p className="text-xs text-muted-foreground">{dayMode ? dayLabel(item.meal_date) : format(new Date(item.meal_date), "dd/MM/yy")}</p>}
                  {(item.cost ?? 0) > 0 && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{getTotal(item).toLocaleString('pt-BR', { style: 'currency', currency: item.currency || 'BRL' })}</p>}
                </div>
              )}
            />

            {/* Lista de compras vinculada (módulo Compras) — ver o mercado aqui também */}
            {trip && (
              <TripShoppingLink
                tripId={tripId!}
                linkedSessionId={trip.shopping_session_id}
                tripTitle={trip.name}
              />
            )}

            {/* Documentação: passaporte, visto, seguro, etc., com validade e anexo */}
            <TripItemBlock
              title="Documentação" sectionImage={imgDocumentos} color="orange"
              tripId={tripId!} parentType="document"
              items={documents.items} onCreate={documents.create.mutate}
              onUpdate={(id, data) => documents.update.mutate({ id, ...data })}
              onDelete={documents.remove.mutate}
              fields={[
                { key: 'title', label: 'Título *', required: true },
                { key: 'doc_type', label: 'Tipo', type: 'select', options: [
                  { value: 'passport', label: 'Passaporte' }, { value: 'visa', label: 'Visto' },
                  { value: 'insurance', label: 'Seguro' }, { value: 'vaccine', label: 'Vacinas' },
                  { value: 'cnh', label: 'CNH' }, { value: 'rg', label: 'RG' },
                  { value: 'authorization', label: 'Autorização' }, { value: 'other', label: 'Outros' },
                ]},
                { key: 'required_for', label: 'Necessário para' },
                { key: 'status', label: 'Status', type: 'select', options: [
                  { value: 'pending', label: 'Pendente' }, { value: 'ok', label: 'OK' }, { value: 'expiring', label: 'Vencendo' },
                ]},
                { key: 'expiry_date', label: 'Validade', type: 'date' },
                { key: 'contact', label: 'Contato' },
                { key: 'email', label: 'Email' },
                { key: 'link', label: 'Link', type: 'url' },
                { key: 'file_url', label: 'Documento (PDF, Imagem)', type: 'file', accept: '.pdf,.jpg,.jpeg,.png,.webp' },
                { key: 'notes', label: 'Observações', type: 'textarea' },
              ]}
              renderItem={(item: TripDocument) => (
                <div className="flex items-center gap-2">
                  <Badge variant={item.status === 'ok' ? 'default' : item.status === 'expiring' ? 'destructive' : 'outline'} className="text-[10px]">
                    {item.status === 'ok' ? 'OK' : item.status === 'expiring' ? 'Vencendo' : 'Pendente'}
                  </Badge>
                  <div>
                    <p className="font-medium text-sm flex items-center gap-1">
                      {item.title}
                      {item.file_url && <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded">📎</span>}
                    </p>
                    {item.expiry_date && <p className="text-xs text-muted-foreground">Val: {format(new Date(item.expiry_date), "dd/MM/yy")}</p>}
                  </div>
                </div>
              )}
            />

            {/* Emergência: hospitais, farmácias, contatos — telefone e endereço de acesso rápido */}
            <TripEmergency
              items={emergency.items}
              onCreate={emergency.create.mutate}
              onUpdate={(id, data) => emergency.update.mutate({ id, ...data })}
              onDelete={emergency.remove.mutate}
            />
          </TabsContent>

          {/* ABA TIMELINE: mostra voos, hospedagens, eventos e transporte em ordem de tempo */}
          <TabsContent value="timeline" className="mt-0">
            <TripTimeline
              flights={flights.items}
              accommodations={accommodations.items}
              events={events.items}
              transport={transport.items}
              destinations={destinations.items}
              dayMode={dayMode}
              onAddAddress={(data) => events.create.mutate(data)}
            />
          </TabsContent>

          {/* ABA CHECKLIST: lista de tarefas/itens a levar ou providenciar */}
          <TabsContent value="checklist" className="mt-0">
            <TripChecklist
              tripId={tripId!}
              tripDays={trip.start_date && trip.end_date ? Math.max(1, Math.round((new Date(trip.end_date).getTime() - new Date(trip.start_date).getTime()) / 86400000) + 1) : null}
              destination={trip.main_destination || null}
              startDate={trip.start_date || null}
              endDate={trip.end_date || null}
            />
          </TabsContent>

          {/* ABA DICAS: sugestões (restaurantes, passeios) que podem ser adicionadas
              direto à viagem como refeição ou evento */}
          <TabsContent value="recommendations" className="mt-0">
            <TripRecommendations
              tripId={tripId!}
              destination={trip.main_destination || ''}
              startDate={trip.start_date}
              endDate={trip.end_date}
              onAddToTrip={(type, item) => {
                if (type === 'meal') meals.create.mutate(item);
                else if (type === 'event') events.create.mutate(item);
              }}
            />
          </TabsContent>

          {/* ABA CUSTOS: resumo de gastos vs. orçamento e divisão de contas entre pessoas */}
          <TabsContent value="costs" className="mt-0 space-y-4">
            {/* Resumo de despesas: soma tudo, compara com o orçamento e permite
                marcar itens como pagos */}
            <TripExpenseSummary
              tripId={tripId!}
              tripName={trip.name}
              userId={user?.id}
              expenses={expenses.items}
              flights={flights.items}
              accommodations={accommodations.items}
              transport={transport.items}
              events={events.items}
              meals={meals.items}
              destinations={destinations.items}
              budget={Number(trip.budget) || 0}
              currency={trip.currency || 'BRL'}
              participants={paidByParticipants}
              onCreate={expenses.create.mutate}
              onUpdate={(id, data) => expenses.update.mutate({ id, ...data })}
              onDelete={expenses.remove.mutate}
              onUpdateItemPaid={(table, id, paid) => {
                const updateMap: Record<string, any> = {
                  trip_flights: flights,
                  trip_accommodations: accommodations,
                  trip_transport: transport,
                  trip_events: events,
                  trip_meals: meals,
                  trip_destinations: destinations,
                };
                const hook = updateMap[table];
                if (hook) hook.update.mutate({ id, paid });
              }}
            />
            {/* Divisão de contas: calcula quanto cada participante deve/recebe */}
            <TripExpenseSplit
              tripId={tripId!}
              expenses={expenses.items}
              flights={flights.items}
              accommodations={accommodations.items}
              transport={transport.items}
              events={events.items}
              meals={meals.items}
              currency={trip.currency || 'BRL'}
              onUpdateExpense={(id, data) => expenses.update.mutate({ id, ...data })}
            />
          </TabsContent>
        </Tabs>
      </div>

      {/* Janela (modal) de editar viagem: nome, destino, datas, orçamento, status e notas */}
      <Dialog open={editTrip} onOpenChange={setEditTrip}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Editar Viagem</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Nome</Label><Input value={tripForm.name || ''} onChange={e => setTripForm((f: any) => ({ ...f, name: e.target.value }))} /></div>
            <div><Label>Destino</Label><Input value={tripForm.main_destination || ''} onChange={e => setTripForm((f: any) => ({ ...f, main_destination: e.target.value }))} /></div>
            {/* Com datas reais OU só por duração em dias (viagem ainda sem data) */}
            <div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 mb-2">
                {([['dates', 'Com datas'], ['days', 'Sem data (dias)']] as const).map(([m, rotulo]) => (
                  <button key={m} type="button" onClick={() => setTripForm((f: any) => ({ ...f, date_mode: m }))}
                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${(tripForm.date_mode || 'dates') === m ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>
                    {rotulo}
                  </button>
                ))}
              </div>
              {(tripForm.date_mode || 'dates') === 'days' ? (
                <div>
                  <Label>Duração (dias)</Label>
                  <Input type="number" min={1} placeholder="Ex.: 5" value={tripForm.duration_days || ''} onChange={e => setTripForm((f: any) => ({ ...f, duration_days: e.target.value }))} />
                  <p className="mt-1 text-[11px] text-muted-foreground">Sem data definida: a viagem se organiza por Dia 1, Dia 2… Quando tiver a data, troque para “Com datas” e o app converte tudo automaticamente.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Ida</Label><Input type="date" value={tripForm.start_date || ''} onChange={e => setTripForm((f: any) => ({ ...f, start_date: e.target.value }))} /></div>
                  <div><Label>Volta</Label><Input type="date" value={tripForm.end_date || ''} onChange={e => setTripForm((f: any) => ({ ...f, end_date: e.target.value }))} /></div>
                </div>
              )}
            </div>
            <div><Label>Orçamento</Label><Input type="number" value={tripForm.budget || ''} onChange={e => setTripForm((f: any) => ({ ...f, budget: Number(e.target.value) }))} /></div>
            <div>
              <Label>Status</Label>
              <Select value={tripForm.status} onValueChange={v => setTripForm((f: any) => ({ ...f, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRIP_STATUSES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Notas</Label><Textarea value={tripForm.notes || ''} onChange={e => setTripForm((f: any) => ({ ...f, notes: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTrip(false)}>Cancelar</Button>
            <Button onClick={saveTrip} className="bg-sky-500 hover:bg-sky-600">Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Compartilhar o roteiro da viagem como imagem elegante */}
      <ShareTripDialog
        open={showShare}
        onOpenChange={setShowShare}
        data={trip ? {
          name: trip.name,
          main_destination: trip.main_destination,
          start_date: trip.start_date,
          end_date: trip.end_date,
          currency: trip.currency || 'BRL',
          flights: flights.items,
          accommodations: accommodations.items,
          transport: transport.items,
          events: events.items,
          meals: meals.items,
          destinations: destinations.items,
          expenses: expenses.items,
        } : null}
      />
    </div>
  );
}
