// Configurazione del sito Veritas: è l'unico file da modificare per i collegamenti esterni.
window.VERITAS_CONFIG = {
  // API dell'MVP (api.py nel progetto di Ste).
  // Vuoto = "Verifica tu" in modalità demo (il feed funziona comunque, da feed-results.json).
  // In locale: "http://localhost:8000"  (oppure apri il sito con ?api=http://localhost:8000)
  // Da remoto: l'indirizzo https del tunnel, es. "https://nome-a-caso.trycloudflare.com"
  apiBaseUrl: "",
  pollIntervalMs: 1500, // ogni quanto il sito chiede a che punto è la verifica
  jobTimeoutMs: 15 * 60 * 1000, // oltre questo tempo la verifica viene data per non riuscita
  maxTextChars: 500, // come Config.max_text_chars dell'MVP
  maxFiles: 5, // come MAX_FILES in api.py
  maxPdfMb: 50, // come Config.max_pdf_mb dell'MVP

  // Newsletter: endpoint del form Brevo già usato nella landing (doppio opt-in attivo su Brevo).
  newsletterAction:
    "https://f48ba791.sibforms.com/serve/MUIFACWD1PZ7QZ1mllnl6VMVRTbk_G3XJJxjAeJ1M3CtCbDSFQDiu8AAueIIAC5X912onXMGhhXIfswpyw7yVrAwR2KrAJRkOHIEimNLnbkynKwX3YxfL2BaAe2NiIXhCUa57LehwyygqbIyNOKfW2WeuooORfziyCGvPXYG71HDhXkZCtvPE_PuftzZEgW9KKXjkdAX4QwTARJiwg==",

  // Contatti e social. Se linkedinUrl è vuoto, il pulsante LinkedIn non viene mostrato.
  contactEmail: "veritas.infomail@gmail.com",
  linkedinUrl: "",
};
