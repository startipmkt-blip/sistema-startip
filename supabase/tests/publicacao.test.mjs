// Testa as regras de publicação (migration 0101) em Postgres real (PGlite). Uso igual ao alertas.test.mjs.
// Não toca no banco de produção.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const aqui = dirname(fileURLToPath(import.meta.url));
const url = process.env.PGLITE_DIR
  ? pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href
  : '@electric-sql/pglite';
const { PGlite } = await import(url);
const db = new PGlite();
const ler = (n) => readFileSync(join(aqui, '../migrations', n), 'utf8');

await db.exec(`
  create role authenticated;
  create role anon;
  create schema auth;
  create function auth.uid() returns uuid language sql as
    $$ select case when current_setting('t.quem', true) in ('equipe','cliente')
                   then '00000000-0000-0000-0000-000000000001'::uuid end $$;
  create function public.is_equipe() returns boolean language sql as
    $$ select coalesce(current_setting('t.quem', true) = 'equipe', false) $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (bucket_id text);
  alter table storage.objects enable row level security;
  create table public.clientes (id uuid primary key default gen_random_uuid(), nome text);
  create table public.conteudo_aprovacao (id uuid primary key default gen_random_uuid(),
    cliente_id uuid, formato text not null default 'estatico', status text not null default 'pendente',
    etapa text not null default 'em_edicao', visivel_cliente boolean not null default true,
    categoria text not null default 'organico', dia_postagem date, link_drive text,
    justificativa text default '', enviado_em timestamptz, decidido_em timestamptz,
    refeito boolean not null default false);
  create table public.conteudo_aprovacao_votos (post_id uuid);
`);
// gatilho de etapa que já existe em produção
const m48 = ler('0048_gestao_conteudo.sql');
await db.exec(m48.slice(m48.indexOf('create or replace function public.conteudo_aprovacao_sync_etapa')));
await db.exec(ler('0101_publicacao_instagram.sql'));
await db.exec(ler('0102_preparo_midia.sql'));
await db.exec(ler('0104_agendar_sem_aprovacao.sql'));

let falhas = 0;
const ok = (c, n) => { console.log(`${c ? '  PASS' : '  FAIL'}  ${n}`); if (!c) falhas += 1; };
const q = async (s, p = []) => (await db.query(s, p)).rows;
const como = (quem) => db.exec(`set t.quem = '${quem}'`);
const ler1 = async (id) => (await q('select * from public.conteudo_aprovacao where id=$1', [id]))[0];
const mudar = async (id, set, p = []) => {
  await q(`update public.conteudo_aprovacao set ${set} where id=$1`, [id, ...p]);
  return ler1(id);
};

const [{ id: ligado }] = await q(`insert into public.clientes (nome) values ('Ligado') returning id`);
const [{ id: desligado }] = await q(`insert into public.clientes (nome) values ('Desligado') returning id`);
await como('equipe');
await q('update public.clientes set publicar_instagram = true where id=$1', [ligado]);

async function novo({ cliente = ligado, formato = 'estatico', dia = '2099-01-10', hora = '10:00', legenda = 'Oi' } = {}) {
  await como('equipe');
  const [{ id }] = await q(
    `insert into public.conteudo_aprovacao (cliente_id, formato, dia_postagem, hora_postagem, legenda, link_drive)
     values ($1,$2,$3,$4,$5,'https://drive.google.com/file/d/abcdefghijk/view') returning id`,
    [cliente, formato, dia, hora, legenda]);
  return id;
}
const aprovarCliente = async (id, quem = 'servidor') => { await como(quem); return mudar(id, `status='aprovado'`); };

console.log('\nAprovação');
let id = await novo();
let p = await ler1(id);
ok(p.publicacao_status === null, 'sem aprovação não agenda');
await como('equipe');
p = await mudar(id, `status='aprovado'`);
ok(p.aprovado_cliente_em === null && p.publicacao_status === null, 'aprovado pela equipe não agenda');
p = await mudar(id, `aprovado_cliente_em = now(), publicacao_status = 'agendado'`);
ok(p.aprovado_cliente_em === null && p.publicacao_status === null, 'equipe não falsifica aprovação nem status');

id = await novo();
p = await aprovarCliente(id);
ok(p.publicacao_status === 'agendado' && p.etapa === 'aprovado', 'aprovado pelo link: Agendado');
id = await novo();
p = await aprovarCliente(id, 'cliente');
ok(p.publicacao_status === 'agendado', 'aprovado pelo portal: Agendado');

console.log('\nInformação e capa');
id = await novo({ legenda: '' });
p = await aprovarCliente(id);
ok(p.publicacao_status === 'falta_informacao', 'sem legenda: Falta informação');
id = await novo({ hora: null });
p = await aprovarCliente(id);
ok(p.publicacao_status === 'falta_informacao', 'sem hora: Falta informação');
await como('equipe');
p = await mudar(id, `hora_postagem = '09:00'`);
ok(p.publicacao_status === 'agendado' && p.status === 'aprovado', 'completar a hora agenda sem nova aprovação');
id = await novo({ formato: 'reels' });
p = await aprovarCliente(id);
ok(p.publicacao_status === 'falta_capa', 'vídeo: Falta capa');
await como('equipe');
p = await mudar(id, `capa_path = 'capas/x.jpg'`);
ok(p.publicacao_status === 'agendado', 'capa enviada: Agendado');

console.log('\nMudança depois de aprovado');
for (const [campo, valor] of [['legenda', `'Outra'`], ['link_drive', `'https://drive.google.com/file/d/zzzzzzzzzzz/view'`], ['formato', `'carrossel'`]]) {
  id = await novo();
  await aprovarCliente(id);
  await q('insert into public.conteudo_aprovacao_votos values ($1)', [id]);
  await como('equipe');
  p = await mudar(id, `${campo} = ${valor}`);
  const votos = await q('select 1 from public.conteudo_aprovacao_votos where post_id=$1', [id]);
  ok(p.status === 'pendente' && p.etapa === 'editado' && !p.visivel_cliente && p.publicacao_status === null
     && p.refeito && votos.length === 0, `mudar ${campo} pede nova aprovação`);
}

console.log('\nHorário vencido');
id = await novo({ dia: '2020-01-01' });
p = await aprovarCliente(id);
ok(p.publicacao_status === 'falta_informacao' && /passou/.test(p.publicacao_erro), 'aprovado depois do horário não agenda');
id = await novo();
await aprovarCliente(id);
await como('equipe');
p = await mudar(id, `dia_postagem = '2020-01-01'`);
ok(p.publicacao_status === 'falta_informacao', 'remarcar para o passado não publica');

console.log('\nResultado da publicação');
id = await novo();
await aprovarCliente(id);
await como('servidor');
p = await mudar(id, `publicacao_status = 'erro', publicacao_erro = 'falhou'`);
ok(p.publicacao_status === 'erro', 'publicador marca Erro');
await como('equipe');
p = await mudar(id, `legenda = legenda`);
ok(p.publicacao_status === 'erro' && p.publicacao_erro === 'falhou', 'Erro não some sozinho');
p = await mudar(id, `publicacao_status = null`);
ok(p.publicacao_status === 'agendado', 'tentar de novo volta a Agendado');
await como('servidor');
await mudar(id, `publicacao_status = 'publicado', publicado_em = now(), etapa = 'publicado'`);
await como('equipe');
p = await mudar(id, `publicacao_status = null, legenda = 'nova', etapa = 'aprovado'`);
ok(p.publicacao_status === 'publicado' && p.publicado_em, 'Publicado nunca volta para a fila');

console.log('\nPreparo do arquivo');
id = await novo();
ok((await ler1(id)).preparo_status === null, 'sem aprovação não prepara');
p = await aprovarCliente(id);
ok(p.preparo_status === 'pendente', 'aprovado pelo cliente entra na fila de preparo');
await como('equipe');
p = await mudar(id, `preparo_status = 'pronto', midia = '[1]'`);
ok(p.preparo_status === 'pendente' && !p.midia, 'equipe não falsifica o preparo');
await como('servidor');
p = await mudar(id, `preparo_status = 'problema', preparo_erro = 'proporção'`);
ok(p.publicacao_status === 'falta_informacao' && p.publicacao_erro === 'proporção', 'arquivo com problema não fica agendado');
await como('equipe');
p = await mudar(id, `preparo_status = null`);
ok(p.preparo_status === 'pendente' && p.publicacao_status === 'agendado', 'tentar de novo volta para a fila');
await como('servidor');
p = await mudar(id, `preparo_status = 'pronto', preparo_assinatura = 'a', midia = '[1]'`);
ok(p.publicacao_status === 'agendado' && p.preparo_status === 'pronto' && p.midia, 'pronto continua Agendado');
await como('equipe');
p = await mudar(id, `hora_postagem = '11:00'`);
ok(p.preparo_status === 'pronto', 'mudar a hora não refaz o preparo');
await como('servidor');
p = await mudar(id, `status = 'pendente', etapa = 'editado', visivel_cliente = false`);
ok(p.preparo_status === null && !p.midia && p.publicacao_status === null && !p.aprovado_cliente_em,
  'arquivo trocado no Drive: volta para Editado e descarta a cópia');

console.log('\nProteções');
id = await novo();
await aprovarCliente(id);
await como('equipe');
p = await mudar(id, `etapa = 'programado'`);
ok(p.publicacao_status === null, 'programado à mão sai da fila automática');
id = await novo({ cliente: desligado });
p = await aprovarCliente(id);
ok(p.publicacao_status === null && p.aprovado_cliente_em, 'cliente desligado não agenda');
await como('equipe');
p = await mudar(id, `legenda = 'mudou'`);
ok(p.status === 'aprovado', 'cliente desligado: fluxo atual não muda');
await como('cliente');
let barrou = false;
try { await mudar(id, `legenda = 'invadida'`); } catch { barrou = true; }
ok(barrou, 'cliente do portal não altera legenda');
await como('equipe');
await q('update public.clientes set publicar_instagram = true where id=$1', [desligado]);
ok((await ler1(id)).publicacao_status === 'agendado', 'ligar o cliente recalcula os posts');
await q('update public.clientes set publicar_instagram = false where id=$1', [desligado]);
ok((await ler1(id)).publicacao_status === null, 'desligar tira da fila');

console.log('\nAgendar sem aprovação do cliente');
id = await novo();
await como('equipe');
await mudar(id, `status='aprovado', etapa='aprovado'`);
const agendar = (i, v = true) => q('select public.agendar_publicacao_equipe($1,$2)', [i, v]);
await agendar(id);
p = await ler1(id);
ok(p.aprovado_cliente_em && p.aprovacao_manual && p.publicacao_status === 'agendado' && p.preparo_status === 'pendente',
  'equipe agenda sem o cliente e o arquivo entra no preparo');
p = await mudar(id, `legenda = 'ajustada'`);
ok(p.status === 'aprovado' && p.aprovacao_manual && p.publicacao_status === 'agendado', 'editar a legenda não derruba o agendamento da equipe');
await agendar(id, false);
p = await ler1(id);
ok(!p.aprovado_cliente_em && !p.aprovacao_manual && p.publicacao_status === null, 'desfazer volta ao estado anterior');
let negou = false;
try { await agendar(id, false); } catch { negou = true; }
ok(negou, 'não desfaz o que não foi agendado pela equipe');
id = await novo();
await como('equipe');
negou = false;
try { await agendar(id); } catch { negou = true; }
ok(negou, 'post ainda não aprovado não agenda');
await mudar(id, `status='aprovado', etapa='aprovado'`);
await como('cliente');
negou = false;
try { await agendar(id); } catch { negou = true; }
ok(negou, 'cliente do portal não agenda');
await como('equipe');
await agendar(id);
await como('cliente');
p = await mudar(id, `status='reprovado'`);
ok(!p.aprovado_cliente_em && !p.aprovacao_manual && p.publicacao_status === null, 'cliente reprovou: agendamento cai');
await como('equipe');
p = await mudar(id, `aprovacao_manual = true, aprovado_cliente_em = now()`);
ok(!p.aprovacao_manual && !p.aprovado_cliente_em, 'equipe não liga o agendamento por UPDATE direto');

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo passou');
process.exit(falhas ? 1 : 0);
