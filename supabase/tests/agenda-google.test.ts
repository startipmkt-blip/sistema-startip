// Teste da sincronização com o Google usando um Google falso (não acessa a internet).
// Uso: node supabase/tests/agenda-google.test.ts
import assert from 'node:assert/strict';

(globalThis as any).Deno = { env: { get: (k: string) => (k.startsWith('GOOGLE_AGENDA') ? 'x' : '') } };
const g = await import('../functions/_shared/googleAgenda.ts');

const chamadas: { metodo: string; url: string; corpo: any }[] = [];
let respostas: ((metodo: string, url: string) => [number, any]) = () => [200, {}];
globalThis.fetch = (async (url: any, init: any = {}) => {
  const metodo = init.method ?? 'GET';
  if (String(url).includes('/token')) return new Response(JSON.stringify({ access_token: 't' }));
  chamadas.push({ metodo, url: String(url), corpo: init.body ? JSON.parse(init.body) : null });
  const [status, corpo] = respostas(metodo, String(url));
  return new Response(status === 204 ? null : JSON.stringify(corpo), { status });
}) as any;

function banco(marcacoes: any[]) {
  const log: any = { updates: [], rpc: [] };
  const conexao = { refresh_token: 'r', calendario_destino: 'eu@x.com', calendarios_leitura: ['eu@x.com'], sincronizado_em: null };
  const q = (tabela: string): any => {
    const o: any = new Proxy({}, { get: (_t, k: string) => {
      if (k === 'then') return (ok: any) => ok({ data: tabela === 'visitas_marcacoes' ? marcacoes : null, error: null });
      if (k === 'maybeSingle') return () => Promise.resolve({ data: conexao });
      if (k === 'update') return (d: any) => { log.updates.push([tabela, d]); return o; };
      return () => o;
    } });
    return o;
  };
  return { log, from: q, rpc: async (n: string, p: any) => { log.rpc.push([n, p]); return { error: null }; } };
}
const m = { id: '11111111-2222-4333-8444-555555555555', tipo: 'reuniao', itens: ['relatorio', 'gestao'], data: '2027-01-05', hora: '10:20:00', duracao_min: 100,
  status: 'marcada', modalidade: null, local: null, email: 'ana@alfa.com', updated_at: 'v1', clientes: { nome: 'Alfa ' } };

// leitura: só o que ocupa a agenda vira horário fechado
const ev = (x: any) => ({ id: 'e', summary: 'Médico', start: { dateTime: '2027-01-05T09:00:00-03:00' }, end: { dateTime: '2027-01-05T10:00:00-03:00' }, ...x });
assert.equal(g.lerEvento('c', ev({}))!.inicio, '2027-01-05T09:00:00');
assert.equal(g.lerEvento('c', ev({ transparency: 'transparent' })), null);
assert.equal(g.lerEvento('c', ev({ status: 'cancelled' })), null);
assert.equal(g.lerEvento('c', ev({ extendedProperties: { private: { startipAgenda: '1' } } })), null);
assert.equal(g.lerEvento('c', ev({ attendees: [{ self: true, responseStatus: 'declined' }] })), null);
assert.equal(g.lerEvento('c', ev({ start: { date: '2027-01-05' }, end: { date: '2027-01-06' } }))!.fim, '2027-01-06T00:00:00');

// ida: evento novo é criado com convite ao cliente
let sb = banco([m]);
respostas = (metodo) => (metodo === 'PATCH' ? [404, {}] : [200, {}]);
assert.deepEqual(await g.exportar(sb), { enviados: 1, falhas: 0 });
const post = chamadas.find((c) => c.metodo === 'POST')!;
assert.match(post.corpo.id, /^[a-v0-9]{5,}$/);
assert.equal(post.corpo.end.dateTime, '2027-01-05T12:00:00');
assert.deepEqual(post.corpo.attendees, [{ email: 'ana@alfa.com' }]);
assert.match(post.url, /sendUpdates=all/);
assert.equal(sb.log.updates[0][1].google_sync, 'ok');

// cancelado: apaga; já apagado no Google não é erro
sb = banco([{ ...m, status: 'cancelada' }]);
respostas = () => [410, {}];
assert.deepEqual(await g.exportar(sb), { enviados: 1, falhas: 0 });

// Google fora do ar: fica registrado para tentar de novo
sb = banco([m]);
respostas = () => [500, { error: { message: 'fora' } }];
assert.deepEqual(await g.exportar(sb), { enviados: 0, falhas: 1 });
assert.equal(sb.log.updates[0][1].google_sync, 'erro');

// leitura com falha não apaga a cópia (reabriria horário ocupado); com sucesso percorre as páginas
sb = banco([]);
await g.importar(sb);
assert.equal(sb.log.rpc.length, 0);
sb = banco([]);
respostas = (_m, u) => (u.includes('pageToken') ? [200, { items: [ev({ id: 'b' })] }] : [200, { items: [ev({ id: 'a' })], nextPageToken: 'p2' }]);
await g.importar(sb);
assert.equal(sb.log.rpc[0][1].p_eventos.length, 2);
console.log('google: tudo certo');
