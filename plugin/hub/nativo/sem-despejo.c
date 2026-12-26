// Biblioteca carregada antes do programa (LD_PRELOAD) nos processos do OpenCode do orquestrador, no Linux.
// Roda antes do main e faz duas coisas:
//
// 1. Marca o processo como não despejável (PR_SET_DUMPABLE 0): /proc/<pid>/environ, /proc/<pid>/mem e afins passam a
//    pertencer ao root, e outro processo do mesmo usuário não os lê.
// 2. Lê a senha do servidor de um descritor herdado e a põe na variável pedida com setenv. A senha nunca esteve no
//    ambiente inicial do processo, que é o que /proc/<pid>/environ e o `ps e` mostram.
//
// Os processos filhos herdam LD_PRELOAD e ganham a marca; sem as variáveis abaixo, é só isso que acontece neles.
//   BATUTA_SENHA_FD   número do descritor de onde a senha é lida (o lançador escreve a senha e fecha a ponta dele)
//   BATUTA_SENHA_VAR  nome da variável que recebe a senha (OPENCODE_SERVER_PASSWORD)
//   BATUTA_SENHA_EXE  trecho do nome do programa que recebe a senha (opencode); sem ele, o primeiro processo a recebe
// O `opencode` do PATH pode ser um script que chama o programa de verdade (e, antes dele, sed, curl...). Nesses
// processos a senha fica no descritor: posta no ambiente do script, ela iria para o ambiente INICIAL do filho, e lida
// por um auxiliar, não chegaria ao programa.
#define _GNU_SOURCE
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/prctl.h>

// Este processo é o programa que recebe a senha? Vale o nome do executável (sem a pasta), sem diferenciar caixa.
static int batuta_e_o_programa(const char *trecho) {
  if (!trecho || !*trecho) return 1;
  char exe[4096];
  ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
  if (n <= 0) return 0;
  exe[n] = 0;
  const char *base = strrchr(exe, '/');
  base = base ? base + 1 : exe;
  return strcasestr(base, trecho) != 0;
}

__attribute__((constructor)) static void batuta_sem_despejo(void) {
  // Sem a marca não há isolamento: o processo não segue.
  if (prctl(PR_SET_DUMPABLE, 0, 0, 0, 0) != 0) _exit(97);
  const char *fdTxt = getenv("BATUTA_SENHA_FD");
  const char *var = getenv("BATUTA_SENHA_VAR");
  if (!fdTxt || !var || !*fdTxt || !*var) return;
  if (!batuta_e_o_programa(getenv("BATUTA_SENHA_EXE"))) return;
  char nome[128];
  if (strlen(var) >= sizeof(nome)) _exit(98);
  strcpy(nome, var);
  int fd = atoi(fdTxt);
  char senha[512];
  size_t n = 0;
  while (n < sizeof(senha) - 1) {
    ssize_t r = read(fd, senha + n, sizeof(senha) - 1 - n);
    if (r <= 0) break;
    n += (size_t)r;
  }
  close(fd);
  senha[n] = 0;
  unsetenv("BATUTA_SENHA_FD");
  unsetenv("BATUTA_SENHA_VAR");
  unsetenv("BATUTA_SENHA_EXE");
  // Sem senha lida o programa geraria a sua, que o lançador não conhece: melhor não abrir.
  if (!n || setenv(nome, senha, 1) != 0) _exit(98);
  memset(senha, 0, sizeof(senha));
}
