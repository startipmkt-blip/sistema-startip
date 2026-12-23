// Testes das regras da Agenda (migration 0106) em Postgres real (PGlite, em memória).
// Não toca no banco de produção. Uso: PGLITE_DIR=<pasta com node_modules> node supabase/tests/agenda-visitas.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const aqui = dirname(fileURLToPath(import.meta.url));
const url = process.env.PGLITE_DIR
  ? pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href
  : '@electric-sql/pglite';
const { PGlite } = await import(url);
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.clientes (id uuid primary key default gen_random_uuid(), nome text, logo_url text, status text default 'ativo', servicos text[] default '{}', whatsapp_chat_id text);
  create function public.is_equipe() returns boolean language sql as $$ select false $$;
  insert into clientes (nome, servicos) values ('Alfa','{social_midia,trafego_pago}'),('Beta','{trafego_pago}'),('Gama','{google_meu_negocio}'),('Startip','{social_midia}');
`);
const sql = readFileSync(join(aqui, '../migrations/0106_agenda_visitas.sql'), 'utf8');
await db.exec(sql);
// Relógio fixo: quarta, 23/12/2026, 10:00.
const relogio = (t) => db.exec(`create or replace function public.visitas_agora() returns timestamp language sql stable as $$ select timestamp '${t}' $$`);
await relogio('2026-12-23 10:00');

const q = async (s, p) => (await db.query(s, p)).rows;
const slug = async (n) => (await q(`select v.slug from visitas_clientes v join clientes c on c.id=v.cliente_id where c.nome=$1`, [n]))[0].slug;
const [A, B, G, S] = [await slug('Alfa'), await slug('Beta'), await slug('Gama'), await slug('Startip')];
const marcar = async (s, d, h, itens = null, troca = null) => (await q(`select visitas_marcar($1,$2,$3,$4,'Ana',$5) id`, [s, d, h, itens, troca]))[0].id;
const pub = async (s) => (await q(`select visitas_publico($1) j`, [s]))[0].j;
let n = 0;
const teste = async (nome, f) => { await f(); n++; console.log('ok -', nome); };
const falha = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });

await teste('semanas começam na 1ª segunda e toda semana 1-4 existe em qualquer mês', async () => {
  const r = await q(`select visitas_semana(d::date) s, to_char(visitas_mes(d::date),'YYYY-MM') m from unnest(array['2027-01-04','2027-01-15','2027-01-01','2027-03-31','2027-03-29']) d`);
  assert.deepEqual(r.map((x) => `${x.m}/${x.s}`), ['2027-01/1', '2027-01/2', '2026-12/4', '2027-03/5', '2027-03/5']);
  const f = await q(`select count(*)::int n from (select visitas_mes(d::date) m, count(distinct visitas_semana(d::date)) c from generate_series('2026-01-05'::date,'2035-12-30','1 day') d group by 1) x where c < 4`);
  assert.equal(f[0].n, 0);
});
let a1;
await teste('semana 1 marca reunião com relatório + gestão', async () => {
  a1 = await marcar(A, '2027-01-05', '08:30');
  const m = (await q(`select * from visitas_marcacoes where id=$1`, [a1]))[0];
  assert.equal(m.tipo, 'reuniao'); assert.deepEqual(m.itens, ['relatorio', 'gestao']); assert.equal(m.duracao_min, 100);
});
await teste('horário ocupado é recusado', () => falha(marcar(B, '2027-01-05', '08:30'), /ocupado/));
await teste('uma reunião por mês', () => falha(marcar(A, '2027-01-06', '08:30'), /já tem/));
await teste('semana 4, 5ª semana, fim de semana, feriado, fora da grade e mês fechado', async () => {
  await falha(marcar(B, '2027-01-26', '09:00'), /não está aberto/);
  await falha(marcar(B, '2027-01-09', '08:30'), /não está aberto/);
  await falha(marcar(B, '2027-01-05', '09:00'), /não existe/);
  await falha(marcar(B, '2027-02-02', '08:30'), /ainda não abriu/);
  await db.exec(`insert into visitas_bloqueios(data,hora) values ('2027-01-07',null),('2027-01-06','10:20')`);
  await falha(marcar(B, '2027-01-07', '08:30'), /indisponível/);
  await falha(marcar(B, '2027-01-06', '10:20'), /indisponível/);
});
await teste('gravação respeita o plano do cliente e o item escolhido', async () => {
  const id = await marcar(A, '2027-01-12', '09:00', ['criativo', 'relatorio']);
  assert.deepEqual((await q(`select itens from visitas_marcacoes where id=$1`, [id]))[0].itens, ['criativo']);
  await falha(marcar(G, '2027-01-12', '14:00'), /plano/);
  await falha(marcar(B, '2027-01-12', '14:00', ['conteudo']), /plano/);
});
await teste('link desativado, inventado e cliente inativo não abrem', async () => {
  assert.equal(await pub(S), null); assert.equal(await pub('nada'), null); assert.equal(await pub(null), null);
  await falha(marcar(S, '2027-01-06', '08:30'), /Link inválido/);
});
await teste('página do cliente não expõe os outros', async () => {
  const txt = JSON.stringify(await pub(B));
  assert.ok(!txt.includes('Alfa') && !txt.includes('Ana') && !txt.includes('observacao'));
  assert.equal((await pub(B)).minhas.length, 0); assert.equal((await pub(B)).ocupados.length, 2);
});
await teste('remarcar libera o antigo; um cliente não mexe no do outro', async () => {
  await falha(marcar(B, '2027-01-06', '08:30', null, a1), /Não encontramos/);
  await falha(q(`select visitas_cancelar($1,$2)`, [B, a1]), /Não encontramos/);
  assert.equal(await marcar(A, '2027-01-06', '08:30', null, a1), a1);
  await marcar(B, '2027-01-05', '08:30');
});
await teste('menos de 3h: não remarca nem cancela pelo link', async () => {
  await relogio('2027-01-06 05:31');
  await falha(marcar(A, '2027-01-08', '08:30', null, a1), /menos de 3 horas/);
  await falha(q(`select visitas_cancelar($1,$2)`, [A, a1]), /menos de 3 horas/);
  await relogio('2027-01-06 05:29');
  await marcar(A, '2027-01-08', '08:30', null, a1);
});
await teste('falta libera nova marcação só nos horários que sobraram', async () => {
  await db.query(`update visitas_marcacoes set status='faltou' where id=$1`, [a1]);
  await relogio('2027-01-06 07:00');
  await falha(marcar(A, '2027-01-06', '08:30'), /próximo/);
  await marcar(A, '2027-01-08', '10:20');
});
await teste('realizada marca o checklist e desfazer desmarca', async () => {
  const b = (await q(`select m.id from visitas_marcacoes m join clientes c on c.id=m.cliente_id where c.nome='Beta'`))[0].id;
  const itens = () => q(`select k.item from visitas_checklist k join clientes c on c.id=k.cliente_id where c.nome='Beta' order by 1`);
  await db.query(`update visitas_marcacoes set status='realizada' where id=$1`, [b]);
  assert.deepEqual((await itens()).map((x) => x.item), ['gestao', 'relatorio']);
  await db.query(`update visitas_marcacoes set status='marcada' where id=$1`, [b]);
  assert.equal((await itens()).length, 0);
});
await teste('avisos: um por evento e ninguém envia duas vezes', async () => {
  const r = await q(`select * from visitas_reivindicar_avisos($1)`, [a1]);
  assert.deepEqual(r.map((x) => x.evento).sort(), ['marcou', 'remarcou', 'remarcou']);
  assert.equal((await q(`select * from visitas_reivindicar_avisos($1)`, [a1])).length, 0);
});
await teste('compromisso do Google fecha o horário sem mostrar o motivo', async () => {
  const imp = (l) => q(`select visitas_google_importar($1::jsonb)`, [JSON.stringify(l)]);
  await imp([{ calendario: 'c', evento_id: '1', titulo: 'Dentista', inicio: '2027-01-13T16:30', fim: '2027-01-13T17:30' }]);
  await falha(marcar(B, '2027-01-13', '14:00'), /indisponível/);
  const txt = JSON.stringify(await pub(B)); assert.ok(txt.includes('2027-01-13T16:30') && !txt.includes('Dentista'));
  await imp([{ calendario: 'c', evento_id: '1', titulo: 'Dentista', inicio: '2027-01-13T17:00', fim: '2027-01-13T18:00' }]);
  await falha(q(`select visitas_marcar($1,'2027-01-13','14:00',null,'Bia',null,'nao-e-email')`, [B]), /e-mail/);
  await q(`select visitas_marcar($1,'2027-01-13','14:00',null,'Bia',null,' Bia@Beta.com ')`, [B]);
  assert.equal((await pub(B)).email, 'bia@beta.com');
});
await teste('mudar o horário volta para a fila do Google; gravar o resultado não', async () => {
  const id = (await q(`select id from visitas_marcacoes where email='bia@beta.com'`))[0].id;
  const s = async () => (await q(`select google_sync g from visitas_marcacoes where id=$1`, [id]))[0].g;
  await db.query(`update visitas_marcacoes set google_sync='ok' where id=$1`, [id]); assert.equal(await s(), 'ok');
  await db.query(`update visitas_marcacoes set modalidade='online' where id=$1`, [id]); assert.equal(await s(), 'pendente');
});
await teste('nem a equipe logada lê o token do Google', async () => {
  await db.exec('set role authenticated'); await falha(q(`select * from visitas_google`), /permission denied/); await db.exec('reset role');
});
await teste('equipe marca horário personalizado, mas sem sobrepor', async () => {
  const c = (await q(`select id from clientes where nome='Gama'`))[0].id;
  const ins = (h) => db.query(`insert into visitas_marcacoes(cliente_id,tipo,itens,mes,data,hora,duracao_min,origem) values ($1,'reuniao','{relatorio}','2027-01-01','2027-01-27',$2,60,'equipe')`, [c, h]);
  await ins('18:00'); await falha(ins('18:30'), /visitas_sem_conflito/); await ins('19:00');
});
await teste('visitante anônimo não lê tabela nem chama função', async () => {
  for (const s of [`select * from visitas_marcacoes`, `select visitas_publico('x')`, `select * from visitas_reivindicar_avisos()`]) {
    await db.exec('set role anon'); await falha(q(s), /permission denied/); await db.exec('reset role');
  }
});
await teste('rodar a migration de novo não quebra', () => db.exec(sql));
console.log(`\n${n} testes passaram`);
