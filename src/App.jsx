import { useEffect, useState } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
} from 'react-router-dom';
import { BooksProvider } from './context/BooksContext.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { isRecoveryActive } from './lib/recovery-session.js';
import BookPage from './pages/BookPage.jsx';
import ListPage from './pages/ListPage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import LoginPage from './components/LoginPage.jsx';
import RegisterPage from './components/RegisterPage.jsx';
import ResetPasswordPage from './components/ResetPasswordPage.jsx';
import AuthCallbackPage from './components/AuthCallbackPage.jsx';

// В production BASE_URL = /default-workspace/, поэтому маршруты работают
// из подпапки GitHub Pages. В dev BASE_URL = /.
const routerBasename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

const router = createBrowserRouter([
  // Callback подтверждения email вне RootLayout: активный recovery-маркер
  // не должен перехватывать переход по ссылке подтверждения.
  { path: '/auth/callback', element: <AuthCallbackPage /> },
  {
    element: <RootLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      { path: '/', element: <ProtectedRoute><ListPage /></ProtectedRoute> },
      { path: '/search', element: <ProtectedRoute><SearchPage /></ProtectedRoute> },
      { path: '/book/:id', element: <ProtectedRoute><BookPage /></ProtectedRoute> },
      { path: '*', element: <ProtectedRoute><Navigate to="/" replace /></ProtectedRoute> },
    ],
  },
], { basename: routerBasename });

/**
 * Общий layout. Автоматически переводит на /reset-password один раз на
 * каждый активный recovery-маркер текущего пользователя.
 *
 * После перехода маркер считается обработанным, поэтому обычная навигация
 * не возвращает пользователя на форму. F5 сбрасывает это состояние, и при
 * всё ещё активном маркере переход выполняется снова.
 */
function RootLayout() {
  const { userId, recoverySession } = useAuth();
  const { pathname } = useLocation();
  const [handledRecoveryKey, setHandledRecoveryKey] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // AuthContext не пересчитывает истечение TTL сам. Локальный таймер
  // перерисовывает layout в момент expiresAt, чтобы просроченный маркер
  // переставал участвовать в решении о переходе без внешнего рендера.
  useEffect(() => {
    if (!recoverySession || recoverySession.status !== 'active') return undefined;

    const delay = recoverySession.expiresAt - Date.now();
    if (delay <= 0) {
      setNow(Date.now());
      return undefined;
    }

    const timer = setTimeout(() => setNow(Date.now()), delay + 50);
    return () => clearTimeout(timer);
  }, [recoverySession]);

  const markerAlive = Boolean(recoverySession && recoverySession.expiresAt > now);
  const recoveryKey =
    markerAlive && isRecoveryActive(recoverySession, userId)
      ? `${recoverySession.userId}:${recoverySession.createdAt}`
      : null;

  const shouldRedirect =
    recoveryKey !== null &&
    handledRecoveryKey !== recoveryKey &&
    pathname !== '/reset-password';

  // Ключ фиксируется только после фактического открытия формы. Тогда
  // последующая обычная навигация не вызывает повторный переход.
  useEffect(() => {
    if (recoveryKey !== null && pathname === '/reset-password') {
      setHandledRecoveryKey(recoveryKey);
    }
  }, [recoveryKey, pathname]);

  if (shouldRedirect) {
    return <Navigate to="/reset-password" replace />;
  }

  return <Outlet />;
}

/**
 * Защищённый маршрут — показывает <LoginPage /> если не авторизован.
 */
function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BooksProvider>
        <RouterProvider router={router} />
      </BooksProvider>
    </AuthProvider>
  );
}
