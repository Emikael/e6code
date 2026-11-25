import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/status/host";

export const messages = {
  "status.host.registered": "Cet E6 Code est enregistré pour l’accès WebRTC.",
  "status.host.keyRotated": "Clé du serveur changée. Les appareils associés restent associés.",
  "status.host.identityUpdated": "Identité du serveur mise à jour.",
  "status.host.starting": "Démarrage de l’hôte WebRTC…",
  "status.host.ready": "Cet E6 Code est prêt pour les connexions WebRTC.",
  "status.host.signalLost": "Les autres appareils ne peuvent pas joindre cet E6 Code pour le moment. Il se reconnecte.",
  "status.host.stopping": "Passage de cet E6 Code en mode privé…",
  "status.host.private": "Cet E6 Code est privé.",
  "status.host.removed": "Cet E6 Code a été retiré de votre compte. Publiez-le à nouveau pour le partager.",
} as const satisfies PartialTranslation<typeof source>;
