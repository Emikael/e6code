import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "E6 Code kasadaki tüm öğeleri siler. Dosya okunamıyorsa E6 Code önce orijinalin yanında bir kopyasını saklar. Bunu geri alamazsın.",
  "vault.items.descriptionNoCards":
    "Bu sunucudaki her ajan bu öğeleri kullanabilir. E6 Code parolaları ve güvenlik kodlarını sayfaya kendisi yazar, bu yüzden ajanlar bunları hiçbir zaman görmez. Ajanlar API anahtarlarını sohbetten değil, bir dosyadan okur.",
  "vault.items.scopedDescriptionNoCards":
    "Her öğe, seçtiğiniz ajanlar içindir. E6 Code parolaları ve güvenlik kodlarını sayfaya kendisi yazar, bu yüzden ajanlar bunları hiçbir zaman görmez. Ajanlar API anahtarlarını sohbetten değil, bir dosyadan okur. Tüm ajanlar aynı sistem kullanıcısı olarak çalışır; bu nedenle bir ajan, diğer ajanlara ait bir API anahtarı dosyasını da okuyabilir.",
  "vault.emptyNoCards": "Henüz kaydedilmiş bir şey yok. Bir giriş bilgisi, iletişim bilgisi veya API anahtarı ekleyin.",
} as const satisfies PartialTranslation<typeof source>;
