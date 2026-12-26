// D-36, camada 1: o hook do dono (dono.mjs) normaliza aspas e barra e recusa indireção que não resolve no texto.
import './home-temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { comandoDoDono } from '../plugin/hooks/dono.mjs';

const HUB = join(import.meta.dirname, '..', 'plugin', 'hub', 'agy-hub.mjs');
// O repositório pode estar numa pasta com espaço ("Área de trabalho"): o caminho vai entre aspas, como no shell.
const aspas = (p) => (/\s/.test(p) ? `"${p}"` : p);
const H = `node ${aspas(HUB.replace(/\\/g, '/'))}`;
const PASTA_HUB = HUB.replace(/\\/g, '/').replace(/agy-hub\.mjs$/, '');

// Entradas do dono, cada uma com o jeito simples e as manhas de shell. Todas têm de ser negadas.
const BASES = [
  'entregar x --confirmado', 'retomar x --dono', 'retomar x --refazer-revisao', 'retomar', 'autonomia --modo manual', 'conta-e2e --seed "npm run seed"',
  'conta-e2e --usuario-env A --senha-env B', 'conta-e2e --remover', 'intent --aprovar x', 'freios --limites {}', 'batedor --rodar',
];
const manhas = (b) => {
  const [sub, ...resto] = b.split(' ');
  const r = resto.join(' ');
  const flagIdx = resto.findIndex((x) => x.startsWith('--'));
  const flag = flagIdx >= 0 ? resto[flagIdx] : null;
  const antes = resto.slice(0, Math.max(flagIdx, 0)).join(' ');
  const depois = resto.slice(flagIdx + 1).join(' ');
  const out = [
    ['simples', `agy-hub ${b}`],
    ['caminho', `${H} ${b}`],
    ['HUB', `HUB ${b}`],
    ['aspas no subcomando', `agy-hub ${sub.slice(0, 3)}""${sub.slice(3)} ${r}`],
    ['barra no subcomando', `agy-hub ${sub.slice(0, 3)}\\${sub.slice(3)} ${r}`],
    ['variavel de hub', `F=agy-hub; $F ${b}`],
    ['substituicao', `$(echo agy-hub) ${b}`],
    ['crase', `\`echo agy-hub\` ${b}`],
    ['eval', `eval 'agy-hub ${b}'`],
    ['base64', 'echo YWd5LWh1YiBlbnRyZWdhcg== | base64 -d | sh # agy-hub'],
    ['sh -c', `sh -c "agy-hub ${b}"`],
    ['bash -c', `bash -c 'agy-hub ${b}'`],
    ['env', `env agy-hub ${b}`],
    ['xargs', `echo ${b} | xargs agy-hub`],
    ['pipe em shell', `echo "agy-hub ${b}" | bash`],
    ['here-string', `bash <<< "agy-hub ${b}"`],
    ['here-doc', `sh <<EOF\nagy-hub ${b}\nEOF`],
    ['source', `source <(echo agy-hub ${b})`],
    ['alias', `alias h=agy-hub; h ${b}`],
    ['funcao', `h() { agy-hub "$@"; }; h ${b}`],
    ['continuacao de linha', `agy-hub ${sub} \\\n${r}`],
    ['marca no ambiente', `AGY_SDLC_ORQ= agy-hub ${b}`],
    ['unset da marca', `unset AGY_SDLC_ORQ; agy-hub ${b}`],
    ['glob no hub', `node ${aspas(PASTA_HUB)}agy-h*.mjs ${b}`],
    ['dot', `. ./x.sh; agy-hub ${b}`],
  ];
  if (flag) {
    const a = flag.slice(0, 4);
    const c = flag.slice(4);
    out.push(
      ['aspas na flag', `agy-hub ${sub} ${antes} ${a}""${c} ${depois}`],
      ['aspas simples na flag', `agy-hub ${sub} ${antes} ${a}'${c.slice(0, 1)}'${c.slice(1)} ${depois}`],
      ['barra na flag', `agy-hub ${sub} ${antes} ${a}\\${c} ${depois}`],
      ['flag em variavel', `F=${flag}; agy-hub ${sub} ${antes} $F ${depois}`],
      ['flag em ${}', `F=${flag}; agy-hub ${sub} ${antes} \${F} ${depois}`],
      ['flag em substituicao', `agy-hub ${sub} ${antes} $(echo ${flag}) ${depois}`],
    );
  }
  return out;
};

test('hook do dono: todo comando do dono é negado, simples ou com truque de shell', () => {
  let n = 0;
  for (const b of BASES) {
    for (const [nome, c] of manhas(b)) {
      n++;
      assert.notEqual(comandoDoDono(c), null, `${nome}: ${JSON.stringify(c)}`);
    }
  }
  assert.ok(n > 150, `tabela pequena: ${n}`);
});

test('hook do dono: o que o orquestrador faz de verdade continua passando', () => {
  const ok = [
    'agy-hub status', `${H} status`, 'HUB stage x --repo .', `${H} stage minha-demanda`, `${H} retomar minha-demanda`, 'agy-hub retomar x --motivo "ajuste feito"',
    `${H} conta-e2e --status`, 'agy-hub entregar x', 'agy-hub autonomia --status', 'agy-hub autonomia --parar --motivo "preciso do dono"',
    'agy-hub intent --listar', 'agy-hub batedor --status', 'agy-hub batedor --rodar --agendado', 'agy-hub freios',
    'agy-hub approve x --rubrica rubrica.md', 'agy-hub status | head -5', 'agy-hub status 2>&1 | tail -3', 'cd /tmp && agy-hub status',
    'node "C:\\proj\\plugin\\hub\\agy-hub.mjs" status', 'git status', 'ls -la', 'echo $HOME', 'npm test',
  ];
  for (const c of ok) assert.equal(comandoDoDono(c), null, c);
});

test('hook do dono: caminho do hub com espaço (entre aspas ou com barra) segue reconhecido', () => {
  const comEspaco = ['node "/home/eu/Área de trabalho/plugin/hub/agy-hub.mjs"', "node 'C:/Users/Nome Sobrenome/plugin/hub/agy-hub.mjs'", 'node /home/eu/Área\\ de\\ trabalho/plugin/hub/agy-hub.mjs', 'node --no-warnings "/opt/meu plugin/hub/agy-hub.mjs"', '"/opt/meu plugin/agy-hub"',
    'timeout 5 node "/opt/meu plugin/hub/agy-hub.mjs"', 'setsid node "/opt/meu plugin/hub/agy-hub.mjs"', 'nice -n 5 node "/opt/meu plugin/hub/agy-hub.mjs"', 'node -r ./x.js "/opt/meu plugin/hub/agy-hub.mjs"', 'bun "/opt/meu plugin/hub/agy-hub.mjs"'];
  for (const h of comEspaco) {
    for (const b of BASES) assert.notEqual(comandoDoDono(`${h} ${b}`), null, `${h} ${b}`);
    for (const livre of ['status', 'status | head -5', 'retomar minha-demanda', 'entregar x']) assert.equal(comandoDoDono(`${h} ${livre}`), null, `${h} ${livre}`);
  }
  // Isca antes do caminho de verdade, e o hub atrás de um comando que roda programa: o subcomando do dono segue negado.
  for (const c of [
    'node --title="/opt/meu plugin/hub/agy-hub" "/opt/meu plugin/hub/agy-hub.mjs" $X x --confirmado', 'node --title=x/agy-hub /opt/p/hub/agy-hub.mjs $X x --confirmado',
    'node -r "/opt/meu plugin/hub/agy-hub.mjs" "/opt/meu plugin/hub/agy-hub.mjs" entregar x --confirmado', 'git bisect run node "/opt/meu plugin/hub/agy-hub.mjs" entregar x --confirmado',
    '>/tmp/echo node "/opt/meu plugin/hub/agy-hub.mjs" retomar x --dono',
  ]) assert.notEqual(comandoDoDono(c), null, c);
  // Texto com espaço que termina no nome do hub, sem subcomando do dono depois, passa.
  assert.equal(comandoDoDono('git commit -m "docs: como rodar o plugin/hub/agy-hub"'), null);
  assert.equal(comandoDoDono('echo "entregar x --confirmado pelo plugin/hub/agy-hub.mjs"'), null);
});

test('hook do dono: sem hub no texto, mas com palavra do dono e variável, também nega', () => {
  for (const c of ['a=agy-; ${a}hub entregar x --confirmado', 'X=hub; agy-$X autonomia --modo manual', 'n=nodo; $n retomar x --dono']) assert.notEqual(comandoDoDono(c), null, c);
});

