// ============================================================================
// AddressNav — endereço clicável que abre rota no Waze ou no Google Maps.
// ----------------------------------------------------------------------------
// Mostra um endereço como um link. Ao tocar, abre um menuzinho com "Waze" e
// "Google Maps". Os dois abrem a NAVEGAÇÃO já a partir de onde a pessoa está
// (o próprio app usa a localização atual como origem — não precisamos pedir
// permissão de GPS aqui).
// ============================================================================
import { MapPin, Navigation } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

// Monta o link de rota do Waze (origem = localização atual; navigate=yes já abre guiando).
export function wazeRouteUrl(address: string): string {
  return `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes`;
}

// Monta o link de rota do Google Maps (sem origem = usa "Sua localização").
export function googleMapsRouteUrl(address: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`;
}

export function AddressNav({ address, className }: { address?: string | null; className?: string }) {
  const addr = (address || '').trim();
  if (!addr) return null;

  const abrir = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex items-center gap-1 text-left text-xs text-sky-600 hover:underline dark:text-sky-400 ${className || ''}`}
          title="Abrir rota"
        >
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{addr}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" onClick={(e) => e.stopPropagation()}>
        <p className="mb-2 px-1 text-xs text-muted-foreground">Rota a partir de onde você está:</p>
        <div className="grid gap-1">
          <button
            type="button"
            onClick={() => abrir(wazeRouteUrl(addr))}
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted"
          >
            <Navigation className="w-4 h-4 text-sky-500" /> Abrir no Waze
          </button>
          <button
            type="button"
            onClick={() => abrir(googleMapsRouteUrl(addr))}
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted"
          >
            <MapPin className="w-4 h-4 text-emerald-500" /> Abrir no Google Maps
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
