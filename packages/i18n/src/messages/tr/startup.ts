import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/startup";

export const messages = {
  "startup.failedTitle": "E6 Code 2 başlatılamadı",
  "startup.failedBody":
    "{message}\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı. Kurtarma adımları için sorun giderme kılavuzuna bakın.",
  "startup.archiveChangedTitle": "E6 Code dosyaları değiştirildi",
  "startup.archiveChangedBody":
    "Başka bir program E6 Code’un app.asar dosyasını değiştirdi. E6 Code şu an çalışıyor, ancak kapattıktan sonra açılmayacak.\n\nOnarmak için E6 Code’u yeniden yükleyin. Yerel verileriniz korunur.",
  "startup.archiveChangedDownload": "E6 Code’u indir",
  "startup.filesDamagedBody":
    "Bazı E6 Code dosyaları hasarlı veya eksik.\n\nOnarmak için E6 Code’u yeniden yükleyin. Yerel verileriniz korunur.",
  "startup.newerDataUpdatingTitle": "E6 Code güncelleniyor",
  "startup.newerDataUpdatingBody":
    "E6 Code’un daha yeni bir sürümü verilerinizi kaydetti. E6 Code en son sürümü yüklüyor ve ardından yeniden açılacak.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataTitle": "En son E6 Code’u yükleyin",
  "startup.newerDataBody":
    "E6 Code’un daha yeni bir sürümü verilerinizi kaydetti ve bu sürüm ({version}) onları açamıyor. Verilerinizi açmak için en son sürümü yükleyin.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataDownload": "E6 Code’u indir",
  "startup.newerDataGuide": "Kılavuzu aç",
  "startup.newerDataQuit": "Çık",
  "startup.newerDataNotYetTitle": "Verileriniz daha yeni bir sürümden",
  "startup.newerDataNotYetBody":
    "E6 Code’un daha yeni bir sürümü verilerinizi kaydetti ve bu sürüm ({version}) onları açamıyor. Güncellemeler bu sürümde henüz kullanılamıyor, bu yüzden buradan yüklenecek bir şey yok.\n\nHiçbir şeyi değiştirmeden E6 Code’yi kapatmak için Çık’ı seçin, ardından daha yeni sürümü açın. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataLoopTitle": "En son E6 Code açılmadı",
  "startup.newerDataLoopBody":
    "E6 Code’un daha yeni bir sürümü verilerinizi kaydetti ve bu sürüm ({version}) onları açamıyor. E6 Code {loopVersion} art arda birkaç kez açılmadan durdu, bu yüzden yeniden yüklenmiyor.\n\n{loopVersion} sürümünden daha yeni bir sürüm çıktığında onu yükleyin. Yardım almak için kılavuzu açın.\n\nYerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  "startup.newerDataReleases": "Sürümleri göster",
  "startup.recoveryWindowTitle": "E6 Code 2 kurtarma",
  "startup.recoveryTitle": "E6 Code açılmadı",
  "startup.recoveryBody": {
    one: "E6 Code {version}, açılmadan önce art arda {count} kez durdu. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
    other:
      "E6 Code {version}, açılmadan önce art arda {count} kez durdu. Yerel verileriniz sıfırlanmadı veya üzerine yazılmadı.",
  },
  "startup.recoveryHint":
    "Yeniden deneyin veya açılan son sürümü yükleyin. Yardım almak için tanılamayı dışa aktarın ve dosyayı raporunuzla gönderin.",
  "startup.recoveryHintLatest":
    "E6 Code verilerinizi açabilen daha eski bir sürüm bulamadı. Yeniden deneyin veya en son sürümü yükleyin. Yardım almak için tanılamayı dışa aktarın ve dosyayı raporunuzla gönderin.",
  "startup.recoveryRetry": "Yeniden dene",
  "startup.recoveryPreviousVersion": "Önceki sürümü indir",
  "startup.recoveryLatestVersion": "En son sürümü indir",
  "startup.recoveryExportDiagnostics": "Tanılamayı dışa aktar",
  "startup.recoveryOpenDataFolder": "Veri klasörünü aç",
  "startup.recoveryQuit": "Çık",
  "startup.recoveryDiagnosticsSaved": "Tanılama dosyası kaydedildi.",
  "startup.recoveryActionFailed": "E6 Code bu işlemi yapamadı.",
} as const satisfies PartialTranslation<typeof source>;
