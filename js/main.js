// ============================================================
// Criaturas do Sertão — loop principal mínimo
// Lê mapa txt, desenha no canvas, move o personagem, colide
// ============================================================

const TILE = 40;                     // tamanho de cada bloco em pixels
const CANVAS_W = 640;
const CANVAS_H = 360;
const VELOCIDADE = 4;                // pixels por frame

const CORES = {
  '#': '#555555',                    // parede
  '.': '#ffffff',                    // chão
  '*': '#000000',                    // obstáculo
  '§': '#7800b4',                    // barreira final
  'P': '#ffdf00',                    // ponto de coleta
  '@': '#ffffff',                    // spawn (chão)
  'default': '#2d5a2d',              // fora do mapa
};

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const hud = document.getElementById('hud');
const loading = document.getElementById('loading');

// ---------- Estado global ----------
const estado = {
  mapa: [],                          // array bidimensional de caracteres
  nomeMapa: 'mapa_principal',
  personagem: { x: 100, y: 100 },    // posição em pixels (canto sup. esq.)
  pontuacao: 0,
  teclas: { up: false, down: false, left: false, right: false },
  carregado: false,
};

// ---------- Carregar mapa do txt ----------
async function carregarMapa(nome) {
  const url = `mapas/${nome}.txt`;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Mapa não encontrado: ${url}`);
  const texto = await resposta.text();

  // Cada linha não vazia vira um array de caracteres
  const linhas = texto.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.length > 0);
  estado.mapa = linhas.map(l => l.split(''));

  // Encontra o @ (spawn) e reposiciona o personagem
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === '@') {
        estado.personagem.x = col * TILE + (TILE - TILE) / 2;
        estado.personagem.y = lin * TILE + (TILE - TILE) / 2;
        estado.mapa[lin][col] = '.';   // @ vira chão depois de usado
        break;
      }
    }
  }
  estado.carregado = true;
}

// ---------- Colisão ----------
function colideComParede(px, py) {
  // Verifica os 4 cantos do hitbox do personagem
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
    const bloco = estado.mapa[lin][col];
    if (bloco === '#' || bloco === '*' || bloco === '§') return true;
  }
  return false;
}

// ---------- Atualização ----------
function atualizar() {
  if (!estado.carregado) return;

  let dx = 0, dy = 0;
  if (estado.teclas.left)  dx -= VELOCIDADE;
  if (estado.teclas.right) dx += VELOCIDADE;
  if (estado.teclas.up)    dy -= VELOCIDADE;
  if (estado.teclas.down)  dy += VELOCIDADE;

  // Move eixo X
  if (dx !== 0) {
    const nx = estado.personagem.x + dx;
    if (!colideComParede(nx, estado.personagem.y)) {
      estado.personagem.x = nx;
    }
  }
  // Move eixo Y
  if (dy !== 0) {
    const ny = estado.personagem.y + dy;
    if (!colideComParede(estado.personagem.x, ny)) {
      estado.personagem.y = ny;
    }
  }
}

// ---------- Renderização ----------
function desenhar() {
  ctx.fillStyle = '#2d5a2d';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  if (!estado.carregado) return;

  // Câmera centralizada no personagem
  const camX = estado.personagem.x + TILE / 2 - CANVAS_W / 2;
  const camY = estado.personagem.y + TILE / 2 - CANVAS_H / 2;

  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      const bloco = estado.mapa[lin][col];
      const px = col * TILE - camX;
      const py = lin * TILE - camY;

      let cor = null;
      if (CORES[bloco]) cor = CORES[bloco];
      else if (bloco.match(/[A-Z]/) && bloco !== 'P') cor = '#ff3333';   // portais
      else if (bloco.match(/[a-z]/))                   cor = '#00b400';   // perguntas

      if (cor) {
        ctx.fillStyle = cor;
        ctx.fillRect(px, py, TILE, TILE);
      }
    }
  }

  // Personagem (quadrado azul por enquanto)
  const ppx = estado.personagem.x - camX;
  const ppy = estado.personagem.y - camY;
  ctx.fillStyle = '#3366ff';
  ctx.fillRect(ppx + 2, ppy + 2, TILE - 4, TILE - 4);

  // Atualiza HUD
  hud.textContent = `Pontos: ${estado.pontuacao}`;
}

// ---------- Loop principal ----------
let ultimoTempo = 0;
function loop(tempo) {
  const delta = tempo - ultimoTempo;
  if (delta >= 16) {                 // ~60fps
    ultimoTempo = tempo;
    atualizar();
    desenhar();
  }
  requestAnimationFrame(loop);
}

// ---------- Controles: teclado ----------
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

// ---------- Controles: botões na tela (celular) ----------
document.querySelectorAll('#dpad button').forEach(btn => {
  const dir = btn.dataset.dir;
  const ativar   = e => { e.preventDefault(); estado.teclas[dir] = true; };
  const desativar = e => { e.preventDefault(); estado.teclas[dir] = false; };
  btn.addEventListener('touchstart', ativar,    { passive: false });
  btn.addEventListener('touchend',   desativar, { passive: false });
  btn.addEventListener('touchcancel',desativar, { passive: false });
  btn.addEventListener('mousedown',  ativar);
  btn.addEventListener('mouseup',    desativar);
  btn.addEventListener('mouseleave', desativar);
});

// ---------- Inicialização ----------
(async function iniciar() {
  try {
    await carregarMapa('mapa_principal');
    loading.style.display = 'none';
    requestAnimationFrame(loop);
  } catch (erro) {
    loading.textContent = 'Erro: ' + erro.message;
    loading.style.color = '#ff6666';
    console.error(erro);
  }
})();
