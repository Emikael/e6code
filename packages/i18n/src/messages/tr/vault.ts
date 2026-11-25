import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot kasadaki tüm öğeleri siler. Dosya okunamıyorsa OpenBot önce orijinalin yanında bir kopyasını saklar. Bunu geri alamazsın.",
  "vault.items.descriptionNoCards":
    "Bu sunucudaki her ajan bu öğeleri kullanabilir. OpenBot parolaları ve güvenlik kodlarını sayfaya kendisi yazar, bu yüzden ajanlar bunları hiçbir zaman görmez. Ajanlar API anahtarlarını sohbetten değil, bir dosyadan okur.",
  "vault.items.scopedDescriptionNoCards":
    "Her öğe, seçtiğiniz ajanlar içindir. OpenBot parolaları ve güvenlik kodlarını sayfaya kendisi yazar, bu yüzden ajanlar bunları hiçbir zaman görmez. Ajanlar API anahtarlarını sohbetten değil, bir dosyadan okur. Tüm ajanlar aynı sistem kullanıcısı olarak çalışır; bu nedenle bir ajan, diğer ajanlara ait bir API anahtarı dosyasını da okuyabilir.",
  "vault.emptyNoCards": "Henüz kaydedilmiş bir şey yok. Bir giriş bilgisi, iletişim bilgisi veya API anahtarı ekleyin.",
} as const satisfies PartialTranslation<typeof source>;
