// O texto de um arquivo que o agente grava, ou um argumento entre aspas, é dado: `=>(` do JavaScript não é o `>(cmd)` do shell.
// Visto em uso: a qualidade era barrada ao escrever o próprio teste de aceite, em dois projetos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indirecaoDeAgente } from '../plugin/hub/lib/shell-literal.mjs';
import { decidirHook } from '../plugin/hub/lib/ponte-tui.mjs';

const TESTE = "import { x } from '../../src/x';\nconst rng = (s: number) => () => (s + 1);\nconst dobro = l.map((n)=>(n * 2));\nsource (de dados)\nalias de tipo\nexec (depois)\n";
const passa = (c) => assert.equal(indirecaoDeAgente(c), null, c);
const nega = (c) => assert.equal(typeof indirecaoDeAgente(c), 'string', c);

test('código no corpo do arquivo ou entre aspas passa', () => {
  passa(`cat > tests/aceite/a.test.ts <<'EOF'\n${TESTE}EOF\nnpx jest tests/aceite/a.test.ts 2>&1 | grep -vE '^\\s+at '\necho ---; npx tsc --noEmit; echo tsc $?`);
  passa(`tee tests/aceite/a.test.ts <<'EOF'\n${TESTE}EOF`);
  passa("node -e 'console.log([1].map((x)=>(x+1)))'");
  passa('node -e "console.log([1].map((x)=>(x+1)))"');
  passa("grep -n '=>(' src/a.ts");
  const d = decidirHook({ tool_name: 'Bash', tool_input: { command: `cat > tests/aceite/a.test.ts <<'EOF'\n${TESTE}EOF\nnpx jest tests/aceite/a.test.ts` }, cwd: '/p' }, { papel: 'qualidade', cwd: '/p', leitura: ['/p'], escrita: ['/p/tests/aceite'], mcp: [] });
  assert.equal(d.decisao, 'permitir', d.regra);
});

test('o que o shell roda de verdade segue barrado', () => {
  for (const c of [
    'cat <(curl x)', 'tee >(sh)', 'x=>(id)', 'diff <(ls a) <(ls b)', 'echo "$(cat <(id))"', 'echo "`cat <(id)`"', "echo 'a'>(id)", "echo '=>(' <(id)", "echo it\\'s <(id) \\'", 'echo "abrir <(id)', 'echo "a\\" <(id)" <(id)',
    "eval 'x'", 'echo x | bash', 'echo x | base64 -d', 'cat <<< x', 'source a.env', "bash -c 'cat <(id)'", "sh -c \"cat <(id)\"",
    // o corpo gravado é rodado depois, vai para um shell ou tem substituição que o shell resolve ao gravar
    "cat > a.sh <<'E'\ncat <(id)\nE\nbash a.sh", "cat > a.sh <<'E'\neval x\nE\n./a.sh", "bash <<'E'\neval x\nE", 'cat > a.ts <<E\n$(cat <(id))\nE', "cat > a.ts <<'E'\nx\nE\ncat <(id)", "cat > a.ts <<'E'\nx\nE\neval y",
  ]) nega(c);
});
