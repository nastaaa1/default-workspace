/**
 * Ранняя singleton-подписка на Supabase Auth для recovery-режима.
 *
 * Supabase-js создаёт клиент и запускает initialize() при импорте supabase.js.
 * При recovery-редиректе событие PASSWORD_RECOVERY эмитится через setTimeout(0),
 * поэтому подписка внутри React useEffect может опоздать. Этот модуль
 * подписывается один раз при загрузке приложения и сохраняет active-маркер
 * синхронно, до монтирования React.
 *
 * Модуль не создаёт маркер для обычных auth-событий. Единственный источник
 * active-маркера — подтверждённое событие PASSWORD_RECOVERY.
 */

import {
  clearRecoverySession,
  readRecoverySession,
  writeRecoverySession,
} from './recovery-session.js';
import { supabase } from './supabase.js';

const recoveryListeners = new Set();

function toUserId(session) {
  const value = session?.user?.id;
  return typeof value === 'string' && value ? value : null;
}

/**
 * Уведомляет React-подписчиков. Ошибка одного подписчика не должна
 * прерывать обработку auth-события или других подписчиков.
 */
function notifyRecoveryListeners(marker) {
  for (const listener of Array.from(recoveryListeners)) {
    try {
      listener(marker);
    } catch {
      // Подписчик не должен ломать auth-обработку.
    }
  }
}

/**
 * События того же пользователя не сбрасывают действующий маркер:
 * Supabase эмитит SIGNED_IN при восстановлении сессии после F5.
 * Очистка выполняется только при известном другом userId.
 */
function clearMarkerForOtherUser(userId) {
  const current = readRecoverySession();
  if (!current || current.userId === userId) return;

  clearRecoverySession();
  notifyRecoveryListeners(null);
}

function handleAuthStateChange(event, session) {
  try {
    const userId = toUserId(session);

    switch (event) {
      case 'PASSWORD_RECOVERY': {
        if (!userId) return;

        const marker = writeRecoverySession(userId, 'active');
        notifyRecoveryListeners(marker);
        return;
      }
      case 'SIGNED_OUT': {
        clearRecoverySession();
        notifyRecoveryListeners(null);
        return;
      }
      case 'INITIAL_SESSION':
      case 'SIGNED_IN':
      case 'TOKEN_REFRESHED':
      case 'USER_UPDATED': {
        if (!userId) return;
        clearMarkerForOtherUser(userId);
        return;
      }
      default:
        return;
    }
  } catch {
    // Recovery-bookkeeping не должен прерывать dispatch auth-событий.
  }
}

/**
 * Подписывает React-слой на изменения recovery-маркера.
 * При подписке сразу передаёт текущее состояние, чтобы поздняя подписка
 * не потеряла событие, пришедшее до монтирования компонента.
 *
 * @param {(marker: ReturnType<typeof readRecoverySession>) => void} listener
 * @returns {() => void} unsubscribe
 */
export function subscribeToRecoverySignal(listener) {
  if (typeof listener !== 'function') return () => {};

  const entry = (marker) => {
    try {
      listener(marker);
    } catch {
      // Ошибка подписчика не должна ломать остальные.
    }
  };

  recoveryListeners.add(entry);

  // Replay после добавления: событие не может потеряться между чтением
  // текущего состояния и регистрацией listener.
  entry(readRecoverySession());

  let subscribed = true;
  return () => {
    if (!subscribed) return;
    subscribed = false;
    recoveryListeners.delete(entry);
  };
}

// Одна singleton-подписка на всё время жизни приложения. Не переносить
// регистрацию внутрь React-эффектов: это снова создаст окно потери события.
const {
  data: { subscription },
} = supabase.auth.onAuthStateChange(handleAuthStateChange);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    subscription.unsubscribe();
    recoveryListeners.clear();
  });
}
