// ============================================================
// Criaturas do Sertão — layout correto + portais entre mapas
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

// ---------- Estado ----------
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
  ultimaLetraPortal: '',   // evita re-disparar ao pisar no mesmo portal
};

// ============================================================
// Redimensionamento — trava proporção 16:9
// ============================================================
function redimensionarCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const winW = window.innerWidth;
  const winH = window.innerHeight;

  // Ajusta canvas à maior caixa 16:9 que cabe na tela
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
// Carregar mapa
// ============================================================
async function carregarMapa(nome) {
  const url = `mapas/${nome}.txt`;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`Mapa não encontrado: ${url}`);
  const texto = await resposta.text();
  const linhas = texto.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.length > 0);
  estado.mapa = linhas.map(l => l.split(''));
  estado.nomeMapa = nome;

  // Spawn: procura @ ; se não achar, usa a letra do mapa (ex.: mapa_A → 'A')
  let achouSpawn = false;
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === '@') {
        estado.personagem.x = col * TILE;
        estado.personagem.y = lin * TILE;
        estado.mapa[lin][col] = '.';
        achouSpawn = true;
        break;
      }
    }
    if (achouSpawn) break;
  }

  // Se mapa começa com "mapa_X", reposiciona sobre o X correspondente
  if (!achouSpawn && nome.startsWith('mapa_')) {
    const letra = nome.replace('mapa_', '');
    for (let lin = 0; lin < estado.mapa.length; lin++) {
      for (let col = 0; col < estado.mapa[lin].length; col++) {
        if (estado.mapa[lin][col] === letra) {
          estado.personagem.x = col * TILE;
          estado.personagem.y = lin * TILE;
          break;
        }
      }
    }
  }

  estado.carregado = true;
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

// ============================================================
// Posição atual do personagem em coordenadas de tile
// ============================================================
function tileAtual() {
  return {
    col: Math.floor((estado.personagem.x + TILE / 2) / TILE),
    lin: Math.floor((estado.personagem.y + TILE / 2) / TILE),
  };
}

// ============================================================
// Transição de mapa com fade
// ============================================================
async function trocarMapa(nomeDestino) {
  if (estado.emTransicao) return;
  estado.emTransicao = true;

  fade.classList.add('ativo');
  await new Promise(r => setTimeout(r, 380));

  try {
    await carregarMapa(nomeDestino);
    // Se o mapa destino for mapa_X, procura a letra X pra spawnar perto dela
    // (já tratado em carregarMapa)
  } catch (e) {
    console.error('Falha ao trocar mapa:', e);
  }

  await new Promise(r => setTimeout(r, 120));
  fade.classList.remove('ativo');
  estado.emTransicao = false;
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
  if (lin >= 0 && lin < estado.mapa.length && col >= 0 && col < estado.mapa[lin].length) {
    const letra = estado.mapa[lin][col];
    if (/[A-Z]/.test(letra) && letra !== 'P' && letra !== 'U' && letra !== 'V'
        && letra !== 'W' && letra !== 'X' && letra !== 'Y' && letra !== 'Z'
        && letra !== 'T') {
      if (letra !== estado.ultimaLetraPortal) {
        estado.ultimaLetraPortal = letra;
        // Se estamos no mapa_principal, vai para mapa_<letra>.
        // Se já estamos no mapa_<letra> e pisamos na MESMA letra, volta pro principal.
        const destino = (estado.nomeMapa === `mapa_${letra}`)
          ? 'mapa_principal'
          : `mapa_${letra}`;
        trocarMapa(destino);
      }
    } else {
      estado.ultimaLetraPortal = '';
    }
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

  // ---- Câmera clampada às bordas do mapa ----
  const mapaW = (estado.mapa[0]?.length ?? 0) * TILE;
  const mapaH = estado.mapa.length * TILE;

  let camX = estado.personagem.x + TILE / 2 - W / 2;
  let camY = estado.personagem.y + TILE / 2 - H / 2;

  // Se mapa for menor que a tela, centraliza o mapa (não o personagem)
  if (mapaW <= W) camX = (mapaW - W) / 2;
  else camX = Math.max(0, Math.min(camX, mapaW - W));

  if (mapaH <= H) camY = (mapaH - H) / 2;
  else camY = Math.max(0, Math.min(camY, mapaH - H));

  // ---- Só desenha o que está visível ----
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

  // ---- Personagem ----
  const ppx = estado.personagem.x - camX;
  const ppy = estado.personagem.y - camY;
  ctx.fillStyle = '#3366ff';
  ctx.fillRect(ppx + 2, ppy + 2, TILE - 4, TILE - 4);

  hud.textContent = `Mapa: ${estado.nomeMapa} | Pontos: ${estado.pontuacao}`;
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

btnAcao.addEventListener('touchstart', e => { e.preventDefault(); /* reservado */ }, { passive: false });
btnAcao.addEventListener('click',      e => { e.preventDefault(); /* reservado */ });

// ============================================================
// Init
// ============================================================
(async function iniciar() {
  redimensionarCanvas();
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