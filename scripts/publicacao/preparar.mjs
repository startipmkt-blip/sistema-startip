// Prepara os arquivos dos posts aprovados: baixa do Drive (API oficial), converte, valida e envia
// a cópia ao Supabase. Roda na Action "Preparar publicacao".
// O log do GitHub é público: nunca imprimir nome de cliente, legenda, link ou ID do Drive.
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { LIMITES, Problema, prepararImagem, prepararVideo } from './midia.mjs';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const CAMPOS = 'id,name,mimeType,md5Checksum,size';
const ORIGEM_MAXIMA = 2 * 1024 * 1024 * 1024;

export function idDoLink(link) {
  const pasta = link.match(/\/folders\/([\w-]{10,})/);
  if (pasta) return { tipo: 'pasta', id: pasta[1] };
  const arquivo = link.match(/\/file\/d\/([\w-]{10,})/) ?? link.match(/[?&]id=([\w-]{10,})/);
  return arquivo ? { tipo: 'arquivo', id: arquivo[1] } : null;
}

const SEM_ACESSO = 'Não consegui acessar o arquivo no Drive. Compartilhe como "Qualquer pessoa com o link".';

async function drive(url, chave) {
  const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}supportsAllDrives=true&key=${chave}`);
  if (r.status === 404) throw new Problema(SEM_ACESSO);
  // chave inválida ou cota: não é culpa do post, tenta na próxima rodada
  if (!r.ok) throw new Error(`Drive respondeu ${r.status}`);
  return r;
}

/** Arquivos do post, na ordem em que vão ser publicados. */
export async function arquivosDoPost(post, chave) {
  const alvo = idDoLink(post.link_drive);
  if (!alvo) throw new Problema('O link não é de um arquivo ou pasta do Google Drive.');
  if (post.formato === 'carrossel') {
    if (alvo.tipo !== 'pasta') throw new Problema('Carrossel precisa do link de uma pasta com as imagens numeradas (01, 02, 03).');
    const q = encodeURIComponent(`'${alvo.id}' in parents and trashed=false`);
    const r = await drive(`${DRIVE}?q=${q}&fields=files(${CAMPOS})&pageSize=100&includeItemsFromAllDrives=true`, chave);
    const lista = (await r.json()).files ?? [];
    lista.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
    if (lista.length < LIMITES.carrosselMin || lista.length > LIMITES.carrosselMax) {
      throw new Problema(`A pasta tem ${lista.length} arquivo(s). O carrossel aceita de 2 a 20.`);
    }
    if (lista.some((a) => !a.mimeType.startsWith('image/'))) {
      throw new Problema('A pasta do carrossel deve ter só imagens (vídeo em carrossel ainda não é aceito).');
    }
    return lista;
  }
  if (alvo.tipo !== 'arquivo') throw new Problema('Este formato precisa do link de um arquivo, não de uma pasta.');
  const arquivo = await (await drive(`${DRIVE}/${alvo.id}?fields=${CAMPOS}`, chave)).json();
  const video = post.formato === 'reels';
  if (!arquivo.mimeType.startsWith(video ? 'video/' : 'image/')) {
    throw new Problema(video ? 'O post é Reels, mas o arquivo não é um vídeo.' : 'O post é estático, mas o arquivo não é uma imagem.');
  }
  return [arquivo];
}

/** Muda sempre que o conteúdo, a ordem ou a quantidade de arquivos muda no Drive. */
export const assinaturaDe = (arquivos) => arquivos.map((a) => `${a.id}:${a.md5Checksum}`).join(',');

async function baixar(arquivo, destino, chave) {
  if (Number(arquivo.size) > ORIGEM_MAXIMA) throw new Problema('O arquivo original passa de 2 GB.');
  const r = await drive(`${DRIVE}/${arquivo.id}?alt=media`, chave);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(destino));
}

export async function preparar(post, { chave, api }) {
  const versao = { link_drive: post.link_drive, formato: post.formato, aprovado_cliente_em: post.aprovado_cliente_em };
  const gravar = (dados) => api({ acao: 'resultado', id: post.id, versao, ...dados });
  let assinatura = null;
  const pasta = await mkdtemp(join(tmpdir(), 'pub-'));
  try {
    const arquivos = await arquivosDoPost(post, chave);
    assinatura = assinaturaDe(arquivos);
    if (post.preparo_assinatura && post.preparo_assinatura !== assinatura) {
      await gravar({ status: 'mudou' });
      return 'mudou';
    }
    if (post.preparo_status !== 'pendente') return 'igual';

    const video = post.formato === 'reels';
    const saidas = [];
    const avisos = [];
    let primeira = null;
    for (const [i, arquivo] of arquivos.entries()) {
      const nome = `${String(i + 1).padStart(2, '0')}.${video ? 'mp4' : 'jpg'}`;
      const extensao = arquivo.name.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? '';
      const origem = join(pasta, `origem-${i}${extensao}`);
      const destino = join(pasta, nome);
      await baixar(arquivo, origem, chave);
      if (video) {
        const { aviso } = await prepararVideo(origem, destino);
        if (aviso) avisos.push(aviso);
      } else {
        const { proporcao } = await prepararImagem(origem, destino);
        primeira ??= proporcao;
        if (Math.abs(proporcao - primeira) > 0.02) {
          avisos.push(`A imagem ${i + 1} tem proporção diferente da primeira e será cortada.`);
        }
      }
      await rm(origem);
      saidas.push({ nome, destino, tipo: video ? 'video' : 'imagem' });
    }

    const { envios } = await api({ acao: 'enviar', id: post.id, nomes: saidas.map((s) => s.nome) });
    for (const [i, envio] of envios.entries()) {
      const r = await fetch(envio.url, {
        method: 'PUT',
        headers: { 'content-type': saidas[i].tipo === 'video' ? 'video/mp4' : 'image/jpeg' },
        body: await readFile(saidas[i].destino),
      });
      if (!r.ok) throw new Error(`Envio ao Storage respondeu ${r.status}`);
    }
    await gravar({
      status: 'pronto', assinatura, avisos: avisos.join(' ') || null,
      midia: envios.map((e, i) => ({ path: e.path, tipo: saidas[i].tipo })),
    });
    return 'pronto';
  } catch (e) {
    if (!(e instanceof Problema)) throw e;
    // post já com problema: só regrava se o motivo puder ter mudado
    if (post.preparo_status === 'problema') return 'igual';
    await gravar({ status: 'problema', erro: e.message, assinatura });
    return 'problema';
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

async function principal() {
  const { SUPA_URL, PUBLICACAO_TOKEN, GOOGLE_API_KEY } = process.env;
  if (!SUPA_URL || !PUBLICACAO_TOKEN || !GOOGLE_API_KEY) {
    console.log('Preparo ainda não configurado (faltam segredos). Nada a fazer.');
    return;
  }
  const api = async (corpo) => {
    const r = await fetch(`${SUPA_URL}/functions/v1/publicacao-preparo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-publicacao-token': PUBLICACAO_TOKEN },
      body: JSON.stringify(corpo),
    });
    if (!r.ok) throw new Error(`publicacao-preparo respondeu ${r.status}`);
    return r.json();
  };
  const { posts } = await api({ acao: 'listar' });
  const inicio = Date.now();
  let falhas = 0;
  // pendentes primeiro; as conferências usam o tempo que sobrar
  posts.sort((a, b) => Number(a.preparo_status !== 'pendente') - Number(b.preparo_status !== 'pendente'));
  for (const post of posts) {
    if (Date.now() - inicio > 30 * 60_000) break;
    try {
      const r = await preparar(post, { chave: GOOGLE_API_KEY, api });
      if (r !== 'igual') console.log(`post ${post.id.slice(0, 8)}: ${r}`);
    } catch (e) {
      falhas += 1;
      // a mensagem do ffmpeg traz caminhos temporários, sem dados do cliente
      console.log(`::error::post ${post.id.slice(0, 8)}: ${String(e.message).split('\n')[0].slice(0, 200)}`);
    }
  }
  console.log(`${posts.length} post(s) verificados, ${falhas} falha(s).`);
  if (falhas) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
