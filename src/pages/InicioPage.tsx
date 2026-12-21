import { Link } from 'react-router-dom';
import { useAuth } from '@/shared/auth/AuthProvider';
import { podeAcessarModulo } from '@/shared/auth/permissions';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { PainelDoDia } from '@/pages/inicio/PainelDoDia';

interface ModuloCard {
  numero: string;
  label: string;
  icone: string;
  to: string;
  modulo: string;
  desc: string;
}

const OPERACIONAL: ModuloCard[] = [
  { numero: '01', label: 'Gestão de Clientes', icone: 'clientes', to: '/clientes',           modulo: 'clientes', desc: 'Cadastro, materiais e workspace de cada cliente.' },
  { numero: '02', label: 'Gestor de Tráfego',  icone: 'target', to: '/trafego',            modulo: 'diretoria', desc: 'Contas de anúncio, campanhas e resultados.' },
  { numero: '16', label: 'Painel do Gestor',   icone: 'bar-chart', to: '/painel-gestor',      modulo: 'diretoria', desc: 'Visão consolidada de performance por gestor.' },
  { numero: '04', label: 'Designer',           icone: 'palette', to: '/designer',           modulo: 'conteudo', desc: 'Fila de artes e vídeos com prioridade.' },
  { numero: '05', label: 'Demandas',           icone: 'demandas', to: '/demandas',           modulo: 'demandas', desc: 'Tarefas da equipe por setor e responsável.' },
  { numero: '07', label: 'Financeiro',         icone: 'financeiro', to: '/financeiro',         modulo: 'financeiro', desc: 'MRR, despesas, contas a pagar e saldo.' },
  { numero: '08', label: 'Otimizações',        icone: 'trending-up', to: '/otimizacoes',        modulo: 'otimizacoes', desc: 'Registro das otimizações feitas nas contas.' },
  { numero: '10', label: 'Painel TV',          icone: 'tv', to: '/painel-tv',          modulo: 'painel-tv', desc: 'Indicadores da agência para a TV do escritório.' },
  { numero: '11', label: 'Ideias/Anotações',   icone: 'lightbulb', to: '/ideias',            modulo: 'ideias', desc: 'Anotações e ideias soltas da equipe.' },
  { numero: '12', label: 'Gestão de Conteúdo', icone: 'calendar', to: '/gestao-conteudo',   modulo: 'gestao-conteudo', desc: 'Calendário editorial, pautas e aprovação.' },
  { numero: '14', label: 'CS Clientes',        icone: 'star', to: '/cs-clientes',        modulo: 'cs-clientes', desc: 'Saúde dos clientes e acompanhamento de CS.' },
];

const GERENCIAL: ModuloCard[] = [
  { numero: '15', label: 'Contratos',         icone: 'contratos', to: '/contratos',          modulo: 'contratos', desc: 'Contratos ativos, vigência e renovação.' },
];

function GridSecao({ titulo, itens, profile }: { titulo: string; itens: ModuloCard[]; profile: Parameters<typeof podeAcessarModulo>[0] }) {
  const visiveis = itens.filter((m) => podeAcessarModulo(profile, m.modulo));
  if (visiveis.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 text-[17px] font-semibold text-slate-100">{titulo}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {visiveis.map((m) => (
          <Link
            key={m.to}
            to={m.to}
            className="glass group flex items-center gap-3.5 p-4 transition-colors hover:border-brand-400"
          >
            <span className="chip-icone icone-area h-10 w-10 bg-brand-500/10">
              <GlassIcon name={m.icone} tone="brand" className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-slate-100">{m.label}</div>
              <div className="mt-0.5 line-clamp-2 text-xs text-slate-400">{m.desc}</div>
            </div>
            <span className="text-slate-400 transition-transform group-hover:translate-x-0.5" aria-hidden>→</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

// Uma frase por dia (muda à meia-noite, igual para toda a equipe). Ao acabar a lista, recomeça.
const FRASES = [
  'Constância vence talento quando o talento não aparece todo dia.',
  'Cliente bem atendido hoje é indicação amanhã.',
  'Faça o simples bem feito, todos os dias.',
  'Resultado é consequência de processo, não de sorte.',
  'Um criativo bom é o que o cliente consegue entender em três segundos.',
  'Quem mede melhora. Quem registra aprende.',
  'Foco no que move o ponteiro: o que o cliente vai sentir no caixa?',
  'Prazo combinado é promessa feita. Cumpra.',
  'Pequenas entregas todos os dias constroem grandes contas.',
  'Antes de correr, confirme se é a direção certa.',
  'Todo grande case começou com um primeiro teste.',
  'Organização de hoje é a calma de amanhã.',
  'Pergunte ao cliente o que ele precisa, não o que você quer vender.',
  'Um não de hoje pode virar um sim se você voltar com valor.',
  'Boa ideia sem execução é só conversa.',
  'Comunique cedo: problema avisado a tempo vira solução.',
  'O detalhe que ninguém pediu é o que ele nunca esquece.',
  'Errar rápido e corrigir rápido vale mais que acertar devagar.',
  'Seu padrão de qualidade é o que você entrega quando ninguém está olhando.',
  'Dados mostram o caminho; criatividade escolhe como percorrê-lo.',
  'Ajude o time a brilhar e o resultado aparece.',
  'Cada demanda concluída libera espaço para a próxima ideia.',
  'Não existe tráfego bom para uma oferta fraca. Comece pela oferta.',
  'Escute mais, ajuste melhor.',
  'Hoje é um bom dia para resolver aquilo que vem sendo adiado.',
  'Energia se contagia: chegue com a que você quer encontrar.',
  'Quem entende o negócio do cliente entrega mais do que o briefing pede.',
  'Descanso também é parte da produtividade.',
  'Clareza no pedido economiza retrabalho no fim.',
  'Resultado de longo prazo é feito de dias comuns bem executados.',
  'Celebre a vitória pequena: ela sustenta a grande.',
  'Seja o profissional que o cliente faz questão de manter.',
  'Teste, aprenda, escale. Nessa ordem.',
  'Quando travar, divida em passos menores e comece pelo primeiro.',
  'Conteúdo bom ensina, emociona ou resolve. O melhor faz os três.',
  'Foco é dizer não para o que não leva ao objetivo.',
  'Confiança se constrói entregando o que foi dito.',
  'O melhor momento para melhorar um processo é logo depois de terminá-lo.',
  'Transforme crítica em ajuste e ajuste em diferencial.',
  'Atenção ao cliente começa na primeira resposta.',
  'Cada post, cada campanha, cada reunião: faça valer.',
  'Quem planeja a semana não corre atrás do dia.',
  'Criatividade gosta de limite: use o briefing a seu favor.',
  'Pessoas compram por confiança e voltam por experiência.',
  'Seja gentil com o time e exigente com o resultado.',
  'Entregar antes do prazo não é pressa, é planejamento.',
  'Mais uma conta no azul é mais um sonho de cliente funcionando.',
  'Bom trabalho aparece no resultado e no relacionamento.',
  'O que você aprende hoje vira vantagem no próximo projeto.',
  'Grandes mudanças começam com a decisão de testar algo diferente.',
  'Valorize o processo: é ele que se repete quando a inspiração falta.',
  'Quem cuida do cliente cuida do próprio futuro.',
  'Um dia produtivo começa com a primeira tarefa concluída.',
  'Faça perguntas melhores e as respostas ficam mais fáceis.',
  'Persistência é continuar quando o resultado ainda não apareceu.',
  'A agência cresce na soma de cada boa entrega individual.',
  'Respire, priorize, execute.',
  'Cada ajuste de campanha é uma chance de aprender com dinheiro real.',
  'Humildade para aprender, coragem para propor.',
  'Seu melhor trabalho é aquele que o cliente mostra para os amigos.',
  'Hoje é dia de fazer o time e o cliente sorrirem.',
  'Transparência com o cliente é a base de uma relação longa.',
  'Quem dá o próximo passo já está na frente de quem só planeja.',
  'Boas rotinas libertam a cabeça para as boas ideias.',
  'Resultado bonito no relatório nasce de execução bonita no dia a dia.',
  'Comece pelo que mais assusta: o resto fica leve.',
  'A qualidade que você entrega vira a reputação da Startip.',
  'Quando o dia apertar, lembre por que você escolheu este trabalho.',
  'Evolução é ser um pouco melhor que ontem, repetidamente.',
  'Ideias valem mais quando compartilhadas com o time.',
  'Entenda o problema inteiro antes de propor a solução.',
  'Cada cliente é uma história que você ajuda a contar melhor.',
  'Agir com consistência é a forma mais barata de crescer.',
  'Boa semana é feita de bons dias, e bom dia começa agora.',
  'Seja referência no que você faz e as oportunidades vêm até você.',
  'Quem trata prazo com respeito trata cliente com respeito.',
  'Não espere o momento perfeito: faça o melhor com o que tem hoje.',
  'A atenção aos números e o carinho com as pessoas andam juntos.',
  'Cada tarefa fechada é espaço aberto para criar.',
  'Seja o motivo de o cliente confiar na agência.',
  'Trabalho em equipe é transformar vários pedaços em uma entrega só.',
  'Inspire com o exemplo: padrão alto começa em você.',
  'O hoje é a única parte do mês que você pode mudar agora.',
  'Mantenha a curiosidade: o mercado muda e você também pode.',
  'Quem entrega com cuidado raramente precisa refazer.',
  'Vender é ajudar alguém a tomar uma boa decisão.',
  'Uma boa conversa com o cliente vale mais que dez relatórios.',
  'Comece o dia pelo que é importante, não só pelo que é urgente.',
  'Pense no cliente final: é para ele que tudo isso existe.',
  'Quem trabalha com propósito cansa menos e rende mais.',
  'Qualidade é repetir o que deu certo e ajustar o que não deu.',
  'Fechar o dia com a lista em dia é um presente para amanhã.',
  'Seu esforço de hoje aparece no resultado dos próximos meses.',
  'Sorria, responda com calma e resolva com atenção.',
  'Boas campanhas começam em boas perguntas.',
  'Confie no processo e melhore um pouco a cada ciclo.',
  'Vamos fazer deste um dia que valha a pena.',
];
function fraseDoDia(): string {
  const d = new Date();
  const dias = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return FRASES[dias % FRASES.length];
}

export function InicioPage() {
  const { profile } = useAuth();
  const nome = profile?.nome?.split(' ')[0] ?? 'equipe';
  const hoje = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 pb-8">
      <header className="inicio-hero flex flex-col items-center gap-3 pt-4 text-center">
        <span className="inicio-data rounded-full border border-brand-500/30 bg-brand-500/10 px-3 py-1 text-xs font-semibold capitalize text-brand-300">
          {hoje}
        </span>
        <h1 className="text-[40px] font-bold leading-tight tracking-[-0.035em] text-slate-100 sm:text-5xl">
          Olá, <span className="text-brand-400">{nome}</span>.
        </h1>
        <p className="max-w-xl text-[15px] leading-relaxed text-slate-400">
          Toda a operação da Startip num só lugar: atendimento, mídia, produção, financeiro e diretoria.
          Escolha uma área para começar.
        </p>
        <p className="inicio-frase max-w-xl text-[15px] font-medium italic leading-relaxed text-slate-300">
          “{fraseDoDia()}”
        </p>
      </header>

      <PainelDoDia />

      <GridSecao titulo="Operacional" itens={OPERACIONAL} profile={profile} />
      <GridSecao titulo="Gerencial" itens={GERENCIAL} profile={profile} />
    </div>
  );
}
