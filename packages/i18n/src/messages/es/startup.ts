import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 no pudo iniciarse",
  "startup.failedBody":
    "{message}\n\nTus datos locales no se han restablecido ni sobrescrito. Consulta la guía de solución de problemas para recuperarlos.",
  "startup.archiveChangedTitle": "Se cambiaron archivos de E6 Code",
  "startup.archiveChangedBody":
    "Otro programa cambió el archivo app.asar de E6 Code. E6 Code funciona ahora, pero no se abrirá después de cerrarlo.\n\nPara repararlo, vuelve a instalar E6 Code. Tus datos locales se conservan.",
  "startup.archiveChangedDownload": "Descargar E6 Code",
  "startup.filesDamagedBody":
    "Algunos archivos de E6 Code están dañados o faltan.\n\nPara repararlo, vuelve a instalar E6 Code. Tus datos locales se conservan.",
  "startup.newerDataUpdatingTitle": "Actualizando E6 Code",
  "startup.newerDataUpdatingBody":
    "Una versión más reciente de E6 Code guardó tus datos. E6 Code instala la última versión y luego se abre de nuevo.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataTitle": "Instala la última versión de E6 Code",
  "startup.newerDataBody":
    "Una versión más reciente de E6 Code guardó tus datos y esta versión ({version}) no puede abrirlos. Instala la última versión para abrir tus datos.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataDownload": "Descargar E6 Code",
  "startup.newerDataGuide": "Abrir guía",
  "startup.newerDataQuit": "Salir",
  "startup.newerDataNotYetTitle": "Tus datos son de una versión más reciente",
  "startup.newerDataNotYetBody":
    "Una versión más reciente de E6 Code guardó tus datos y esta versión ({version}) no puede abrirlos. Las actualizaciones aún no están disponibles en esta versión, así que no hay nada que instalar desde aquí.\n\nElige Salir para cerrar E6 Code sin cambiar nada y abre después la versión más reciente. Tus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataLoopTitle": "La última versión de E6 Code no se abrió",
  "startup.newerDataLoopBody":
    "Una versión más reciente de E6 Code guardó tus datos y esta versión ({version}) no puede abrirlos. E6 Code {loopVersion} se detuvo antes de abrirse varias veces seguidas, así que no se vuelve a instalar.\n\nInstala una versión más reciente que {loopVersion} cuando esté disponible. Para obtener ayuda, abre la guía.\n\nTus datos locales no se restablecieron ni se sobrescribieron.",
  "startup.newerDataReleases": "Ver versiones",
  "startup.recoveryWindowTitle": "Recuperación de E6 Code 2",
  "startup.recoveryTitle": "E6 Code no se abrió",
  "startup.recoveryBody": {
    one: "E6 Code {version} se detuvo antes de abrirse, {count} vez seguida. Tus datos locales no se restablecieron ni se sobrescribieron.",
    other:
      "E6 Code {version} se detuvo antes de abrirse, {count} veces seguidas. Tus datos locales no se restablecieron ni se sobrescribieron.",
  },
  "startup.recoveryHint":
    "Vuelve a intentarlo o instala la última versión que se abrió. Para obtener ayuda, exporta el diagnóstico y envía el archivo con tu informe.",
  "startup.recoveryHintLatest":
    "E6 Code no encontró una versión anterior que pueda abrir tus datos. Vuelve a intentarlo o instala la última versión. Para obtener ayuda, exporta el diagnóstico y envía el archivo con tu informe.",
  "startup.recoveryRetry": "Reintentar",
  "startup.recoveryPreviousVersion": "Descargar versión anterior",
  "startup.recoveryLatestVersion": "Descargar última versión",
  "startup.recoveryExportDiagnostics": "Exportar diagnóstico",
  "startup.recoveryOpenDataFolder": "Abrir carpeta de datos",
  "startup.recoveryQuit": "Salir",
  "startup.recoveryDiagnosticsSaved": "El archivo de diagnóstico se guardó.",
  "startup.recoveryActionFailed": "E6 Code no pudo realizar esta acción.",
} as const satisfies PartialTranslation<typeof source>;
