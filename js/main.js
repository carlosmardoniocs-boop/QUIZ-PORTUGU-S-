// ============================================================
// Criaturas do Sertão — portais com anti-loop, sorteio e zoom
// ============================================================

const TILE = 40;
const VELOCIDADE = 4;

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
  escala: 1,                 // fator de zoom atual
  emTransicao: false,
  cooldownPortal: 0,         // ms — bloqueia re-disparo após troca
  tileAnterior: null,        // { lin, col } do último frame
  pilhaRetorno: [],
};

// ============================================================
// Redimensionamento — sem travar proporção; zoom adaptativo
// ============================================================
function redimensionarCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const winW = window.innerWidth;
  const winH = window.innerHeight;

  canvas.style.width  = winW + 'px';
  canvas.style.height = winH + 'px';
  canvas.width  = Math.floor(winW * dpr);
  canvas.height = Math.floor(winH * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  estado.larguraView = winW;
  estado.alturaView  = winH;

  // Zoom: em retrato, aumenta pra não ficar "vazio".
  // Base: ~12 tiles de largura visível. Paisagem: ~16 tiles.
  const ehRetrato = winH > winW;
  const tilesVisiveis = ehRetrato ? 9 : 16;
  estado.escala = Math.max(1, (winW / tilesVisiveis) / TILE);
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
  estado.carregado = true;
}

// ============================================================
// Descobre se existe mapa_<letra>.txt, mapa_<letra>2.txt, etc.
// Devolve lista de nomes disponíveis (sem .txt).
// ============================================================
async function mapasDisponiveisParaLetra(letra) {
  const candidatos = [`mapa_${letra}`];
  // Verifica até mapa_<letra>9
  for (let i = 2; i <= 9; i++) candidatos.push(`mapa_${letra}${i}`);

  const existentes = [];
  for (const c of candidatos) {
    try {
      const r = await fetch(`mapas/${c}.txt`, { method: 'HEAD' });
      if (r.ok) existentes.push(c);
    } catch { /* ignora */ }
  }
  return existentes;
}

// ============================================================
// Encontra um @ (spawn inicial)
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
// Escolhe célula de spawn adjacente a um portal.
// Regras:
//  - Deve ser chão livre ('.', 'P', '@', ou qualquer minúscula)
//  - Não pode ser portal (maiúscula) nem parede
//  - Prefere a direção com MAIS células livres consecutivas
//  - Se várias direções empatarem, escolhe aleatoriamente entre elas
// ============================================================
function escolherSpawnAdjacente(letra) {
  // Coleta todas as posições da letra
  const posicoes = [];
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === letra) posicoes.push({ lin, col });
    }
  }
  if (posicoes.length === 0) return null;

  // Se várias posições da mesma letra, escolhe a que tiver mais espaço
  let melhor = null, melhorScore = -1;
  for (const p of posicoes) {
    const dirs = [
      { dl: -1, dc: 0 }, { dl: 1, dc: 0 }, { dl: 0, dc: -1 }, { dl: 0, dc: 1 },
    ];
    const candidatos = [];
    for (const d of dirs) {
      const nl = p.lin + d.dl, nc = p.col + d.dc;
      if (nl < 0 || nl >= estado.mapa.length) continue;
      if (nc < 0 || nc >= estado.mapa[nl].length) continue;
      const bloco = estado.mapa[nl][nc];
      const livre = bloco === '.' || bloco === 'P' || bloco === '@' || /[a-z]/.test(bloco);
      if (!livre) continue;

      // Mede espaço livre consecutivo nessa direção (até 4 tiles)
      let espaco = 0;
      for (let k = 1; k <= 4; k++) {
        const ll = p.lin + d.dl * k, cc = p.col + d.dc * k;
        if (ll < 0 || ll >= estado.mapa.length) break;
        if (cc < 0 || cc >= estado.mapa[ll].length) break;
        const b = estado.mapa[ll][cc];
        if (b === '#' || b === '*' || b === '§') break;
        if (/[A-Z]/.test(b) && b !== 'P') break; // não atravessa outro portal
        espaco++;
      }
      candidatos.push({ lin: nl, col: nc, espaco });
    }
    if (candidatos.length === 0) continue;

    // Ordena por espaço decrescente
    candidatos.sort((a, b) => b.espaco - a.espaco);
    const score = candidatos[0].espaco;

    // Empate: sorteia entre os de mesmo score
    const top = candidatos.filter(c => c.espaco === score);
    const escolhido = top[Math.floor(Math.random() * top.length)];

    if (score > melhorScore) {
      melhorScore = score;
      melhor = escolhido;
    }
  }
  return melhor;
}

// ============================================================
// Colisão
// ============================================================
function colideComParede(px, py) {
  const cantos = [
    [px, py], [px + TILE - 1, py],
    [px, py + TILE - 1], [px + TILE - 1, py + TILE - 1],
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

function ehPortal(letra) {
  return /[A-Z]/.test(letra) && !NAO_PORTAIS.has(letra);
}

// ============================================================
// Transição visual
// ============================================================
async function transicionar(fn) {
  if (estado.emTransicao) return;
  estado.emTransicao = true;
  fade.classList.add('ativo');
  await new Promise(r => setTimeout(r, 350));
  await fn();
  await new Promise(r => setTimeout(r, 100));
  fade.classList.remove('ativo');
  estado.emTransicao = false;
  estado.cooldownPortal = performance.now() + 500;
}

// ============================================================
// Entrar em portal
// ============================================================
async function entrarPortal(letra) {
  // Encontra mapas disponíveis para essa letra
  const opcoes = await mapasDisponiveisParaLetra(letra);
  if (opcoes.length === 0) {
    console.warn(`Portal ${letra}: nenhum mapa_${letra}*.txt encontrado`);
    return;
  }

  // Sorteia entre os disponíveis
  const destino = opcoes[Math.floor(Math.random() * opcoes.length)];

  // Salva retorno ANTES de carregar
  const retorno = {
    mapa: estado.nomeMapa,
    x: estado.personagem.x,
    y: estado.personagem.y,
  };

  // Carrega destino para achar spawn (sem trocar ainda)
  const mapaAnterior = estado.mapa;
  const nomeAnterior = estado.nomeMapa;

  try {
    await carregarMapa(destino);
    const spawn = escolherSpawnAdjacente(letra);
    if (!spawn) {
      estado.mapa = mapaAnterior;
      estado.nomeMapa = nomeAnterior;
      console.warn(`Portal ${letra}: mapa ${destino}.txt não tem '${letra}' com chão adjacente`);
      return;
    }

    estado.pilhaRetorno.push(retorno);

    await transicionar(async () => {
      // personagem já está no mapa destino
      estado.personagem.x = spawn.col * TILE;
      estado.personagem.y = spawn.lin * TILE;
      estado.tileAnterior = { lin: spawn.lin, col: spawn.col };
    });
  } catch (e) {
    estado.mapa = mapaAnterior;
    estado.nomeMapa = nomeAnterior;
    console.error(e);
  }
}

// ============================================================
// Sair pelo mesmo portal — volta ao ponto exato de entrada
// ============================================================
async function sairPortal() {
  if (estado.pilhaRetorno.length === 0) return;
  const retorno = estado.pilhaRetorno.pop();

  await transicionar(async () => {
    await carregarMapa(retorno.mapa);
    estado.personagem.x = retorno.x;
    estado.personagem.y = retorno.y;
    const t = tileAtual();
    estado.tileAnterior = { lin: t.lin, col: t.col };
  });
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

  // ---------- Portal só dispara ao ENTRAR na célula ----------
  if (performance.now() < estado.cooldownPortal) return;

  const { lin, col } = tileAtual();
  if (lin < 0 || lin >= estado.mapa.length) return;
  if (col < 0 || col >= estado.mapa[lin].length) return;

  const letra = estado.mapa[lin][col];

  const mudouDeTile = !estado.tileAnterior
    || estado.tileAnterior.lin !== lin
    || estado.tileAnterior.col !== col;

  if (mudouDeTile && ehPortal(letra)) {
    if (estado.nomeMapa.startsWith(`mapa_${letra}`)) {
      sairPortal();
    } else {
      entrarPortal(letra);
    }
  }

  estado.tileAnterior = { lin, col };
}

// ============================================================
// Render
// ============================================================
function desenhar() {
  const W = estado.larguraView;
  const H = estado.alturaView;
  const s = estado.escala;

  ctx.fillStyle = '#2d5a2d';
  ctx.fillRect(0, 0, W, H);
  if (!estado.carregado) return;

  const mapaW = (estado.mapa[0]?.length ?? 0) * TILE * s;
  const mapaH = estado.mapa.length * TILE * s;

  let camX = estado.personagem.x * s + (TILE * s) / 2 - W / 2;
  let camY = estado.personagem.y * s + (TILE * s) / 2 - H / 2;

  if (mapaW <= W) camX = (mapaW - W) / 2;
  else camX = Math.max(0, Math.min(camX, mapaW - W));

  if (mapaH <= H) camY = (mapaH - H) / 2;
  else camY = Math.max(0, Math.min(camY, mapaH - H));

  const ts = TILE * s;
  const colIni = Math.max(0, Math.floor(camX / ts) - 1);
  const colFim = Math.min(estado.mapa[0]?.length ?? 0, Math.ceil((camX + W) / ts) + 1);
  const linIni = Math.max(0, Math.floor(camY / ts) - 1);
  const linFim = Math.min(estado.mapa.length, Math.ceil((camY + H) / ts) + 1);

  for (let lin = linIni; lin < linFim; lin++) {
    for (let col = colIni; col < colFim; col++) {
      if (col >= estado.mapa[lin].length) continue;
      const bloco = estado.mapa[lin][col];
      const px = col * ts - camX;
      const py = lin * ts - camY;

      let cor = null;
      if (CORES[bloco]) cor = CORES[bloco];
      else if (bloco.match(/[A-Z]/) && bloco !== 'P') cor = '#ff3333';
      else if (bloco.match(/[a-z]/))                    cor = '#00b400';

      if (cor) {
        ctx.fillStyle = cor;
        ctx.fillRect(px, py, ts, ts);
      }
    }
  }

  // Personagem
  const ppx = estado.personagem.x * s - camX;
  const ppy = estado.personagem.y * s - camY;
  ctx.fillStyle = '#3366ff';
  ctx.fillRect(ppx + 2, ppy + 2, ts - 4, ts - 4);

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
// Entradas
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
      estado.tileAnterior = { lin: spawn.lin, col: spawn.col };
    }
    loading.style.display = 'none';
    requestAnimationFrame(loop);
  } catch (erro) {
    loading.textContent = 'Erro: ' + erro.message;
    loading.style.color = '#ff6666';
    console.error(erro);
  }
})();