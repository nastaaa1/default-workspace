import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { BooksProvider } from './context/BooksContext.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import BookPage from './pages/BookPage.jsx';
import ListPage from './pages/ListPage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import LoginPage from './components/LoginPage.jsx';

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <ProtectedRoute><ListPage /></ProtectedRoute> },
  { path: '/search', element: <ProtectedRoute><SearchPage /></ProtectedRoute> },
  { path: '/book/:id', element: <ProtectedRoute><BookPage /></ProtectedRoute> },
  { path: '*', element: <ProtectedRoute><Navigate to="/" replace /></ProtectedRoute> },
]);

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
