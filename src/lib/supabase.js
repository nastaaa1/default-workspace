import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const missingVariables = [
  ['VITE_SUPABASE_URL', SUPABASE_URL],
  ['VITE_SUPABASE_PUBLISHABLE_KEY', SUPABASE_PUBLISHABLE_KEY],
]
  .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
  .map(([name]) => name);

if (missingVariables.length > 0) {
  // Имена переменных без значений — чтобы не раскрывать секреты в консоли.
  throw new Error(
    `Supabase не настроен: не заданы ${missingVariables.join(', ')} в .env.local`,
  );
}

/**
 * Клиент Supabase для браузера.
 * Использует публичный (publishable/anon) ключ, доступ к данным ограничен RLS.
 */
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
