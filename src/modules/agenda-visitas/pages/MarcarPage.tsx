// /marcar/:slug — página pública em que o cliente escolhe o próprio horário.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { mensagemErro, useAgendaPublica, useCancelar, useMarcar } from '../api/agendaApi';
import {
  bloqueado, cruza, dataLonga, diaCurto, diaNumero, diasDaSemana, duracaoTexto, gradeDe, hhmm, horaFim, instante,
  ITENS, juntar, labelItem, linkGoogle, linkWhatsapp, mesCurto, mesDe, nomeMes, SEMANAS, somarMeses, somarMin, TIPO_LABEL,
} from '../lib/calendario';
import type { AgendaPublica, Item, MinhaMarcacao, Tipo } from '../types';
import '../agenda.css';

type Escolha = { data: string; hora: string; tipo: Tipo; duracao: number };

const RESUMO: Record<Item, string> = { relatorio: 'relatório', gestao: 'gestão comercial', conteudo: 'conteúdo', criativo: 'criativo' };
const itensDe = (a: AgendaPublica, tipo: Tipo) => a.itens.filter((i) => ITENS.find((x) => x.id === i)!.tipo === tipo);
const limiteDe = (a: AgendaPublica, tipo: Tipo) => (tipo === 'reuniao' ? 1 : a.gravacoes_mes);
const doMes = (a: AgendaPublica, tipo: Tipo, mes: string) => a.minhas.filter((m) => m.tipo === tipo && m.mes === mes);
const valem = (l: MinhaMarcacao[]) => l.filter((m) => m.status === 'marcada' || m.status === 'realizada');

function livre(a: AgendaPublica, data: string, hora: string, duracao: number): boolean {
  const i = instante(data, hora);
  return i >= somarMin(a.agora, a.config.antecedencia_horas * 60) && !bloqueado(data, hora, a.bloqueios) && !a.ocupados.some((o) => cruza(i, duracao, o));
}
function temLivre(a: AgendaPublica, tipo: Tipo, mes: string): boolean {
  const { horas, duracao } = gradeDe(tipo, a.config);
  return SEMANAS.filter((s) => s.tipo === tipo).some((s) => diasDaSemana(mes, s.n).some((d) => horas.some((h) => livre(a, d, h, duracao))));
}

export function MarcarPage() {
  const { slug = '' } = useParams();
  const { data, error, isLoading, refetch } = useAgendaPublica(slug);

  useEffect(() => {
    const antes = document.title;
    document.title = 'Agenda Startip';
    return () => { document.title = antes; };
  }, []);

  if (data) return <Agenda key={slug} slug={slug} a={data} />;
  const invalido = (error as { status?: number } | null)?.status === 404;
  return (
    <div className="agp">
      <Topo titulo={error ? (invalido ? 'Esse link não está ativo' : 'A agenda não abriu') : 'Escolha seu horário'} />
      <div role="main" className="agp-larg agp-corpo">
        {isLoading && [1, 2, 3, 4].map((n) => <div key={n} className="agp-osso" />)}
        {error && (
          <div className="agp-vazio">
            <p>{invalido ? 'Peça o link atualizado para a equipe da Startip.' : 'Confira sua internet e tente de novo.'}</p>
            {!invalido && <button className="agp-btn agp-forte" style={{ marginTop: 16 }} onClick={() => refetch()}>Tentar de novo</button>}
          </div>
        )}
      </div>
    </div>
  );
}

// role="main" em vez de <main>: o index.css reduz os títulos de `main h2` no sistema interno.
function Topo({ titulo, cliente, texto }: { titulo: string; cliente?: string; texto?: string }) {
  return (
    <header className="agp-topo">
      <div className="agp-larg">
        <div className="agp-marca">
          <img src={`${import.meta.env.BASE_URL}logo-startip-wordmark.png`} alt="Startip Agência de Marketing" width={900} height={300} />
          {cliente && <span>{cliente}</span>}
        </div>
        <div>
          <h1>{titulo}</h1>
          {texto && <p>{texto}</p>}
        </div>
      </div>
    </header>
  );
}

function Agenda({ slug, a }: { slug: string; a: AgendaPublica }) {
  const meses = useMemo(() => { const m = mesDe(a.agora.slice(0, 10)); return [m, somarMeses(m, 1)]; }, [a.agora]);
  const tipos = (['reuniao', 'gravacao'] as Tipo[]).filter((t) => itensDe(a, t).length > 0);
  const falta = (t: Tipo, m: string) => valem(doMes(a, t, m)).length < limiteDe(a, t);

  // Abre onde o cliente ainda tem o que marcar.
  const [inicio] = useState(() => {
    for (const m of meses) for (const t of tipos) if (falta(t, m) && temLivre(a, t, m)) return { mes: m, tipo: t };
    return { mes: meses[1], tipo: tipos[0] };
  });
  const [mes, setMes] = useState(inicio.mes);
  const [tipo, setTipo] = useState<Tipo>(inicio.tipo);
  const [trocar, setTrocar] = useState<MinhaMarcacao | null>(null);
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [pronto, setPronto] = useState<{ m: MinhaMarcacao; email: string } | null>(null);
  const [cancelando, setCancelando] = useState<MinhaMarcacao | null>(null);

  const minhas = doMes(a, tipo, mes);
  const quadro = trocar !== null || falta(tipo, mes);
  const faltou = minhas.some((m) => m.status === 'faltou') && falta(tipo, mes);

  function irPara(t: Tipo, m: string) { setTipo(t); setMes(m); setTrocar(null); }

  if (tipos.length === 0) {
    return (
      <div className="agp">
        <Topo titulo="Agenda Startip" cliente={a.cliente.nome} />
        <div role="main" className="agp-larg agp-corpo"><div className="agp-vazio"><h2>Nada para marcar por aqui</h2><p>Se precisar de um horário, chame a Startip no WhatsApp.</p></div></div>
        <Zap a={a} />
      </div>
    );
  }

  return (
    <div className="agp">
      <Topo titulo={trocar ? 'Escolha o novo horário' : 'Escolha seu horário'} cliente={a.cliente.nome} texto="Toque em um post-it verde para marcar com a Startip." />
      <div role="main" className="agp-larg agp-corpo">
        <div className="agp-tarefas">
          {tipos.map((t) => {
            const m = valem(doMes(a, t, mes));
            const n = limiteDe(a, t);
            return (
              <button key={t} className="agp-tarefa" aria-pressed={t === tipo} onClick={() => irPara(t, mes)}>
                <strong>{TIPO_LABEL[t]}</strong>
                <span>{juntar(itensDe(a, t).map((i) => RESUMO[i]))}, {t === 'reuniao' ? `1h a ${duracaoTexto(gradeDe(t, a.config).duracao)}` : `até ${duracaoTexto(gradeDe(t, a.config).duracao)}`}</span>
                <em>{m.length === 0 ? (temLivre(a, t, mes) ? 'Falta marcar' : 'Sem horários neste mês') : m.length < n ? `${m.length} de ${n} marcadas` : m.length === 1 ? `${diaCurto(m[0].data)}, ${diaNumero(m[0].data)} ${mesCurto(m[0].data)} às ${hhmm(m[0].hora)}` : `${m.length} marcadas`}</em>
              </button>
            );
          })}
        </div>

        <div className="agp-barra">
          <div className="agp-meses" role="group" aria-label="Mês">
            {meses.map((m) => <button key={m} aria-pressed={m === mes} onClick={() => irPara(tipo, m)}>{nomeMes(m)}</button>)}
          </div>
          {quadro && (
            <div className="agp-legenda">
              <span><i className="ag-cor-livre" />Disponível</span>
              <span><i className="ag-cor-ocupado" />Indisponível</span>
            </div>
          )}
        </div>

        {trocar && (
          <div className="agp-marcado">
            <p>Trocando o horário de <b>{dataLonga(trocar.data)}, às {hhmm(trocar.hora)}</b>. Ele continua seu até você confirmar outro.</p>
            <div className="agp-acoes"><button className="agp-btn" onClick={() => setTrocar(null)}>Manter como está</button></div>
          </div>
        )}
        {!trocar && valem(minhas).map((m) => (
          <Marcado key={m.id} a={a} m={m} onTrocar={() => { setTrocar(m); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onCancelar={() => setCancelando(m)} />
        ))}
        {faltou && !trocar && (
          <p className="agp-aviso">Você não compareceu ao último horário. Escolha um dos que ainda estão disponíveis na agenda da Startip.</p>
        )}

        {quadro && <Quadro a={a} tipo={tipo} mes={mes} onEscolher={setEscolha} onProximo={mes === meses[0] ? () => irPara(tipo, meses[1]) : undefined} />}
      </div>

      <Zap a={a} />
      {escolha && (
        <Confirmar
          slug={slug} a={a} e={escolha} trocar={trocar} onFechar={() => setEscolha(null)}
          onPronto={(m, email) => { setEscolha(null); setTrocar(null); setPronto({ m, email }); }}
        />
      )}
      {pronto && <Confirmado a={a} m={pronto.m} email={pronto.email} onFechar={() => { setPronto(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {cancelando && <Cancelar slug={slug} m={cancelando} onFechar={() => setCancelando(null)} />}
    </div>
  );
}

function Quadro({ a, tipo, mes, onEscolher, onProximo }: { a: AgendaPublica; tipo: Tipo; mes: string; onEscolher: (e: Escolha) => void; onProximo?: () => void }) {
  const { horas, duracao } = gradeDe(tipo, a.config);
  const hoje = a.agora.slice(0, 10);
  const semanas = SEMANAS.filter((s) => s.tipo === tipo)
    .map((s) => ({ n: s.n, dias: diasDaSemana(mes, s.n).filter((d) => d >= hoje) }))
    .filter((s) => s.dias.length > 0);
  const cheio = !temLivre(a, tipo, mes);

  return (
    <>
      {cheio && (
        <div className="agp-vazio">
          <h2>{semanas.length ? 'Os horários deste mês acabaram' : 'As datas deste mês já passaram'}</h2>
          <p>Chame a Startip no WhatsApp para um horário personalizado{onProximo ? ' ou veja o próximo mês' : ''}.</p>
          {onProximo && <button className="agp-btn agp-forte" style={{ marginTop: 16 }} onClick={onProximo}>Ver próximo mês</button>}
        </div>
      )}
      {semanas.map(({ n, dias }) => (
        <section key={n} className="agp-semana">
          <h2>{diaNumero(dias[0])}{dias.length > 1 ? ` a ${diaNumero(dias[dias.length - 1])}` : ''} de {nomeMes(`${dias[dias.length - 1].slice(0, 7)}-01`).toLowerCase()}</h2>
          <div className="agp-dias">
            {dias.map((d) => (
              <div key={d} className="agp-dia">
                <header><small>{diaCurto(d)}</small><strong>{diaNumero(d)}</strong></header>
                <div className="agp-notas">
                  {horas.map((h) => {
                    const minha = a.minhas.some((m) => m.data === d && hhmm(m.hora) === h && m.status !== 'faltou');
                    if (minha) return <div key={h} className="ag-nota ag-meu"><b>{h}</b><span>Seu horário</span></div>;
                    return livre(a, d, h, duracao)
                      ? (
                        <button key={h} className="ag-nota" onClick={() => onEscolher({ data: d, hora: h, tipo, duracao })} aria-label={`Marcar ${dataLonga(d)}, às ${h}`}>
                          <b>{h}</b><span>Disponível</span>
                        </button>
                      )
                      : <div key={h} className="ag-nota ag-ocupado ag-riscado"><b>{h}</b><span>Indisponível</span></div>;
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Marcado({ a, m, onTrocar, onCancelar }: { a: AgendaPublica; m: MinhaMarcacao; onTrocar: () => void; onCancelar: () => void }) {
  const ini = instante(m.data, m.hora);
  const passou = m.status === 'realizada' || ini <= a.agora;
  const daTempo = ini >= somarMin(a.agora, a.config.antecedencia_horas * 60);
  return (
    <section className="agp-marcado">
      <div>
        <h2>{dataLonga(m.data)}, às {hhmm(m.hora)}</h2>
        <p style={{ marginTop: 6 }}>{m.itens.map(labelItem).join(' + ')}</p>
        {!passou && (
          <p>
            {m.modalidade === 'online' ? <b>Online</b> : m.modalidade === 'presencial' ? <b>Presencial</b> : m.tipo === 'reuniao' ? 'A Startip vai confirmar se será online ou presencial.' : null}
            {m.local && (/^https?:\/\//.test(m.local) ? <> · <a href={m.local} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Entrar na chamada</a></> : <> · {m.local}</>)}
          </p>
        )}
        {!passou && !daTempo && <p>Faltam menos de {a.config.antecedencia_horas} horas. Para mudar, chame a Startip no WhatsApp.</p>}
        {m.status === 'realizada' && <p><b>Concluído</b></p>}
      </div>
      {!passou && (
        <div className="agp-acoes">
          <a className="agp-btn" href={linkGoogle(m)} target="_blank" rel="noreferrer">Adicionar ao Google Agenda</a>
          {daTempo && <button className="agp-btn" onClick={onTrocar}>Remarcar</button>}
          {daTempo && <button className="agp-btn agp-perigo" onClick={onCancelar}>Cancelar</button>}
        </div>
      )}
    </section>
  );
}

function Folha({ onFechar, titulo, children }: { onFechar: () => void; titulo: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, []);
  return (
    <dialog ref={ref} className="agp-folha" aria-label={titulo} onCancel={(e) => { e.preventDefault(); onFechar(); }} onClick={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      {children}
    </dialog>
  );
}

const regra = (h: number) => `Se não conseguir comparecer, avise com no mínimo ${h} horas de antecedência. Sem o aviso, a remarcação segue os horários disponíveis na agenda da Startip.`;

function Confirmar({ slug, a, e, trocar, onFechar, onPronto }: {
  slug: string; a: AgendaPublica; e: Escolha; trocar: MinhaMarcacao | null; onFechar: () => void; onPronto: (m: MinhaMarcacao, email: string) => void;
}) {
  const possiveis = itensDe(a, e.tipo);
  const [itens, setItens] = useState<Item[]>(trocar ? trocar.itens : possiveis);
  const [nome, setNome] = useState(() => { try { return localStorage.getItem('agenda:nome') ?? ''; } catch { return ''; } });
  const [email, setEmail] = useState(a.email ?? '');
  const marcar = useMarcar(slug);

  function enviar() {
    if (marcar.isPending || itens.length === 0) return;
    try { localStorage.setItem('agenda:nome', nome.trim()); } catch { /* navegação privada */ }
    marcar.mutate(
      { data: e.data, hora: e.hora, itens, contato: nome.trim(), email: email.trim(), trocar: trocar?.id ?? null },
      { onSuccess: (d) => { const m = d.minhas.find((x) => x.data === e.data && hhmm(x.hora) === e.hora); if (m) onPronto(m, email.trim()); else onFechar(); } },
    );
  }

  return (
    <Folha onFechar={onFechar} titulo="Confirmar horário">
      <form onSubmit={(ev) => { ev.preventDefault(); enviar(); }}>
        <div>
          <h2>{dataLonga(e.data)}, às {e.hora}</h2>
          <p style={{ marginTop: 6 }}>{TIPO_LABEL[e.tipo]}, até as {horaFim(e.hora, e.duracao)}</p>
        </div>
        {e.tipo === 'gravacao' && possiveis.length > 1 && (
          <fieldset className="agp-opcoes">
            <legend>O que vamos gravar?</legend>
            {possiveis.map((i) => (
              <label key={i}>
                <input type="checkbox" checked={itens.includes(i)} onChange={(ev) => setItens(ev.target.checked ? possiveis.filter((x) => x === i || itens.includes(x)) : itens.filter((x) => x !== i))} />
                {i === 'conteudo' ? 'Conteúdo para o perfil' : 'Criativo para anúncio'}
              </label>
            ))}
          </fieldset>
        )}
        <label className="agp-campo">Seu nome
          <input value={nome} onChange={(ev) => setNome(ev.target.value)} autoComplete="name" required maxLength={80} />
        </label>
        {a.google_ativo && <label className="agp-campo">E-mail do Google (opcional)
          <input type="email" inputMode="email" value={email} onChange={(ev) => setEmail(ev.target.value)} autoComplete="email" maxLength={160} />
          <small>O horário entra na sua agenda do Google.</small>
        </label>}
        <p className="agp-regra">{regra(a.config.antecedencia_horas)}</p>
        {marcar.isError && <p role="alert" className="agp-aviso">{mensagemErro(marcar.error)}</p>}
        <div className="agp-rodape">
          <button type="button" className="agp-btn" onClick={onFechar}>Voltar</button>
          <button className="agp-btn agp-forte" disabled={marcar.isPending || itens.length === 0}>{marcar.isPending ? 'Confirmando…' : 'Confirmar horário'}</button>
        </div>
      </form>
    </Folha>
  );
}

function Confirmado({ a, m, email, onFechar }: { a: AgendaPublica; m: MinhaMarcacao; email: string; onFechar: () => void }) {
  return (
    <Folha onFechar={onFechar} titulo="Horário confirmado">
      <div>
        <h2>Seu horário foi confirmado</h2>
        <div className="ag-nota ag-meu" role="status"><b>{hhmm(m.hora)}</b><span>{dataLonga(m.data)}</span><span>{m.itens.map(labelItem).join(' + ')}</span></div>
        {m.tipo === 'reuniao' && !m.modalidade && <p>A Startip vai confirmar se a reunião será online ou presencial.</p>}
        <p className="agp-regra">{regra(a.config.antecedencia_horas)}</p>
        {a.google_ativo && email && <p>O convite do Google Agenda vai para {email}.</p>}
        <a className="agp-btn" href={linkGoogle(m)} target="_blank" rel="noreferrer">Adicionar ao Google Agenda</a>
        <button className="agp-btn agp-forte" onClick={onFechar}>Entendi</button>
      </div>
    </Folha>
  );
}

function Cancelar({ slug, m, onFechar }: { slug: string; m: MinhaMarcacao; onFechar: () => void }) {
  const cancelar = useCancelar(slug);
  return (
    <Folha onFechar={onFechar} titulo="Cancelar horário">
      <div>
        <h2>Cancelar este horário?</h2>
        <p>{dataLonga(m.data)}, às {hhmm(m.hora)}. Ele volta a ficar disponível para outros clientes.</p>
        {cancelar.isError && <p role="alert" className="agp-aviso">{mensagemErro(cancelar.error)}</p>}
        <div className="agp-rodape">
          <button className="agp-btn agp-perigo" disabled={cancelar.isPending} onClick={() => cancelar.mutate(m.id, { onSuccess: onFechar })}>{cancelar.isPending ? 'Cancelando…' : 'Cancelar horário'}</button>
          <button className="agp-btn agp-forte" onClick={onFechar}>Manter</button>
        </div>
      </div>
    </Folha>
  );
}

// O texto do botão recolhe ao rolar para não cobrir os post-its no celular e volta no fim da página.
function Zap({ a }: { a: AgendaPublica }) {
  const [aberto, setAberto] = useState(true);
  useEffect(() => {
    const on = () => setAberto(window.scrollY < 24 || window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 60);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!a.config.whatsapp_contato) return null;
  return (
    <div className="agp-zap">
      <a
        href={linkWhatsapp(a.config.whatsapp_contato, `Olá! Sou da ${a.cliente.nome} e preciso de um horário personalizado na agenda.`)}
        target="_blank" rel="noreferrer" aria-label="Precisa de um horário personalizado? Envie uma mensagem para a Startip no WhatsApp"
      >
        {aberto && <span><b>Precisa de um horário personalizado?</b>Envie uma mensagem para a Startip</span>}
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.600 0-3.100-.4-4.400-1.200l-.3-.2-3 .8.8-2.900-.2-.3A8.200 8.200 0 1 1 12 20.200Zm4.500-6.100c-.2-.1-1.500-.7-1.700-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.2-.3.2-.5.1-1.500-.7-2.500-1.300-3.500-3-.3-.5.300-.4.700-1.400.1-.2 0-.3 0-.4l-.8-1.800c-.2-.5-.4-.4-.5-.4h-.5c-.2 0-.4.1-.6.3-.7.700-1 1.500-.9 2.400.1 1.200.8 2.300 1 2.500.1.200 1.700 2.700 4.200 3.700 1.600.700 2.200.700 3 .600.500-.1 1.500-.6 1.700-1.200.2-.6.2-1.100.2-1.200-.1-.1-.3-.2-.5-.3Z" /></svg>
      </a>
    </div>
  );
}
