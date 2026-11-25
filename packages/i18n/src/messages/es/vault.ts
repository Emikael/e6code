import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/vault";

export const messages = {
  "vault.resetDescription":
    "OpenBot elimina todos los elementos de la caja fuerte. Si no se puede leer el archivo, OpenBot guarda primero una copia junto al original. No puedes deshacerlo.",
  "vault.items.descriptionNoCards":
    "Todos los agentes de este servidor pueden usar estos elementos. OpenBot escribe las contraseñas y los códigos de seguridad en la página, así que los agentes nunca los ven. Los agentes leen las claves de API desde un archivo, no desde el chat.",
  "vault.items.scopedDescriptionNoCards":
    "Cada elemento es para los agentes que elijas. OpenBot escribe las contraseñas y los códigos de seguridad en la página, así que los agentes nunca los ven. Los agentes leen las claves de API desde un archivo, no desde el chat. Todos los agentes se ejecutan como el mismo usuario del sistema, por lo que un agente también puede leer un archivo de clave de API destinado a otros agentes.",
  "vault.emptyNoCards":
    "Todavía no hay nada guardado. Añade un inicio de sesión, datos de contacto o una clave de API.",
} as const satisfies PartialTranslation<typeof source>;
