// ============================================================================
// client.ts  —  CONEXÃO COM O SUPABASE
// ----------------------------------------------------------------------------
// Cria UMA única conexão ("cliente") com o Supabase, usada por todo o app para:
//   - login/cadastro (auth)
//   - ler e gravar no banco de dados
//   - subir/baixar arquivos (storage)
//   - chamar as Edge Functions
//
// Como usar em qualquer arquivo:
//   import { supabase } from "@/integrations/supabase/client";
// ============================================================================

import { createClient } from '@supabase/supabase-js'; // função oficial que cria o cliente
import type { Database } from './types';               // tipos das tabelas (gerados do banco)

// Lê as variáveis do arquivo .env (só as que começam com VITE_ chegam ao navegador).
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;                       // URL do projeto Supabase
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY; // chave pública (anon)

// Storage SEGURO para a sessão de login.
// No Safari do iPhone (navegação privada ou com bloqueio de armazenamento), o
// localStorage EXISTE mas lança exceção ao ler/gravar. Se isso estourar, o
// cadastro/login quebram. Aqui envolvemos tudo em try/catch, com um fallback em
// memória, para a autenticação nunca falhar por causa do armazenamento.
const memoryStore = new Map<string, string>();
const safeStorage = {
  getItem: (key: string): string | null => {
    try { return window.localStorage.getItem(key); }
    catch { return memoryStore.has(key) ? memoryStore.get(key)! : null; }
  },
  setItem: (key: string, value: string): void => {
    try { window.localStorage.setItem(key, value); }
    catch { memoryStore.set(key, value); }
  },
  removeItem: (key: string): void => {
    try { window.localStorage.removeItem(key); }
    catch { memoryStore.delete(key); }
  },
};

// Cria e exporta o cliente. O <Database> dá ao TypeScript o "mapa" das tabelas,
// habilitando autocompletar e checagem de erros nas consultas.
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: safeStorage,    // guarda a sessão (à prova de Safari iOS que bloqueia storage)
    persistSession: true,    // mantém a sessão salva entre visitas
    autoRefreshToken: true,  // renova o token de acesso automaticamente antes de expirar
  }
});
