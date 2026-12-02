// ============================================================================
// ShareTripDialog — COMPARTILHAR A VIAGEM COMO IMAGEM
// ----------------------------------------------------------------------------
// Gera uma imagem elegante com o roteiro organizado da viagem (trajetos, voos,
// hospedagens, transporte, agenda e alimentação em ordem de horário, por dia).
// O usuário escolhe O QUE aparece: pode ligar/desligar seções inteiras ou itens
// específicos, e decidir se inclui os custos. Compartilha pelo menu do celular
// ou baixa.
// ============================================================================
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Share2, Download, Loader2, Plane } from 'lucide-react';
import { renderTripImage, buildRoteiroItems, ROTEIRO_SECTIONS, type TripShareData } from '@/lib/tripShare';
import { shareOrDownloadImage, downloadImage } from '@/lib/coupleDateShare';
import { useToast } from '@/hooks/use-toast';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: TripShareData | null;
}

export function ShareTripDialog({ open, onOpenChange, data }: Props) {
  const { toast } = useToast();
  const [includeCosts, setIncludeCosts] = useState(false);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [dataUrl, setDataUrl] = useState<string>('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Todos os itens do roteiro (de todas as seções), para montar a lista de escolha.
  const allItems = useMemo(() => (data ? buildRoteiroItems(data) : []), [data]);
  const hiddenIds = useMemo(() => Object.keys(hidden).filter(k => hidden[k]), [hidden]);
  const hiddenKey = hiddenIds.join('|');

  // Ao trocar de viagem, volta a mostrar tudo.
  useEffect(() => { setHidden({}); }, [data?.name]);

  const generate = useCallback(async () => {
    if (!data) return;
    setGenerating(true);
    try {
      const { blob, dataUrl } = await renderTripImage(data, { includeCosts, hiddenIds });
      setBlob(blob);
      setDataUrl(dataUrl);
    } catch (e) {
      toast({ title: 'Erro ao gerar a imagem', description: String(e), variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  }, [data, includeCosts, hiddenIds, toast]);

  useEffect(() => {
    if (open) generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, includeCosts, data?.name, hiddenKey]);

  const safeName = () => (data?.name || 'viagem').replace(/[^\p{L}\p{N} ]/gu, '').trim().replace(/\s+/g, '-').toLowerCase() || 'viagem';

  const handleShare = async () => {
    if (!blob || !data) return;
    setSharing(true);
    try {
      const res = await shareOrDownloadImage(blob, `roteiro-${safeName()}.png`, data.name, `Roteiro da viagem: ${data.name} ✈️`);
      if (res === 'downloaded') toast({ title: 'Imagem baixada', description: 'Agora é só enviar para quem você quiser ✈️' });
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = async () => {
    if (!blob || !data) return;
    const res = await downloadImage(blob, `roteiro-${safeName()}.png`);
    if (res === 'downloaded') toast({ title: 'Imagem baixada ✈️' });
  };

  // Liga/desliga uma seção inteira.
  const toggleSection = (key: string, show: boolean) => {
    setHidden(h => {
      const next = { ...h };
      allItems.filter(i => i.section === key).forEach(i => { next[i.id] = !show; });
      return next;
    });
  };
  const toggleItem = (id: string, show: boolean) => setHidden(h => ({ ...h, [id]: !show }));

  // Seções que têm pelo menos um item.
  const sections = ROTEIRO_SECTIONS
    .map(s => ({ ...s, items: allItems.filter(i => i.section === s.key) }))
    .filter(s => s.items.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm max-h-[92vh] overflow-y-auto overflow-x-hidden rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plane className="w-5 h-5 text-indigo-500" /> Compartilhar viagem
          </DialogTitle>
          <DialogDescription>Mande o roteiro da viagem numa imagem bonita.</DialogDescription>
        </DialogHeader>

        {/* Toggle de custos */}
        <div className="flex items-center justify-between rounded-xl border border-border p-3">
          <div>
            <p className="text-sm font-semibold">Incluir custos</p>
            <p className="text-[11px] text-muted-foreground">Desligado: mostra só o roteiro e os horários.</p>
          </div>
          <Switch checked={includeCosts} onCheckedChange={setIncludeCosts} />
        </div>

        {/* O que aparece no roteiro */}
        {sections.length > 0 && (
          <div className="rounded-xl border border-border">
            <div className="border-b border-border px-3 py-2">
              <p className="text-sm font-semibold">O que aparece no roteiro</p>
              <p className="text-[11px] text-muted-foreground">Desligue uma seção inteira ou itens específicos.</p>
            </div>
            <div className="max-h-56 overflow-y-auto overflow-x-hidden p-2 space-y-2">
              {sections.map(sec => {
                const visibleCount = sec.items.filter(i => !hidden[i.id]).length;
                const allShown = visibleCount === sec.items.length;
                return (
                  <div key={sec.key} className="rounded-lg bg-muted/40 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold min-w-0 truncate">{sec.label} <span className="text-muted-foreground font-normal">({visibleCount}/{sec.items.length})</span></p>
                      <Switch className="shrink-0" checked={allShown} onCheckedChange={(v) => toggleSection(sec.key, v)} />
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {sec.items.map(it => (
                        <label key={it.id} className="flex w-full min-w-0 items-start gap-2 rounded-md px-1 py-1 hover:bg-background/60 cursor-pointer">
                          <Checkbox className="mt-0.5 shrink-0" checked={!hidden[it.id]} onCheckedChange={(v) => toggleItem(it.id, !!v)} />
                          <span className={`block flex-1 min-w-0 truncate text-xs ${hidden[it.id] ? 'text-muted-foreground line-through' : ''}`}>
                            {it.time !== '—' && <span className="text-indigo-500 font-medium mr-1">{it.time}</span>}{it.title}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Prévia — largura cheia e legível; role dentro da caixa para ver tudo. */}
        <div className="rounded-2xl overflow-y-auto overflow-x-hidden border border-border bg-muted min-h-[160px] max-h-[46vh]">
          {generating || !dataUrl ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-xs">Montando a imagem…</span>
            </div>
          ) : (
            <img src={dataUrl} alt="Prévia do roteiro" className="block w-full h-auto" />
          )}
        </div>
        <p className="-mt-1 text-center text-[11px] text-muted-foreground">Role a prévia para ver tudo · baixada em alta resolução.</p>

        {/* Ações */}
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={handleShare} disabled={!blob || sharing} className="rounded-xl h-11 bg-indigo-500 hover:bg-indigo-600 text-white font-bold gap-2">
            {sharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
            Compartilhar
          </Button>
          <Button onClick={handleDownload} disabled={!blob} variant="outline" className="rounded-xl h-11 gap-2">
            <Download className="w-4 h-4" /> Baixar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
