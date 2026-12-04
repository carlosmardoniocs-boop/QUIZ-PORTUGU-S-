// ============================================================
// Criaturas do Sertão — portais com retorno, spawn correto
// ============================================================

const TILE = 40;
const VELOCIDADE = 4;
const PROPORCAO = 16 / 9;

const CORES = {
  '#': '#555555',
  '.': '#ffffff',
  '*': '#000000',
  '§': '#7800b4',
  'P': '#ffdf00',
  '@': '#ffffff',
};

const canvas  = document.getElementById('canvas');
const ctx     = canvas.getContext('2d');
const hud     = document.getElementById('hud');
const loading = document.getElementById('loading');
const fade    = document.getElementById('fade');
const btnAcao = document.getElementById('btn-acao');

// Letras que NÃO são portais (T = teleporte final, U–Z = NPCs)
const NAO_PORTAIS = new Set(['P', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z']);

const estado = {
  mapa: [],
  nomeMapa: 'mapa_principal',
  personagem: { x: 100, y: 100 },
  pontuacao: 0,
  teclas: { up: false, down: false, left: false, right: false },
  carregado: false,
  larguraView: 640,
  alturaView: 360,
  emTransicao: false,
  ultimaLetraPortal: '',
  pilhaRetorno: [],   // [{ mapa, x, y }] — para voltar ao ponto exato
};

// ============================================================
// Redimensionamento — proporção 16:9 travada
// ============================================================
function redimensionarCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const winW = window.innerWidth;
  const winH = window.innerHeight;

  let w = winW, h = winW / PROPORCAO;
  if (h > winH) { h = winH; w = winH * PROPORCAO; }

  canvas.style.width  = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width  = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  estado.larguraView = w;
  estado.alturaView  = h;
}
window.addEventListener('resize', redimensionarCanvas);
window.addEventListener('orientationchange', () => setTimeout(redimensionarCanvas, 150));

// ============================================================
// Carregar mapa — sem mover o personagem ainda
// ============================================================
async function carregarMapa(nome) {
  const url = `mapas/${nome}.txt`;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Mapa não encontrado: ${url}`);
  const texto = await resposta.text();
  const linhas = texto.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.length > 0);
  estado.mapa = linhas.map(l => l.split(''));
  estado.nomeMapa = nome;
  estado.carregado = true;
}

// ============================================================
// Encontra o @ (spawn global). Só usado no primeiro carregamento.
// ============================================================
function encontrarArroba() {
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === '@') {
        estado.mapa[lin][col] = '.';
        return { lin, col };
      }
    }
  }
  return null;
}

// ============================================================
// Encontra a letra do portal e devolve a posição onde o
// personagem deve nascer — uma célula ANTES do portal,
// olhando "para dentro" do mapa (não colado na borda).
// ============================================================
function posicaoSpawnPortal(letra) {
  // Encontra todas as ocorrências da letra
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === letra) {
        // Tenta spawn em cada direção; prioriza a direção onde há
        // mais espaço livre adjacente (pra ver o mapa, não a borda).
        const direcoes = [
          { dl: -1, dc: 0 },  // acima
          { dl: 1,  dc: 0 },  // abaixo
          { dl: 0,  dc: -1 }, // esquerda
          { dl: 0,  dc: 1 },  // direita
        ];
        for (const d of direcoes) {
          const nl = lin + d.dl;
          const nc = col + d.dc;
          if (nl < 0 || nl >= estado.mapa.length) continue;
          if (nc < 0 || nc >= estado.mapa[nl].length) continue;
          const bloco = estado.mapa[nl][nc];
          // Só aceita chão livre
          if (bloco === '.' || bloco === 'P' || bloco === '@') {
            return { lin: nl, col: nc };
          }
        }
        // Fallback: nasce em cima da letra mesmo
        return { lin, col };
      }
    }
  }
  return null;
}

// ============================================================
// Colisão
// ============================================================
function colideComParede(px, py) {
  const cantos = [
    [px, py],
    [px + TILE - 1, py],
    [px, py + TILE - 1],
    [px + TILE - 1, py + TILE - 1],
  ];
  for (const [cx, cy] of cantos) {
    const col = Math.floor(cx / TILE);
    const lin = Math.floor(cy / TILE);
    if (lin < 0 || lin >= estado.mapa.length) return true;
    if (col < 0 || col >= estado.mapa[lin].length) return true;
    const b = estado.mapa[lin][col];
    if (b === '#' || b === '*' || b === '§') return true;
  }
  return false;
}

function tileAtual() {
  return {
    col: Math.floor((estado.personagem.x + TILE / 2) / TILE),
    lin: Math.floor((estado.personagem.y + TILE / 2) / TILE),
  };
}

// ============================================================
// Transição de mapa
// ============================================================
async function trocarMapa(nomeDestino, posSpawn) {
  if (estado.emTransicao) return;
  estado.emTransicao = true;

  fade.classList.add('ativo');
  await new Promise(r => setTimeout(r, 380));

  try {
    await carregarMapa(nomeDestino);

    if (posSpawn) {
      estado.personagem.x = posSpawn.col * TILE;
      estado.personagem.y = posSpawn.lin * TILE;
    }

    // Evita que o portal de destino dispare no mesmo frame
    const { lin, col } = tileAtual();
    const letraNoDestino = estado.mapa[lin]?.[col];
    estado.ultimaLetraPortal = (letraNoDestino && /[A-Z]/.test(letraNoDestino))
      ? letraNoDestino
      : '';

  } catch (e) {
    console.error('Falha ao trocar mapa:', e);
  }

  await new Promise(r => setTimeout(r, 120));
  fade.classList.remove('ativo');
  estado.emTransicao = false;
}

// ============================================================
// Entrar em portal X
// ============================================================
async function entrarPortal(letra) {
  // 1) Salva a posição atual no mapa atual (ponto de retorno)
  const retorno = {
    mapa: estado.nomeMapa,
    x: estado.personagem.x,
    y: estado.personagem.y,
  };

  const destino = `mapa_${letra}`;

  // 2) Carrega o mapa destino "offline" pra descobrir o spawn
  //    (sem trocar o estado ainda — senão perdemos o retorno)
  const mapaAnterior = estado.mapa;
  const nomeAnterior = estado.nomeMapa;

  try {
    await carregarMapa(destino);
    const spawn = posicaoSpawnPortal(letra);

    if (spawn) {
      estado.pilhaRetorno.push(retorno);
      await trocarMapa(destino, spawn);
    } else {
      // Não achou a letra no mapa destino → desfaz
      estado.mapa = mapaAnterior;
      estado.nomeMapa = nomeAnterior;
      console.warn(`Portal ${letra}: mapa ${destino}.txt não tem a letra ${letra}`);
    }
  } catch (e) {
    estado.mapa = mapaAnterior;
    estado.nomeMapa = nomeAnterior;
    console.error(e);
  }
}

// ============================================================
// Sair do portal — volta para o ponto exato de onde entrou
// ============================================================
async function sairPortal() {
  if (estado.pilhaRetorno.length === 0) return;

  const retorno = estado.pilhaRetorno.pop();
  await trocarMapa(retorno.mapa, {
    col: Math.floor(retorno.x / TILE),
    lin: Math.floor(retorno.y / TILE),
  });

  // Reposiciona em pixels (trocarMapa só recebe tile inteiro)
  estado.personagem.x = retorno.x;
  estado.personagem.y = retorno.y;
}

// ============================================================
// Update
// ============================================================
function atualizar() {
  if (!estado.carregado || estado.emTransicao) return;

  let dx = 0, dy = 0;
  if (estado.teclas.left)  dx -= VELOCIDADE;
  if (estado.teclas.right) dx += VELOCIDADE;
  if (estado.teclas.up)    dy -= VELOCIDADE;
  if (estado.teclas.down)  dy += VELOCIDADE;

  if (dx !== 0) {
    const nx = estado.personagem.x + dx;
    if (!colideComParede(nx, estado.personagem.y)) estado.personagem.x = nx;
  }
  if (dy !== 0) {
    const ny = estado.personagem.y + dy;
    if (!colideComParede(estado.personagem.x, ny)) estado.personagem.y = ny;
  }

  // ---------- Portais ----------
  const { lin, col } = tileAtual();
  if (lin < 0 || lin >= estado.mapa.length) return;
  if (col < 0 || col >= estado.mapa[lin].length) return;

  const letra = estado.mapa[lin][col];

  if (/[A-Z]/.test(letra) && !NAO_PORTAIS.has(letra)) {
    if (letra !== estado.ultimaLetraPortal) {
      estado.ultimaLetraPortal = letra;

      // Se estamos em mapa_<letra> e a letra é a mesma → sair
      if (estado.nomeMapa === `mapa_${letra}`) {
        sairPortal();
      } else {
        entrarPortal(letra);
      }
    }
  } else {
    estado.ultimaLetraPortal = '';
  }
}

// ============================================================
// Render
// ============================================================
function desenhar() {
  const W = estado.larguraView;
  const H = estado.alturaView;

  ctx.fillStyle = '#2d5a2d';
  ctx.fillRect(0, 0, W, H);
  if (!estado.carregado) return;

  const mapaW = (estado.mapa[0]?.length ?? 0) * TILE;
  const mapaH = estado.mapa.length * TILE;

  let camX = estado.personagem.x + TILE / 2 - W / 2;
  let camY = estado.personagem.y + TILE / 2 - H / 2;

  if (mapaW <= W) camX = (mapaW - W) / 2;
  else camX = Math.max(0, Math.min(camX, mapaW - W));

  if (mapaH <= H) camY = (mapaH - H) / 2;
  else camY = Math.max(0, Math.min(camY, mapaH - H));

  const colIni = Math.max(0, Math.floor(camX / TILE) - 1);
  const colFim = Math.min(estado.mapa[0]?.length ?? 0, Math.ceil((camX + W) / TILE) + 1);
  const linIni = Math.max(0, Math.floor(camY / TILE) - 1);
  const linFim = Math.min(estado.mapa.length, Math.ceil((camY + H) / TILE) + 1);

  for (let lin = linIni; lin < linFim; lin++) {
    for (let col = colIni; col < colFim; col++) {
      if (col >= estado.mapa[lin].length) continue;
      const bloco = estado.mapa[lin][col];
      const px = col * TILE - camX;
      const py = lin * TILE - camY;

      let cor = null;
      if (CORES[bloco]) cor = CORES[bloco];
      else if (bloco.match(/[A-Z]/) && bloco !== 'P') cor = '#ff3333';
      else if (bloco.match(/[a-z]/))                    cor = '#00b400';

      if (cor) {
        ctx.fillStyle = cor;
        ctx.fillRect(px, py, TILE, TILE);
      }
    }
  }

  const ppx = estado.personagem.x - camX;
  const ppy = estado.personagem.y - camY;
  ctx.fillStyle = '#3366ff';
  ctx.fillRect(ppx + 2, ppy + 2, TILE - 4, TILE - 4);

  hud.textContent = `${estado.nomeMapa} | Pontos: ${estado.pontuacao}`;
}

// ============================================================
// Loop
// ============================================================
let ultimoTempo = 0;
function loop(tempo) {
  if (tempo - ultimoTempo >= 16) {
    ultimoTempo = tempo;
    atualizar();
    desenhar();
  }
  requestAnimationFrame(loop);
}

// ============================================================
// Teclado
// ============================================================
const mapaTeclas = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
  W: 'up', S: 'down', A: 'left', D: 'right',
};
window.addEventListener('keydown', e => {
  const dir = mapaTeclas[e.key];
  if (dir) { estado.teclas[dir] = true; e.preventDefault(); }
});
window.addEventListener('keyup', e => {
  const dir = mapaTeclas[e.key];
  if (dir) { estado.teclas[dir] = false; e.preventDefault(); }
});

// ============================================================
// D-pad touch
// ============================================================
document.querySelectorAll('#dpad button').forEach(btn => {
  const dir = btn.dataset.dir;
  const ativar    = e => { e.preventDefault(); estado.teclas[dir] = true; };
  const desativar = e => { e.preventDefault(); estado.teclas[dir] = false; };
  btn.addEventListener('touchstart',  ativar,     { passive: false });
  btn.addEventListener('touchend',    desativar,  { passive: false });
  btn.addEventListener('touchcancel', desativar,  { passive: false });
  btn.addEventListener('mousedown',   ativar);
  btn.addEventListener('mouseup',     desativar);
  btn.addEventListener('mouseleave',  desativar);
});

btnAcao.addEventListener('touchstart', e => { e.preventDefault(); }, { passive: false });
btnAcao.addEventListener('click',      e => { e.preventDefault(); });

// ============================================================
// Init
// ============================================================
(async function iniciar() {
  redimensionarCanvas();
  try {
    await carregarMapa('mapa_principal');
    const spawn = encontrarArroba();
    if (spawn) {
      estado.personagem.x = spawn.col * TILE;
      estado.personagem.y = spawn.lin * TILE;
    }
    loading.style.display = 'none';
    requestAnimationFrame(loop);
  } catch (erro) {
    loading.textContent = 'Erro: ' + erro.message;
    loading.style.color = '#ff6666';
    console.error(erro);
  }
})();