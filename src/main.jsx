// Должен загрузиться до React и до создания остальных auth-подписок:
// перехватывает PASSWORD_RECOVERY, который Supabase эмитит очень рано.
import './lib/recovery-signal.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
