// Testa conversão, validação e o fluxo de preparo com arquivos gerados na hora, sem rede.
//   node scripts/publicacao/preparar.test.mjs   (FFMPEG/FFPROBE opcionais apontam os programas)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preparar, idDoLink } from './preparar.mjs';

const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const pasta = mkdtempSync(join(tmpdir(), 'pub-teste-'));
function gerar(nome, args) {
  const destino = join(pasta, nome);
  execFileSync(ffmpeg, ['-v', 'error', '-y', ...args, destino]);
  return readFileSync(destino);
}
const imagem = (nome, tamanho) => gerar(nome, ['-f', 'lavfi', '-i', `color=c=red:s=${tamanho}`, '-frames:v', '1']);
const video = (nome, tamanho, segundos) => gerar(nome, [
  '-f', 'lavfi', '-i', `testsrc=s=${tamanho}:r=25:d=${segundos}`,
  '-f', 'lavfi', '-i', `sine=d=${segundos}`, '-shortest', '-pix_fmt', 'yuv420p']);

const ARQUIVOS = {
  quadrada0001: { mimeType: 'image/png', dados: imagem('q.png', '1600x1600') },
  retrato00002: { mimeType: 'image/png', dados: imagem('r.png', '1080x1350') },
  comprida0003: { mimeType: 'image/png', dados: imagem('c.png', '1080x1920') },
  vertical0004: { mimeType: 'video/mp4', dados: video('v.mp4', '720x1280', 5) },
  curtinho0005: { mimeType: 'video/mp4', dados: video('k.mp4', '720x1280', 1) },
  deitado00006: { mimeType: 'video/mp4', dados: video('d.mp4', '1280x720', 4) },
};
const PASTAS = { pastaboa0001: ['retrato00002', 'quadrada0001'], pastaruim002: ['retrato00002'] };

const enviados = [];
globalThis.fetch = async (url, op) => {
  const u = new URL(url);
  if (u.host === 'storage.teste') {
    enviados.push({ nome: u.pathname.slice(1), bytes: op.body.length, tipo: op.headers['content-type'] });
    return new Response('{}');
  }
  const meta = (id) => ({ id, name: `${id}.${ARQUIVOS[id].mimeType === 'video/mp4' ? 'mp4' : 'png'}`, mimeType: ARQUIVOS[id].mimeType, md5Checksum: `md5-${id}`, size: ARQUIVOS[id].dados.length });
  const q = u.searchParams.get('q');
  if (q) return Response.json({ files: PASTAS[q.match(/'([^']+)'/)[1]].map(meta) });
  const id = u.pathname.split('/').pop();
  if (!ARQUIVOS[id]) return new Response('', { status: id.startsWith('semacesso') ? 404 : 403 });
  return u.searchParams.get('alt') === 'media' ? new Response(ARQUIVOS[id].dados) : Response.json(meta(id));
};

let falhas = 0;
const ok = (c, n) => { console.log(`${c ? '  PASS' : '  FAIL'}  ${n}`); if (!c) falhas += 1; };

async function caso(formato, id, extra = {}) {
  const gravados = [];
  const api = async (c) => {
    if (c.acao === 'enviar') {
      return { envios: c.nomes.map((n) => ({ path: `midia/x/${n}`, url: `https://storage.teste/${n}` })) };
    }
    gravados.push(c);
    return { ok: true };
  };
  enviados.length = 0;
  const link = id.startsWith('pasta')
    ? `https://drive.google.com/drive/folders/${id}`
    : `https://drive.google.com/file/d/${id}/view`;
  const r = await preparar(
    { id: 'x', formato, link_drive: link, aprovado_cliente_em: 'agora', preparo_status: 'pendente', ...extra },
    { chave: 'k', api },
  );
  return { r, gravado: gravados[0], enviados: [...enviados] };
}

let c = await caso('estatico', 'quadrada0001');
ok(c.r === 'pronto' && c.enviados[0].tipo === 'image/jpeg' && c.gravado.midia[0].path === 'midia/x/01.jpg', 'imagem PNG vira JPEG');
c = await caso('estatico', 'comprida0003');
ok(c.r === 'problema' && /proporção/.test(c.gravado.erro) && !c.enviados.length, 'imagem 9:16 é recusada como estático');
c = await caso('carrossel', 'pastaboa0001');
ok(c.r === 'pronto' && c.enviados.length === 2 && /cortada/.test(c.gravado.avisos), 'carrossel em ordem, avisa proporção diferente');
c = await caso('carrossel', 'pastaruim002');
ok(c.r === 'problema' && /2 a 20/.test(c.gravado.erro), 'carrossel com 1 arquivo é recusado');
c = await caso('reels', 'vertical0004');
ok(c.r === 'pronto' && c.enviados[0].tipo === 'video/mp4' && !c.gravado.avisos, 'vídeo vertical convertido');
c = await caso('reels', 'deitado00006');
ok(c.r === 'pronto' && /9:16/.test(c.gravado.avisos), 'vídeo deitado passa com aviso');
c = await caso('reels', 'curtinho0005');
ok(c.r === 'problema' && /3 segundos/.test(c.gravado.erro), 'vídeo de 1 s é recusado');
c = await caso('reels', 'quadrada0001');
ok(c.r === 'problema' && /não é um vídeo/.test(c.gravado.erro), 'tipo errado é recusado');
c = await caso('estatico', 'semacesso007');
ok(c.r === 'problema' && /Qualquer pessoa/.test(c.gravado.erro), 'arquivo sem compartilhamento');
c = await caso('estatico', 'quadrada0001', { preparo_status: 'pronto', preparo_assinatura: 'quadrada0001:outra' });
ok(c.r === 'mudou' && c.gravado.status === 'mudou', 'arquivo trocado no Drive pede nova aprovação');
c = await caso('estatico', 'quadrada0001', { preparo_status: 'pronto', preparo_assinatura: 'quadrada0001:md5-quadrada0001' });
ok(c.r === 'igual' && !c.gravado && !c.enviados.length, 'arquivo igual não é refeito');
let erro = null;
try { await caso('estatico', 'chaveruim008'); } catch (e) { erro = e; }
ok(erro && /403/.test(erro.message), 'chave inválida não culpa o post');
ok(idDoLink('https://drive.google.com/open?id=abcdefghijk').id === 'abcdefghijk' && idDoLink('https://x.com') === null, 'leitura do link');

rmSync(pasta, { recursive: true, force: true });
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo passou');
process.exit(falhas ? 1 : 0);
