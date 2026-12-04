// ============================================================
// Criaturas do Sertão — perguntas + portais + spawn corrigido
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
  escala: 1,
  emTransicao: false,
  cooldownPortal: 0,
  cooldownPergunta: 0,
  tileAnterior: null,
  pilhaRetorno: [],
  perguntaAberta: false,
  respondidas: new Set(),   // letras já acertadas — não reperguntam
};

// ============================================================
// Redimensionamento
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
// Largura REAL do mapa (maior linha)
// ============================================================
function larguraMapa() {
  let max = 0;
  for (const linha of estado.mapa) if (linha.length > max) max = linha.length;
  return max;
}

// ============================================================
// Lista mapas disponíveis para uma letra (mapa_A, mapa_A2...)
// ============================================================
async function mapasDisponiveisParaLetra(letra) {
  const candidatos = [`mapa_${letra}`];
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
// Spawn inicial (@)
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
// Spawn adjacente a uma letra (portal)
// - Aceita apenas chão puro ('.') e 'P' se preferir? Vou aceitar
//   apenas '.' e 'P' — não aceita outra letra, parede ou pergunta
// - Mede espaço livre consecutivo na direção
// - Empate → sorteio
// ============================================================
function escolherSpawnAdjacente(letra) {
  const posicoes = [];
  for (let lin = 0; lin < estado.mapa.length; lin++) {
    for (let col = 0; col < estado.mapa[lin].length; col++) {
      if (estado.mapa[lin][col] === letra) posicoes.push({ lin, col });
    }
  }
  if (posicoes.length === 0) return null;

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
      // Só chão puro ou P
      if (bloco !== '.' && bloco !== 'P') continue;

      let espaco = 0;
      for (let k = 1; k <= 4; k++) {
        const ll = p.lin + d.dl * k, cc = p.col + d.dc * k;
        if (ll < 0 || ll >= estado.mapa.length) break;
        if (cc < 0 || cc >= estado.mapa[ll].length) break;
        const b = estado.mapa[ll][cc];
        if (b !== '.' && b !== 'P') break;
        espaco++;
      }
      candidatos.push({ lin: nl, col: nc, espaco });
    }
    if (candidatos.length === 0) continue;

    candidatos.sort((a, b) => b.espaco - a.espaco);
    const top = candidatos.filter(c => c.espaco === candidatos[0].espaco);
    const escolhido = top[Math.floor(Math.random() * top.length)];

    if (escolhido.espaco > melhorScore) {
      melhorScore = escolhido.espaco;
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
function ehPergunta(letra) {
  return /[a-z]/.test(letra);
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
// Portais
// ============================================================
async function entrarPortal(letra) {
  const opcoes = await mapasDisponiveisParaLetra(letra);
  if (opcoes.length === 0) {
    console.warn(`Portal ${letra}: nenhum mapa_${letra}*.txt encontrado`);
    return;
  }
  const destino = opcoes[Math.floor(Math.random() * opcoes.length)];

  const retorno = {
    mapa: estado.nomeMapa,
    x: estado.personagem.x,
    y: estado.personagem.y,
  };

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
// Carregar pergunta do txt
// ============================================================
async function carregarPergunta(letra) {
  try {
    const r = await fetch(`perguntas/${letra}.txt`);
    if (!r.ok) return null;
    const texto = await r.text();
    const linhas = texto.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (linhas.length < 6) return null;

    const pergunta = linhas[0];
    const alternativas = linhas.slice(1, 5);
    const corretaTxt = linhas[5].toLowerCase().replace('correta:', '').trim();
    const correta = parseInt(corretaTxt, 10);
    if (isNaN(correta)) return null;
    return { pergunta, alternativas, correta };
  } catch (e) {
    console.error(e);
    return null;
  }
}

// ============================================================
// Abre o overlay de pergunta
// ============================================================
async function abrirPergunta(letra) {
  if (estado.perguntaAberta) return;
  const dados = await carregarPergunta(letra);
  if (!dados) {
    console.warn(`Pergunta ${letra}.txt não encontrada ou mal formatada`);
    return;
  }
  estado.perguntaAberta = true;

  const overlay = document.getElementById('quiz');
  overlay.innerHTML = '';

  const card = document.createElement('div');
  card.className = 'quiz-card';

  const titulo = document.createElement('div');
  titulo.className = 'quiz-titulo';
  titulo.textContent = dados.pergunta;
  card.appendChild(titulo);

  const lista = document.createElement('div');
  lista.className = 'quiz-alternativas';

  const letras = ['A', 'B', 'C', 'D'];
  dados.alternativas.forEach((alt, idx) => {
    const btn = document.createElement('button');
    btn.className = 'quiz-btn';
    btn.innerHTML = `<span class="quiz-letra">${letras[idx]}</span> ${alt}`;
    btn.addEventListener('click', () => responder(idx, dados.correta, letra, overlay, card));
    lista.appendChild(btn);
  });
  card.appendChild(lista);
  overlay.appendChild(card);
  overlay.style.display = 'flex';
}

// ============================================================
// Verifica resposta
// ============================================================
function responder(idx, correta, letra, overlay, card) {
  const botoes = card.querySelectorAll('.quiz-btn');
  botoes.forEach((b, i) => {
    b.disabled = true;
    if (i === correta) b.classList.add('correta');
    if (i === idx && idx !== correta) b.classList.add('errada');
  });

  const feedback = document.createElement('div');
  feedback.className = 'quiz-feedback';
  feedback.textContent = (idx === correta) ? '✓ Correto!' : '✗ Tente novamente em outra visita';
  card.appendChild(feedback);

  setTimeout(() => {
    overlay.style.display = 'none';
    estado.perguntaAberta = false;
    estado.cooldownPergunta = performance.now() + 800;

    if (idx === correta) {
      estado.respondidas.add(letra);
      // Remove a letra do mapa
      for (let lin = 0; lin < estado.mapa.length; lin++) {
        for (let col = 0; col < estado.mapa[lin].length; col++) {
          if (estado.mapa[lin][col] === letra) {
            estado.mapa[lin][col] = '.';
            // Remove barreiras '*' adjacentes (cima, baixo, esq, dir)
            const dirs = [[-1,0],[1,0],[0,-1],[0,1]];
            for (const [dl, dc] of dirs) {
              const nl = lin + dl, nc = col + dc;
              if (nl < 0 || nl >= estado.mapa.length) continue;
              if (nc < 0 || nc >= estado.mapa[nl].length) continue;
              if (estado.mapa[nl][nc] === '*') estado.mapa[nl][nc] = '.';
            }
          }
        }
      }
      estado.pontuacao += 1;
    }
  }, 1200);
}

// ============================================================
// Update
// ============================================================
function atualizar() {
  if (!estado.carregado || estado.emTransicao || estado.perguntaAberta) return;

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

  // ---------- Gatilhos ao ENTRAR em célula ----------
  const { lin, col } = tileAtual();
  if (lin < 0 || lin >= estado.mapa.length) return;
  if (col < 0 || col >= estado.mapa[lin].length) return;

  const letra = estado.mapa[lin][col];
  const mudouDeTile = !estado.tileAnterior
    || estado.tileAnterior.lin !== lin
    || estado.tileAnterior.col !== col;

  const agora = performance.now();

  // Portal
  if (mudouDeTile && ehPortal(letra) && agora >= estado.cooldownPortal) {
    if (estado.nomeMapa.startsWith(`mapa_${letra}`)) {
      sairPortal();
    } else {
      entrarPortal(letra);
    }
  }

  // Pergunta (minúscula) — só abre se ainda não respondida e cooldown ok
  if (mudouDeTile && ehPergunta(letra)
      && !estado.respondidas.has(letra)
      && agora >= estado.cooldownPergunta) {
    abrirPergunta(letra);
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

  const mapaW = larguraMapa() * TILE * s;
  const mapaH = estado.mapa.length * TILE * s;

  let camX = estado.personagem.x * s + (TILE * s) / 2 - W / 2;
  let camY = estado.personagem.y * s + (TILE * s) / 2 - H / 2;

  if (mapaW <= W) camX = (mapaW - W) / 2;
  else camX = Math.max(0, Math.min(camX, mapaW - W));

  if (mapaH <= H) camY = (mapaH - H) / 2;
  else camY = Math.max(0, Math.min(camY, mapaH - H));

  const ts = TILE * s;
  const colIni = Math.max(0, Math.floor(camX / ts) - 1);
  const colFim = Math.min(larguraMapa(), Math.ceil((camX + W) / ts) + 1);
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
  if (estado.perguntaAberta) return;
  const dir = mapaTeclas[e.key];
  if (dir) { estado.teclas[dir] = true; e.preventDefault(); }
});
window.addEventListener('keyup', e => {
  const dir = mapaTeclas[e.key];
  if (dir) { estado.teclas[dir] = false; e.preventDefault(); }
});

document.querySelectorAll('#dpad button').forEach(btn => {
  const dir = btn.dataset.dir;
  const ativar    = e => { e.preventDefault(); if (!estado.perguntaAberta) estado.teclas[dir] = true; };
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