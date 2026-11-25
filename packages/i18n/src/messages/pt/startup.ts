import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "O E6 Code 2 não conseguiu iniciar",
  "startup.failedBody":
    "{message}\n\nSeus dados locais não foram redefinidos nem sobrescritos. Consulte o guia de solução de problemas para ver os passos de recuperação.",
  "startup.archiveChangedTitle": "Arquivos do E6 Code foram alterados",
  "startup.archiveChangedBody":
    "Outro programa alterou o arquivo app.asar do E6 Code. O E6 Code funciona agora, mas não vai abrir depois que você fechá-lo.\n\nPara reparar, instale o E6 Code novamente. Seus dados locais são mantidos.",
  "startup.archiveChangedDownload": "Baixar E6 Code",
  "startup.filesDamagedBody":
    "Alguns arquivos do E6 Code estão danificados ou faltando.\n\nPara reparar, instale o E6 Code novamente. Seus dados locais são mantidos.",
  "startup.newerDataUpdatingTitle": "Atualizando o E6 Code",
  "startup.newerDataUpdatingBody":
    "Uma versão mais recente do E6 Code salvou seus dados. O E6 Code instala a versão mais recente e depois abre de novo.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataTitle": "Instale o E6 Code mais recente",
  "startup.newerDataBody":
    "Uma versão mais recente do E6 Code salvou seus dados, e esta versão ({version}) não consegue abri-los. Instale a versão mais recente para abrir seus dados.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataDownload": "Baixar E6 Code",
  "startup.newerDataGuide": "Abrir guia",
  "startup.newerDataQuit": "Sair",
  "startup.newerDataNotYetTitle": "Os seus dados são de uma versão mais recente",
  "startup.newerDataNotYetBody":
    "Uma versão mais recente do E6 Code guardou os seus dados e esta versão ({version}) não consegue abri-los. As atualizações ainda não estão disponíveis nesta versão, por isso não há nada para instalar a partir daqui.\n\nEscolha Sair para fechar o E6 Code sem alterar nada e depois abra a versão mais recente. Os seus dados locais não foram repostos nem substituídos.",
  "startup.newerDataLoopTitle": "A versão mais recente do E6 Code não abriu",
  "startup.newerDataLoopBody":
    "Uma versão mais recente do E6 Code salvou seus dados, e esta versão ({version}) não consegue abri-los. O E6 Code {loopVersion} parou antes de abrir várias vezes seguidas, então ele não será instalado de novo.\n\nInstale uma versão mais recente que a {loopVersion} quando houver uma disponível. Para obter ajuda, abra o guia.\n\nSeus dados locais não foram redefinidos nem substituídos.",
  "startup.newerDataReleases": "Ver versões",
  "startup.recoveryWindowTitle": "Recuperação do E6 Code 2",
  "startup.recoveryTitle": "O E6 Code não abriu",
  "startup.recoveryBody": {
    one: "O E6 Code {version} parou antes de abrir, {count} vez seguida. Seus dados locais não foram redefinidos nem substituídos.",
    other:
      "O E6 Code {version} parou antes de abrir, {count} vezes seguidas. Seus dados locais não foram redefinidos nem substituídos.",
  },
  "startup.recoveryHint":
    "Tente novamente ou instale a última versão que abriu. Para obter ajuda, exporte o diagnóstico e envie o arquivo com seu relato.",
  "startup.recoveryHintLatest":
    "O E6 Code não encontrou uma versão anterior que consiga abrir seus dados. Tente novamente ou instale a versão mais recente. Para obter ajuda, exporte o diagnóstico e envie o arquivo com seu relato.",
  "startup.recoveryRetry": "Tentar de novo",
  "startup.recoveryPreviousVersion": "Baixar versão anterior",
  "startup.recoveryLatestVersion": "Baixar versão mais recente",
  "startup.recoveryExportDiagnostics": "Exportar diagnóstico",
  "startup.recoveryOpenDataFolder": "Abrir pasta de dados",
  "startup.recoveryQuit": "Sair",
  "startup.recoveryDiagnosticsSaved": "O arquivo de diagnóstico foi salvo.",
  "startup.recoveryActionFailed": "O E6 Code não conseguiu fazer esta ação.",
} as const satisfies PartialTranslation<typeof source>;
