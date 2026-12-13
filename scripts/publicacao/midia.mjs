// Converte e valida os arquivos para os limites do Instagram. Usa ffmpeg e ffprobe.
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const rodar = promisify(execFile);
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';

export const LIMITES = {
  imagemBytes: 8 * 1024 * 1024,
  videoBytes: 300 * 1024 * 1024,
  videoMinimo: 3,
  videoMaximo: 15 * 60,
  proporcaoMin: 4 / 5,
  proporcaoMax: 1.91,
  carrosselMin: 2,
  carrosselMax: 20,
};

/** Problema no arquivo em si: vira aviso para a equipe (não adianta tentar de novo sem mexer nele). */
export class Problema extends Error {}

async function analisar(caminho) {
  let saida;
  try {
    ({ stdout: saida } = await rodar(FFPROBE, [
      '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', caminho,
    ]));
  } catch (e) {
    if (e.code === 'ENOENT') throw e;
    throw new Problema('Não consegui abrir o arquivo. Confira se é uma imagem ou um vídeo válido.');
  }
  const info = JSON.parse(saida);
  const video = info.streams?.find((s) => s.codec_type === 'video');
  if (!video) throw new Problema('O arquivo não é uma imagem nem um vídeo.');
  const rotacao = Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
  const deitado = Math.abs(rotacao) % 180 === 90;
  return {
    largura: deitado ? video.height : video.width,
    altura: deitado ? video.width : video.height,
    duracao: Number(info.format?.duration ?? video.duration ?? 0),
    formato: String(info.format?.format_name ?? ''),
  };
}

const virgula = (n) => n.toFixed(2).replace('.', ',');

export async function prepararImagem(origem, destino) {
  const antes = await analisar(origem);
  const proporcao = antes.largura / antes.altura;
  if (proporcao < LIMITES.proporcaoMin - 0.005 || proporcao > LIMITES.proporcaoMax + 0.005) {
    throw new Problema(
      `Imagem ${antes.largura}x${antes.altura} (proporção ${virgula(proporcao)}). O Instagram aceita de 4:5 (0,80) a 1,91:1.`,
    );
  }
  if (antes.largura < 320) throw new Problema(`Imagem pequena demais (${antes.largura} px de largura; mínimo 320).`);
  await rodar(FFMPEG, [
    '-v', 'error', '-y', '-i', origem, '-frames:v', '1',
    // fundo branco para transparência, que o JPEG não tem
    '-filter_complex', "[0:v]scale='min(1440,iw)':-2,format=rgba,split[a][b];[a]drawbox=c=white:t=fill:replace=1[f];[f][b]overlay,format=yuvj420p",
    '-q:v', '2', destino,
  ]);
  if ((await stat(destino)).size > LIMITES.imagemBytes) throw new Problema('A imagem passou de 8 MB mesmo convertida.');
  return { proporcao };
}

export async function prepararVideo(origem, destino) {
  const antes = await analisar(origem);
  if (antes.duracao < LIMITES.videoMinimo || antes.duracao > LIMITES.videoMaximo) {
    throw new Problema(`Vídeo com ${Math.round(antes.duracao)} segundos. O Reels aceita de 3 segundos a 15 minutos.`);
  }
  // bitrate máximo que ainda cabe nos 300 MB na duração do vídeo
  const teto = Math.min(8000, Math.floor((LIMITES.videoBytes * 8 * 0.9) / antes.duracao / 1000) - 128);
  await rodar(FFMPEG, [
    '-v', 'error', '-y', '-i', origem,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', "scale='min(1080,iw)':-2,fps=30",
    '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'medium',
    '-crf', '21', '-maxrate', `${teto}k`, '-bufsize', `${teto * 2}k`,
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', destino,
  ], { maxBuffer: 10 * 1024 * 1024 });
  if ((await stat(destino)).size > LIMITES.videoBytes) throw new Problema('O vídeo passou de 300 MB mesmo convertido.');
  const vertical = antes.largura / antes.altura;
  return {
    aviso: vertical > 0.6 ? `O vídeo não é vertical 9:16 (${antes.largura}x${antes.altura}); no Reels pode aparecer com bordas.` : null,
  };
}
