import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/shared/auth/AuthProvider';
import { toast } from '@/shared/ui/Toast';
import { useAvisosIdeias } from './useAvisosIdeias';

/** Montado na casca do app: avisa quando chega ideia nova na fila de quem está logado. */
export function AvisoIdeias() {
  const aviso = useAvisosIdeias();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const total = aviso?.total ?? 0;
  const texto = aviso?.texto ?? '';

  useEffect(() => {
    if (!profile) return;
    const chave = `startip-aviso-ideias-${profile.id}`;
    let anterior = 0;
    try { anterior = Number(localStorage.getItem(chave)) || 0; } catch { /* sem armazenamento */ }
    try { localStorage.setItem(chave, String(total)); } catch { /* sem armazenamento */ }
    if (total <= anterior) return;
    toast(texto, 'info');
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification('Linha editorial', { body: texto, tag: 'startip-ideias' });
        n.onclick = () => { window.focus(); navigate('/gestao-conteudo?aba=ideias'); n.close(); };
      } catch { /* navegador sem suporte */ }
    }
  }, [profile, total, texto, navigate]);

  return null;
}
