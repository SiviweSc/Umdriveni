'use client';
import { unlockAudio } from '@/lib/ringtone';
import { useEffect, createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Toast = { id: number; text: string; bad: boolean };
const Ctx = createContext<(text: string, bad?: boolean) => void>(() => {});

/** Small messages at the bottom of the screen, like the classic app's toast(). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => { unlockAudio(); }, []); // phones only play the trip ringtone after one tap
  const show = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, text, bad }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), bad ? 5200 : 3200);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => <div key={t.id} className={`toast show ${t.bad ? 'bad' : ''}`}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
