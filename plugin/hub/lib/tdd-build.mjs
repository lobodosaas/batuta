// E5/T8: o que o build confere sobre teste, ligado em stages.mjs (padrão do checarDiff da arquitetura, T5):
//  1. conferirTdd: tarefa que muda código de produto sem teste novo/alterado reprova (salvo `data-sem-teste="motivo"` no plano) e a
//     trava contra teste enfraquecido (test-guard.mjs) sobre o diff da demanda. Determinístico, antes do verify e da revisão.
//  2. suiteDeAceite: roda `team.qualidade.cmd` na raiz da integração (o cmd é relativo à raiz, como o verify.cmd) e, se quebrar,
//     aponta a story dona do teste. Suíte que não executou nenhum teste nunca conta como verde.
import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { git } from './git.mjs';
import { gapsDaSuiteDeAceite } from './regressao.mjs';
import { checarTestes, conferirTesteJunto, semTesteDoDono } from './test-guard.mjs';
import { falhaDeCarga } from './verify-falhas.mjs';
import { comandoQueNaoRoda, resultadoDeConfig } from './falha-config.mjs';

const norm = (f) => String(f || '').replace(/\\/g, '/').replace(/^\.\//, '');
const linhas = (s) => String(s || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Pastas que contam como teste além da heurística de nome: a pasta de aceite do team.json (`qualidade.pasta`). */
export function configDeTeste(team) {
  const pasta = norm(team?.qualidade?.pasta).replace(/\/$/, '');
  const globsTeste = (Array.isArray(team?.testes) ? team.testes : []).map((g) => norm(g)).filter(Boolean); // F35: `testes: [globs]` do team.json
  return { pastasTeste: pasta && pasta !== '.' ? [pasta] : [], globsTeste };
}

const REPRODUCAO = '@reproducao';

/** Arquivos que cada dev commitou nesta demanda (commits `feat(<slug>): dev-N tentativa T`, base..HEAD): `{ 'dev-1': [arquivos] }`. */
export function arquivosPorDev(wt, base, slug) {
  const out = {};
  for (const l of linhas(git(wt, ['log', '--no-merges', '--format=%h%x09%s', `${base}..HEAD`], { permitirFalha: true }))) {
    const [h, ...r] = l.split('\t');
    const assunto = r.join('\t');
    const arqs = () => linhas(git(wt, ['show', '--no-renames', '--name-only', '--format=', h], { permitirFalha: true })).map(norm);
    // O teste de reprodução do bug (commit do hub, provado antes do build) é o teste da correção: vale para todo dev.
    if (assunto.startsWith(`test(${slug}): reproduz o bug`)) { out[REPRODUCAO] = [...new Set([...(out[REPRODUCAO] || []), ...arqs()])]; continue; }
    const m = new RegExp(`^feat\\(${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\): (dev-\\d+)\\b`).exec(assunto);
    if (!m) continue;
    out[m[1]] = [...new Set([...(out[m[1]] || []), ...arqs()])];
  }
  return out;
}

/**
 * @param {string} wt integração; @param {string} base base da demanda; @param {object[]} itensPlano itens do plano da fase (ou todos)
 * @returns {{ estado: 'ok'|'violacoes', gaps: object[], isentos: Array<{ dono: string, motivo: string }> }}
 */
export function conferirTdd(wt, base, slug, team, itensPlano) {
  const cfg = configDeTeste(team);
  const { [REPRODUCAO]: reproducao = [], ...porDev } = arquivosPorDev(wt, base, slug);
  const gaps = []; const isentos = [];
  for (const [dev, arquivos] of Object.entries(porDev)) {
    const r = conferirTesteJunto([...arquivos, ...reproducao], cfg);
    if (r.ok) continue;
    const motivo = semTesteDoDono(itensPlano, dev);
    if (motivo) { isentos.push({ dono: dev, motivo }); continue; }
    const arq = r.codigo[0];
    gaps.push({ dono: dev, tipo: 'sem_teste', arquivo: arq, evidencia: `${arq}:1`, descricao: `código de produto mudou sem teste novo ou alterado (${r.codigo.slice(0, 5).join(', ')}). Escreva o teste junto com o código (TDD). Tarefa que de fato não tem teste: o plano marca a tarefa com data-sem-teste="motivo".` });
  }
  const donoDe = (arquivo) => Object.entries(porDev).find(([, a]) => a.includes(norm(arquivo)))?.[0] || '*';
  const diff = git(wt, ['diff', '-U0', '--no-color', '--no-renames', `${base}...HEAD`], { permitirFalha: true }) || '';
  // W1c: os fontes na base e na branch deixam o test-guard reconhecer teste movido (inteiro, por nome e hash do corpo).
  const raizComum = git(wt, ['merge-base', base, 'HEAD'], { permitirFalha: true }) || base;
  const ler = (ref) => (arquivo) => git(wt, ['show', `${ref}:${norm(arquivo)}`], { permitirFalha: true });
  gaps.push(...checarTestes(diff, { ...cfg, dono: donoDe, lerBase: ler(raizComum), lerBranch: ler('HEAD') }));
  return { estado: gaps.length ? 'violacoes' : 'ok', gaps, isentos };
}

/** Placar da saída do node:test (`ℹ pass N`, `ℹ fail N`, ou `# pass N`): `{ placar: 'N/total' }`, ou `{}` se a saída não traz. */
export function placarDe(texto) {
  const n = (nome) => { const m = new RegExp(`^\\s*(?:ℹ|#)\\s*${nome}\\s+(\\d+)\\s*$`, 'm').exec(String(texto || '')); return m ? Number(m[1]) : null; };
  const pass = n('pass'); const fail = n('fail');
  return pass === null ? {} : { placar: `${pass}/${pass + (fail ?? 0)}` };
}

const MARCA_ARQUIVOS = '{arquivos}';
// O mesmo critério de nome do estágio aceite (aceite.mjs): arquivo de teste tem "test", "spec" ou "aceite" no nome.
const NOME_DE_TESTE = /test|spec|aceite|accept/i;
const entreAspas = (a) => (/^[\w./-]+$/.test(a) ? a : `"${a.replace(/(["\\$`])/g, '\\$1')}"`);

/** Testes da pasta de aceite na integração (versionados e novos, sem os ignorados), em ordem: o que `{arquivos}` vira no build. */
export function testesDaPastaDeAceite(wt, pasta) {
  const p = norm(pasta).replace(/\/$/, '');
  if (!p || p === '.') return [];
  const lista = linhas(git(wt, ['-c', 'core.quotepath=off', 'ls-files', '--cached', '--others', '--exclude-standard', '--', p], { permitirFalha: true })).map(norm);
  return [...new Set(lista)].filter((f) => NOME_DE_TESTE.test(basename(f)) && existsSync(join(wt, f))).sort();
}

/**
 * Suíte de aceite inteira na integração. `rodar(cwd, verify, log)` é o rodarVerifyAsync do stages (trava por máquina incluída).
 * Devolve `null` (passou, ou sem `qualidade`) ou o resultado do estágio (`fail` com gaps; `erro` de ambiente).
 */
export async function suiteDeAceite({ wt, base, tocados, team, log, rodar, evento }) {
  const q = team?.qualidade;
  if (!q?.cmd || !String(q.cmd).trim()) { evento({ estado: 'pulado', motivo: 'team.json sem qualidade.cmd' }); return null; }
  // F15: o cmd do team.json é relativo à raiz do worktree (um glob "tests/aceite/**" não acha nada com cwd na pasta).
  const cwd = wt;
  // O cmd em forma de modelo (`node --test {arquivos}`, o que o adopt sugere) roda aqui com todos os testes da pasta de aceite:
  // a palavra {arquivos} nunca vai ao shell como está (o node respondia "Could not find '{arquivos}'" e o build reprovava).
  let cmd = q.cmd;
  if (cmd.includes(MARCA_ARQUIVOS)) {
    const pasta = norm(q.pasta).replace(/\/$/, '');
    if (!pasta || pasta === '.') {
      evento({ estado: 'config', motivo: 'qualidade.cmd usa {arquivos} sem qualidade.pasta', comando: q.cmd });
      return resultadoDeConfig({ motivo: `a suíte de aceite do team.json não roda (${q.cmd}): o comando usa {arquivos} e falta qualidade.pasta`, gaps: [{ descricao: `team.json → qualidade.cmd ("${q.cmd}") usa {arquivos}, que no build vira a lista dos testes de qualidade.pasta, e o team.json não tem qualidade.pasta. Preencha qualidade.pasta (ex.: "tests/aceite") e rode retomar. Não é culpa do dev.` }] });
    }
    const testes = testesDaPastaDeAceite(wt, pasta);
    if (!testes.length) { evento({ estado: 'pulado', motivo: `a pasta de aceite ${pasta} não tem teste: não há suíte para rodar`, comando: q.cmd }); return null; }
    cmd = cmd.split(MARCA_ARQUIVOS).join(testes.map(entreAspas).join(' '));
  }
  const verify = { ...(team.verify || {}), cmd, ...(q.timeout_s ? { timeout_s: q.timeout_s } : {}) };
  delete verify.pastas;
  try { mkdirSync(dirname(log), { recursive: true }); } catch { /* o log é só diagnóstico */ }
  let v = await rodar(cwd, verify, log);
  const texto = (x) => x.completa || x.saida;
  if (v.status === 'fail' && falhaDeCarga(texto(v), tocados, cwd)) {
    const v2 = await rodar(cwd, verify, log.replace(/\.log$/, '-reexec.log'));
    if (v2.status === 'pass') { evento({ estado: 'ok', instavel: true, duracao_s: v2.duracao_s ?? 0, comando: q.cmd, ...placarDe(texto(v2)) }); return null; }
    if (v2.status === 'fail' && falhaDeCarga(texto(v2), tocados, cwd)) {
      evento({ estado: 'infra', motivo: 'sinais de carga duas vezes' });
      return { resultado: 'erro', motivo: `infra: suíte de aceite (${q.cmd}) falhou duas vezes com sinais de carga em testes que o build não tocou; log: ${v2.log || ''}` };
    }
    v = v2;
  }
  if (v.status === 'pass' && placarDe(texto(v)).placar === '0/0') {
    const motivo = 'a suíte de aceite não executou nenhum teste';
    evento({ estado: 'sem_testes', duracao_s: v.duracao_s ?? 0, comando: q.cmd, placar: '0/0', motivo });
    return { resultado: 'fail', motivo: `${motivo} (${q.cmd}); log: ${v.log || ''}`, gaps: [{ dono: '*', tipo: 'aceite_sem_testes', descricao: `${motivo}: o comando "${q.cmd}" rodou na raiz do projeto e saiu com 0 testes. Confira o glob/caminho de qualidade.cmd e que os testes de aceite existem. Pode não ser seu: se o comando está certo, o teste de aceite está faltando.${v.log ? ` Log: ${v.log}.` : ''}`, evidencia: q.cmd }] };
  }
  if (v.status === 'pass' || v.status === 'sem_verify') { evento({ estado: 'ok', duracao_s: v.duracao_s ?? 0, comando: q.cmd, ...placarDe(texto(v)) }); return null; }
  if (v.status === 'timeout') { evento({ estado: 'timeout' }); return { resultado: 'erro', ambiente: true, motivo: 'suíte de aceite estourou o tempo' }; }
  // W4c: o comando de aceite que nem roda (não achado, script ausente) é erro de configuração do orquestrador, não regressão do dev.
  const naoRoda = comandoQueNaoRoda(v.codigo, texto(v));
  if (naoRoda) {
    evento({ estado: 'config', motivo: naoRoda, comando: q.cmd });
    return resultadoDeConfig({ motivo: `a suíte de aceite do team.json não roda (${q.cmd}): ${naoRoda}`, gaps: [{ descricao: `team.json → qualidade.cmd ("${q.cmd}") não roda na raiz da integração: ${naoRoda}. Log: ${v.log || ''}\nCorrija o comando e rode retomar. Não é culpa do dev.` }] });
  }
  const gaps = gapsDaSuiteDeAceite(wt, base, texto(v), { pasta: '', cmd: q.cmd, log: v.log, ...configDeTeste(team) });
  evento({ estado: 'reprovada', quebrados: gaps.length, regressoes: gaps.filter((g) => g.tipo === 'regressao').length });
  const reg = gaps.filter((g) => g.tipo === 'regressao');
  return { resultado: 'fail', motivo: `suíte de aceite reprovou: ${gaps.map((g) => g.arquivo).filter(Boolean).slice(0, 5).join(', ') || q.cmd}${reg.length ? ` (regressão da story ${[...new Set(reg.map((g) => g.story))].join(', ')})` : ''}`, gaps };
}
