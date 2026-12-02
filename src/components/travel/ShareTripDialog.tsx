// ============================================================================
// ShareTripDialog — COMPARTILHAR A VIAGEM COMO IMAGEM
// ----------------------------------------------------------------------------
// Gera uma imagem elegante com o roteiro organizado da viagem (trajetos, voos,
// hospedagens e compromissos em ordem de horário, por dia) e deixa compartilhar
// pelo menu do celular ou baixar. O usuário escolhe se inclui os custos — por
// padrão não inclui, para mandar só o roteiro bonito.
// ============================================================================
import { useState, useEffect, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Share2, Download, Loader2, Plane } from 'lucide-react';
import { renderTripImage, type TripShareData } from '@/lib/tripShare';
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
  const [dataUrl, setDataUrl] = useState<string>('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [generating, setGenerating] = useState(false);
  const [sharing, setSharing] = useState(false);

  const generate = useCallback(async () => {
    if (!data) return;
    setGenerating(true);
    try {
      const { blob, dataUrl } = await renderTripImage(data, { includeCosts });
      setBlob(blob);
      setDataUrl(dataUrl);
    } catch (e) {
      toast({ title: 'Erro ao gerar a imagem', description: String(e), variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  }, [data, includeCosts, toast]);

  useEffect(() => {
    if (open) generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, includeCosts, data?.name]);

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm max-h-[92vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plane className="w-5 h-5 text-indigo-500" /> Compartilhar viagem
          </DialogTitle>
          <DialogDescription>Mande o roteiro da viagem numa imagem bonita.</DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between rounded-xl border border-border p-3">
          <div>
            <p className="text-sm font-semibold">Incluir custos</p>
            <p className="text-[11px] text-muted-foreground">Desligado: mostra só o roteiro e os horários.</p>
          </div>
          <Switch checked={includeCosts} onCheckedChange={setIncludeCosts} />
        </div>

        <div className="rounded-2xl overflow-hidden border border-border bg-muted min-h-[200px] flex items-center justify-center">
          {generating || !dataUrl ? (
            <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-xs">Montando a imagem…</span>
            </div>
          ) : (
            <img src={dataUrl} alt="Prévia do roteiro" className="w-full h-auto" />
          )}
        </div>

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
