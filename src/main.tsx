import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import PracticeBuddyApp from '@/components/practice/PracticeBuddyApp';
import { Toaster } from '@/components/ui/sonner';
import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Practice Buddy could not find its application root.');
}

createRoot(root).render(
  <StrictMode>
    <PracticeBuddyApp />
    <Toaster position="top-center" richColors closeButton offset={16} />
  </StrictMode>
);
