// Veritas — sito. Nessuna dipendenza esterna.
// Il telefono è collegato all'MVP di Ste (api.py): testo + paper PDF → punteggio, verdetto, fonti.
(() => {
  "use strict";

  // ================================================================ Config
  const base = window.VERITAS_CONFIG || {};
  const params = new URLSearchParams(window.location.search);
  const config = {
    apiBaseUrl: resolveApiBaseUrl(params.get("api"), base.apiBaseUrl),
    pollIntervalMs: base.pollIntervalMs || 1500,
    jobTimeoutMs: base.jobTimeoutMs || 15 * 60 * 1000,
    maxTextChars: base.maxTextChars || 500,
    maxFiles: base.maxFiles || 5,
    maxPdfMb: base.maxPdfMb || 50,
    newsletterAction: base.newsletterAction || "",
    contactEmail: base.contactEmail || "",
    linkedinUrl: base.linkedinUrl || "",
  };
  const isLive = config.apiBaseUrl !== "";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ?api= è accettato solo verso localhost: un link condiviso non deve poter
  // far mostrare verdetti di un server qualsiasi con il marchio Veritas.
  function resolveApiBaseUrl(fromUrl, fromConfig) {
    const clean = (value) => (value || "").trim().replace(/\/+$/, "");
    if (fromUrl) {
      try {
        if (["localhost", "127.0.0.1"].includes(new URL(fromUrl).hostname)) return clean(fromUrl);
      } catch (_) {
        /* URL non valido */
      }
      console.warn("[Veritas] Parametro ?api= ignorato: ammesso solo localhost.");
    }
    return clean(fromConfig);
  }

  // ================================================================ Utilità
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "text") el.textContent = value;
      else if (key === "icon") el.innerHTML = value; // solo icone statiche definite qui sotto
      else if (key === "style") {
        for (const [prop, val] of Object.entries(value)) {
          if (prop.startsWith("--")) el.style.setProperty(prop, val);
          else el.style[prop] = val;
        }
      } else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat()) {
      if (child !== null && child !== undefined && child !== false) el.append(child);
    }
    return el;
  }

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
    partial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 12h12"/></svg>',
    question: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.4-1.5 1.2-1.5 2.2v.4"/><path d="M12 18h.01"/></svg>',
    bubble: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18.5V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8.5z"/></svg>',
    doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  };

  // Verdetti dell'MVP (decision.py) → parole del sito. Quattro famiglie di colore.
  const VERDICTS = {
    "Strongly supported": { key: "supports", badge: "Verificato", title: "Fortemente supportato", icon: ICONS.check },
    "Supported": { key: "supports", badge: "Verificato", title: "Supportato", icon: ICONS.check },
    "Mostly supported": { key: "supports", badge: "Verificato", title: "In gran parte supportato", icon: ICONS.check },
    "Partially supported": { key: "partial", badge: "Parziale", title: "Supportato in parte", icon: ICONS.partial },
    "Weakly supported": { key: "partial", badge: "Debole", title: "Supporto debole", icon: ICONS.partial },
    "Mixed evidence": { key: "partial", badge: "Contrastante", title: "Prove contrastanti", icon: ICONS.partial },
    "Contradicted": { key: "refutes", badge: "Smentito", title: "Smentito dalle fonti", icon: ICONS.cross },
    "Insufficient evidence": { key: "nei", badge: "Non verificato", title: "Prove insufficienti", icon: ICONS.question },
    "No verifiable claims": { key: "nei", badge: "Non verificabile", title: "Niente da verificare", icon: ICONS.question },
  };
  const describeVerdict = (verdict) =>
    VERDICTS[verdict] || { key: "nei", badge: "Non verificato", title: verdict || "Risultato sconosciuto", icon: ICONS.question };

  const LEVELS_IT = { low: "bassa", medium: "media", high: "alta" };
  const EVIDENCE_IT = {
    supports: "a favore",
    partially_supports: "in parte a favore",
    contradicts: "contro",
    insufficient: "non decisivi",
    irrelevant: "non pertinenti",
  };
  const VERIFIABILITY_IT = { subjective: "soggettiva", ambiguous: "ambigua" };

  // Le 5 fasi della pipeline (pipeline.py: "1/5 …" … "5/5 …")
  const STEPS_IT = ["Leggo i PDF", "Individuo le affermazioni", "Cerco i passaggi nei paper", "Valuto le prove", "Calcolo il punteggio"];

  const NON_ENGLISH = /\b(il|lo|gli|della|delle|dello|degli|dei|che|non|sono|nel|nella|una|perché|anche|più|questo|questa|el|los|las|del|por|está|es)\b/gi;
  const looksNonEnglish = (text) => (text.match(NON_ENGLISH) || []).length + (/[àèéìòù]/i.test(text) ? 1 : 0) >= 2;
  const shorten = (text, max) => (String(text).length > max ? `${String(text).slice(0, max - 1).trimEnd()}…` : String(text));
  const formatMb = (bytes) =>
    bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;

  function isValidResult(data) {
    return (
      data && typeof data === "object" && typeof data.verdict === "string" &&
      Array.isArray(data.claims) && Array.isArray(data.documents)
    );
  }

  class CheckError extends Error {
    constructor(kind, message, detail) {
      super(message || kind);
      this.kind = kind; // network | timeout | invalid | server | job | demo
      this.userMessage = message || null;
      this.detail = detail;
    }
  }

  let toastTimer = null;
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2400);
  }

  // ================================================================ Dati: API dell'MVP
  async function apiFetch(path, options = {}) {
    let response;
    try {
      response = await fetch(`${config.apiBaseUrl}${path}`, options);
    } catch (error) {
      throw new CheckError("network", null, error);
    }
    let data = null;
    try {
      data = await response.json();
    } catch (_) {
      /* risposta non JSON */
    }
    if (!response.ok) {
      const kind = response.status >= 500 ? "server" : "invalid";
      throw new CheckError(kind, kind === "invalid" ? data?.error?.message : null, data);
    }
    return data;
  }

  // Avvia la verifica e ne segue l'avanzamento finché non finisce.
  async function verifyRemote({ text, files = [], papers = [] }, { onStep, isCancelled }) {
    const form = new FormData();
    form.append("text", text);
    files.forEach((file) => form.append("files", file, file.name));
    papers.forEach((name) => form.append("papers", name));
    const { job_id: jobId } = await apiFetch("/api/verify", { method: "POST", body: form });

    const deadline = Date.now() + config.jobTimeoutMs;
    while (Date.now() < deadline) {
      if (isCancelled()) throw new CheckError("cancelled");
      const job = await apiFetch(`/api/verify/${encodeURIComponent(jobId)}`);
      if (job.status === "done") {
        if (!isValidResult(job.result)) throw new CheckError("server", null, job);
        return job.result;
      }
      if (job.status === "error") throw new CheckError("job", job.error?.message, job.error);
      onStep(job);
      await sleep(config.pollIntervalMs);
    }
    throw new CheckError("timeout");
  }

  async function loadJson(url) {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json();
  }

  // ================================================================ Navbar
  function initNav() {
    const nav = $("#nav");
    const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    // Evidenzia la sezione visibile
    const links = $$(".nav-links a");
    const byId = new Map(links.map((link) => [link.getAttribute("href").slice(1), link]));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((link) => link.classList.remove("is-active"));
          byId.get(entry.target.id)?.classList.add("is-active");
        });
      },
      { rootMargin: "-45% 0px -50% 0px" }
    );
    byId.forEach((_, id) => {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    });

    // Menu mobile
    const button = $("#menu-btn");
    const menu = $("#mobile-menu");
    const setOpen = (open) => {
      button.setAttribute("aria-expanded", String(open));
      $(".menu-btn-label", button).textContent = open ? "Chiudi" : "Menu";
      menu.hidden = !open;
      document.body.style.overflow = open ? "hidden" : "";
      if (open) $("a", menu)?.focus();
    };
    button.addEventListener("click", () => setOpen(menu.hidden));
    menu.addEventListener("click", (event) => {
      if (event.target.closest("a")) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        setOpen(false);
        button.focus();
      }
    });
    window.matchMedia("(min-width: 961px)").addEventListener("change", (event) => {
      if (event.matches) setOpen(false);
    });
  }

  // ================================================================ Hero: verifica dal vivo
  // Esempi illustrativi: frase, parola sotto esame, verdetto e fonte (paper citato, pagina, sezione).
  const HERO_VERDICTS = {
    supports: { css: "supports", label: "Verificata", icon: ICONS.check },
    refutes: { css: "refutes", label: "Smentita", icon: ICONS.cross },
    nei: { css: "nei", label: "Prove insufficienti", icon: ICONS.question },
  };
  const HERO_EXAMPLES = [
    { before: "Gli antibiotici curano le infezioni ", target: "virali", after: ".", verdict: "refutes", fix: "batteriche", source: "Paper citato, p. 2, Introduzione" },
    { before: "L'attività fisica riduce il rischio cardiovascolare ", target: "di circa il 30%", after: ".", verdict: "supports", source: "Paper citato, p. 1, Abstract" },
    { before: "Il caffè ", target: "migliora la memoria", after: ".", verdict: "nei", source: null },
  ];

  function initHero() {
    if (reduceMotion) return; // resta l'esempio statico già presente nell'HTML
    const claim = $("#live-claim");
    const verdictRow = $("#live-verdict");
    const hero = $("#top");
    let heroVisible = true;
    let wake = null;
    const isActive = () => heroVisible && !document.hidden;
    const whenActive = () => (isActive() ? Promise.resolve() : new Promise((resolve) => (wake = resolve)));
    const poke = () => {
      if (isActive() && wake) {
        wake();
        wake = null;
      }
    };
    new IntersectionObserver(([entry]) => {
      heroVisible = entry.isIntersecting;
      poke();
    }).observe(hero);
    document.addEventListener("visibilitychange", poke);

    async function type(span, text) {
      for (const char of text) {
        span.textContent += char;
        await sleep(char === " " ? 20 : 34);
      }
    }

    async function play(example) {
      const verdict = HERO_VERDICTS[example.verdict];
      const parts = {
        before: h("span", { class: "lc-before" }),
        target: h("span", { class: "lc-target" }),
        fix: h("span", { class: "lc-fix" }),
        after: h("span", { class: "lc-after" }),
        ref: h("sup", { class: "lc-ref" }),
      };
      const caret = h("span", { class: "caret" });
      claim.classList.remove("is-fading");
      claim.replaceChildren(parts.before, parts.target, parts.fix, parts.after, parts.ref, caret);
      verdictRow.classList.remove("is-visible");

      await type(parts.before, example.before);
      await type(parts.target, example.target);
      await type(parts.after, example.after);
      await sleep(450);
      caret.remove();
      parts.target.classList.add("is-marked");
      await sleep(800);
      parts.target.classList.add(`is-${verdict.css}`);
      if (example.fix) {
        await sleep(350);
        parts.fix.textContent = example.fix;
        parts.fix.classList.add("is-visible");
      }
      if (example.source) {
        parts.ref.textContent = "1";
        parts.ref.classList.add("is-visible");
      }
      verdictRow.replaceChildren(
        h("span", { class: `chip chip-${verdict.css}` }, h("span", { icon: verdict.icon, "aria-hidden": "true" }), verdict.label),
        example.source
          ? h("span", { class: "live-source" }, h("sup", { text: "1" }), ` ${example.source}`)
          : h("span", { class: "live-source", text: "Nessun passaggio abbastanza chiaro nel paper." })
      );
      $$("svg", verdictRow).forEach((svg) => svg.parentElement.replaceWith(svg));
      await sleep(200);
      verdictRow.classList.add("is-visible");
      await sleep(3400);
      claim.classList.add("is-fading");
      verdictRow.classList.remove("is-visible");
      await sleep(500);
    }

    (async () => {
      await sleep(600);
      let index = 0;
      for (;;) {
        await whenActive();
        await play(HERO_EXAMPLES[index]);
        index = (index + 1) % HERO_EXAMPLES.length;
      }
    })();
  }

  // ================================================================ Numeri che contano
  function initCounters() {
    const items = $$("[data-count]");
    if (reduceMotion || !("IntersectionObserver" in window)) return;
    const format = (el, value) => {
      const decimals = Number(el.dataset.decimals || 0);
      const number = new Intl.NumberFormat("it-IT", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
      el.textContent = `${number}${el.dataset.suffix || ""}`;
    };
    items.forEach((el) => format(el, 0));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          const el = entry.target;
          const target = Number(el.dataset.count);
          const start = performance.now();
          const duration = 1400;
          const step = (now) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            format(el, target * eased);
            if (t < 1) requestAnimationFrame(step);
            else format(el, target);
          };
          requestAnimationFrame(step);
        });
      },
      { threshold: 0.6 }
    );
    items.forEach((el) => observer.observe(el));
  }

  // ================================================================ Telefono
  // Feed: post da feed.json, risultati già calcolati in feed-results.json (genera_feed.py),
  // come farebbe la piattaforma alla pubblicazione. "Verifica tu" chiama l'API dal vivo.

  // La citazione dell'MVP è un pezzo del passaggio e può fermarsi a metà frase
  // ("Physical activity was not associated with"): la mostriamo dentro la sua frase intera.
  function quoteInContext(quote, passage) {
    const text = String(passage || "").replace(/\s+/g, " ").trim();
    const q = String(quote || "").replace(/\s+/g, " ").trim();
    const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (at < 0) return { before: "", quote: q || shorten(text, 240), after: "" };
    const head = text.slice(0, at).match(/^.*[.!?]\s/s); // fino all'ultima fine frase prima della citazione
    const tail = text.slice(at + q.length).match(/^.*?[.!?](?=\s|$)/s); // fino alla prima fine frase dopo
    let before = text.slice(head ? head[0].length : 0, at);
    let after = tail ? tail[0] : text.slice(at + q.length);
    if (before.length > 160) before = `…${before.slice(-160).replace(/^\S*\s/, "")}`;
    if (after.length > 160) after = `${after.slice(0, 160).replace(/\s\S*$/, "")}…`;
    return { before, quote: text.slice(at, at + q.length), after };
  }

  // Riassunto di un risultato dell'MVP per l'interfaccia.
  function summarize(result, paperTitles = new Map()) {
    const verdict = describeVerdict(result.verdict);
    const docs = new Map(result.documents.map((doc) => [doc.document_id, doc]));
    const sources = [];
    for (const claim of result.claims) {
      const evidence = claim.evidence.find((item) => item.chunk_id === claim.key_evidence);
      if (!evidence) continue;
      const file = docs.get(evidence.document_id)?.filename || evidence.document_id;
      sources.push({
        context: quoteInContext(evidence.quote_verified ? evidence.quote : "", evidence.passage),
        title: paperTitles.get(file) || file,
        page: evidence.page,
        section: evidence.section,
        classification: evidence.classification,
      });
    }
    const hasScore = verdict.key !== "nei" && typeof result.score === "number";
    return { ...verdict, score: hasScore ? Math.round(result.score) : null, sources };
  }

  function initPhone() {
    const feed = $("#feed");
    const sheet = $("#sheet");
    const sheetBody = $("#sheet-body");
    const scrim = $("#sheet-scrim");
    const screen = $("#phone-screen");
    const stage = $("#phone-stage");
    const caption = $("#phone-caption");
    let posts = [];
    let feedResults = {};
    let simulated = false;
    let lastTrigger = null;
    let requestId = 0;
    const badges = new Map(); // post.id -> { badge, score }

    // ---------------------------------------------------------- Modalità e orologio
    $("#app-mode").textContent = isLive ? "Live" : "Demo";
    $("#app-mode").classList.toggle("is-live", isLive);
    $("#app-mode").title = isLive ? "Verifica tu è collegato al modello" : "Verifica tu non è collegato al modello";
    $("#own-demo").hidden = isLive;

    const clock = $("#phone-clock");
    const tick = () => (clock.textContent = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }));
    tick();
    setInterval(tick, 20000);

    // ---------------------------------------------------------- Feed
    const paperTitlesFor = (post) => new Map((post?.papers || []).map((paper) => [paper.file, paper.title]));

    function renderPost(post) {
      const badge = h("button", { class: "badge is-pending", type: "button", disabled: true }, h("span", { class: "badge-spin", "aria-hidden": "true" }), "Verifica…");
      const score = h("span", { class: "rel" }, h("span", { class: "rel-label", text: "Affidabilità" }), h("strong", { class: "rel-value", text: "…" }));
      badges.set(post.id, { badge, score });
      badge.addEventListener("click", () => openPost(post));
      const [first, ...others] = post.papers || [];
      return h(
        "li",
        { class: "post", "data-post": post.id },
        h(
          "div",
          { class: "post-head" },
          h("span", { class: "avatar", style: { "--avatar": post.color || "#2dd4bf" }, "aria-hidden": "true", text: post.initials }),
          h("div", { class: "post-who" }, h("strong", { text: post.name }), h("span", { text: `${post.handle}, ${post.time}` }))
        ),
        h("p", { class: "post-text", text: post.text }),
        first
          ? h(
              "div",
              { class: "paper" },
              h("span", { class: "paper-icon", icon: ICONS.doc }),
              h(
                "span",
                { class: "paper-body" },
                h("span", { class: "paper-meta", text: others.length ? `${first.meta}, +${others.length} paper` : first.meta }),
                h("strong", { text: first.title })
              )
            )
          : null,
        h(
          "div",
          { class: "post-foot" },
          h("span", { class: "meta" }, h("span", { icon: ICONS.bubble, style: { display: "contents" } }), h("span", { class: "sr-only", text: "Commenti:" }), post.comments || "0"),
          score,
          badge
        )
      );
    }

    function showPostResult(post) {
      const { badge, score } = badges.get(post.id);
      const result = feedResults[post.id];
      const hinted = badge.classList.contains("is-hinted");
      badge.disabled = false;
      if (!result) {
        badge.className = `badge badge-nei${hinted ? " is-hinted" : ""}`;
        badge.textContent = "In attesa";
        badge.setAttribute("aria-label", `Il post di ${post.name} non è ancora stato verificato`);
        $(".rel-value", score).textContent = "n.d.";
        return;
      }
      const summary = summarize(result, paperTitlesFor(post));
      badge.className = `badge badge-${summary.key}${hinted ? " is-hinted" : ""}`;
      badge.setAttribute("aria-label", `${summary.badge}: apri fonte e affidabilità del post di ${post.name}`);
      badge.replaceChildren(h("span", { icon: summary.icon, style: { display: "contents" } }), summary.badge);
      $(".rel-value", score).textContent = summary.score === null ? "n.d." : `${summary.score}/100`;
      score.className = `rel rel-${summary.key}`;
      score.title = summary.score === null ? "Prove insufficienti per un punteggio" : "Quanto i paper citati sostengono il post";
    }

    async function revealFeed() {
      for (const post of posts) {
        if (!reduceMotion) await sleep(320);
        showPostResult(post);
      }
      placeGuide();
    }

    async function loadFeed() {
      try {
        const [feedData, resultsData] = await Promise.all([loadJson("feed.json"), loadJson("feed-results.json").catch(() => ({ results: {} }))]);
        posts = Array.isArray(feedData.posts) ? feedData.posts : [];
        feedResults = resultsData.results || {};
        simulated = Boolean(resultsData.simulated);
      } catch (error) {
        console.error("[Veritas] Feed non caricato:", error);
        feed.replaceChildren(h("li", { class: "feed-empty", text: "Il feed non si è caricato. Ricarica la pagina." }));
        return;
      }
      feed.replaceChildren(...posts.map(renderPost));
      caption.textContent = [
        simulated ? "Anteprima con paper di prova e giudizi simulati." : "Post verificati dal modello di Veritas.",
        isLive ? "Verifica tu è collegato al modello." : "",
      ].join(" ").trim();
      setGuide(1);
      requestAnimationFrame(placeGuide);
      // I bollini compaiono quando il telefono entra in vista.
      new IntersectionObserver((entries, observer) => {
        if (!entries[0].isIntersecting) return;
        observer.disconnect();
        revealFeed();
      }, { threshold: 0.25 }).observe(screen);
    }

    // ---------------------------------------------------------- Schede
    const tabs = $$(".tab");
    function selectTab(tab) {
      tabs.forEach((other) => {
        const selected = other === tab;
        other.setAttribute("aria-selected", String(selected));
        other.tabIndex = selected ? 0 : -1;
        document.getElementById(other.getAttribute("aria-controls")).hidden = !selected;
      });
      $("#app-title").textContent = tab.dataset.view === "feed" ? "Feed" : "Verifica tu";
      if (tab.dataset.view === "check") setGuide(3);
      placeGuide();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => selectTab(tab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        selectTab(next);
        next.focus();
      });
    });

    // ---------------------------------------------------------- Verifica tu: testo + PDF
    const ownForm = $("#own-check");
    const ownInput = $("#own-claim");
    const ownHint = $("#own-hint");
    const ownError = $("#own-error");
    const fileInput = $("#own-files");
    const fileList = $("#file-list");
    const picks = new Set(); // nomi dei paper scelti dal server
    let chosenFiles = [];

    ownInput.maxLength = config.maxTextChars;
    $("#own-limit").textContent = `(max ${config.maxTextChars} caratteri, meglio in inglese)`;
    ownInput.addEventListener("input", () => {
      ownHint.hidden = !looksNonEnglish(ownInput.value);
      ownError.textContent = "";
    });

    const totalPapers = () => chosenFiles.length + picks.size;

    function renderFiles() {
      fileList.replaceChildren(
        ...chosenFiles.map((file, index) =>
          h(
            "li",
            {},
            h("span", { class: "file-name", text: file.name }),
            h("span", { class: "file-size", text: formatMb(file.size) }),
            h("button", {
              class: "file-remove",
              type: "button",
              "aria-label": `Togli ${file.name}`,
              icon: ICONS.close,
              onclick: () => {
                chosenFiles.splice(index, 1);
                renderFiles();
              },
            })
          )
        )
      );
    }

    fileInput.addEventListener("change", () => {
      ownError.textContent = "";
      for (const file of fileInput.files) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        if (!isPdf) ownError.textContent = `${file.name} non è un PDF.`;
        else if (file.size > config.maxPdfMb * 1024 * 1024) ownError.textContent = `${file.name} supera i ${config.maxPdfMb} MB.`;
        else if (totalPapers() >= config.maxFiles) ownError.textContent = `Puoi usare al massimo ${config.maxFiles} PDF per verifica.`;
        else if (!chosenFiles.some((f) => f.name === file.name && f.size === file.size)) chosenFiles.push(file);
      }
      fileInput.value = "";
      renderFiles();
    });

    async function loadServerPapers() {
      try {
        const { papers } = await apiFetch("/api/papers");
        if (!papers?.length) return;
        const titles = new Map(posts.flatMap((post) => (post.papers || []).map((paper) => [paper.file, paper.title])));
        $("#pick-list").replaceChildren(
          ...papers.map((paper) =>
            h("button", {
              class: "pick",
              type: "button",
              "aria-pressed": "false",
              text: titles.get(paper.file) || paper.file,
              title: paper.file,
              onclick: (event) => {
                const button = event.currentTarget;
                if (picks.has(paper.file)) picks.delete(paper.file);
                else if (totalPapers() >= config.maxFiles) return (ownError.textContent = `Puoi usare al massimo ${config.maxFiles} PDF per verifica.`);
                else picks.add(paper.file);
                button.setAttribute("aria-pressed", String(picks.has(paper.file)));
              },
            })
          )
        );
        $("#paper-picks").hidden = false;
      } catch (error) {
        console.warn("[Veritas] Paper del server non disponibili:", error.kind || error);
      }
    }

    ownForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!isLive) return verifyOwn({}, $("button[type=submit]", ownForm)); // demo: spiega cosa serve
      const text = ownInput.value.trim();
      if (!text) {
        ownError.textContent = "Scrivi il testo da verificare.";
        return ownInput.focus();
      }
      if (!totalPapers()) {
        ownError.textContent = "Aggiungi almeno un PDF da usare come fonte.";
        return fileInput.focus();
      }
      verifyOwn({ text, files: [...chosenFiles], papers: [...picks] }, $("button[type=submit]", ownForm));
    });

    $("#own-example").addEventListener("click", () => {
      const post = posts.find((item) => feedResults[item.id]);
      if (post) openPost(post);
    });

    // ---------------------------------------------------------- Pannello del risultato
    function openSheet(trigger) {
      lastTrigger = trigger;
      sheet.hidden = false;
      scrim.hidden = false;
      requestAnimationFrame(() => {
        sheet.classList.add("is-open");
        scrim.classList.add("is-open");
      });
    }
    function closeSheet() {
      requestId++; // ferma il controllo dello stato: la verifica sul server finisce comunque
      sheet.classList.remove("is-open");
      scrim.classList.remove("is-open");
      setTimeout(() => {
        if (!sheet.classList.contains("is-open")) {
          sheet.hidden = true;
          scrim.hidden = true;
        }
      }, 400);
      lastTrigger?.focus({ preventScroll: true });
    }
    scrim.addEventListener("click", closeSheet);
    screen.addEventListener("keydown", (event) => {
      if (sheet.hidden) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeSheet();
      }
      if (event.key === "Tab") {
        const focusable = $$("button, a[href], summary", sheet).filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    const closeRow = () =>
      h("div", { class: "sheet-actions" }, h("button", { class: "btn btn-ghost", type: "button", text: "Chiudi", onclick: closeSheet }));

    // Avanzamento reale della pipeline (5 fasi), aggiornato a ogni controllo dello stato.
    function renderProgress() {
      const started = Date.now();
      const items = STEPS_IT.map((label) => h("li", { class: "progress-step" }, h("span", { class: "progress-dot", "aria-hidden": "true" }), h("span", { class: "progress-label", text: label })));
      const status = h("p", { class: "progress-status", text: "Invio il testo e i PDF…" });
      sheetBody.replaceChildren(
        h("h3", { class: "sv-progress-title", id: "sheet-title", tabindex: "-1", text: "Verifica in corso" }),
        h("ol", { class: "progress" }, items),
        status,
        h("p", { class: "sv-note", text: "Può richiedere qualche minuto: il modello legge i passaggi uno alla volta." })
      );
      $("#sheet-title").focus({ preventScroll: true });
      return (job) => {
        const match = /^(\d)\/5/.exec(job.step || "");
        const current = job.status === "queued" ? 0 : match ? Math.max(1, Number(match[1])) : 1;
        items.forEach((item, index) => {
          item.classList.toggle("is-done", index + 1 < current);
          item.classList.toggle("is-current", index + 1 === current);
        });
        const passages = /\((\d+) passages\)/.exec(job.step || "");
        if (passages && items[3]) $(".progress-label", items[3]).textContent = `Valuto le prove (${passages[1]} passaggi)`;
        const seconds = Math.round((Date.now() - started) / 1000);
        status.textContent = job.status === "queued" ? `In coda: posizione ${job.position || 1}` : `In corso da ${seconds} s`;
      };
    }

    function evidenceCounts(claim) {
      const counts = {};
      claim.evidence.forEach((item) => (counts[item.classification] = (counts[item.classification] || 0) + 1));
      return counts;
    }

    // Risultato compatto: verdetto, affidabilità, fonti. Il "come" è in una sezione apribile.
    function renderResult(result, { paperTitles, isExample }) {
      const summary = summarize(result, paperTitles);
      const sources = summary.sources.length
        ? summary.sources.slice(0, 3).map((source) =>
            h(
              "div",
              { class: `evidence ev-${source.classification}` },
              h("p", { class: "ev-quote" }, "“", source.context.before, h("mark", { text: source.context.quote }), source.context.after, "”"),
              h("p", { class: "ev-meta" }, h("span", { class: "ev-label", text: EVIDENCE_IT[source.classification] || "" }), `${source.title}, p. ${source.page}, ${source.section}`)
            )
          )
        : [h("p", { class: "sv-empty", text: "Nessun passaggio dei paper conferma o smentisce il testo." })];

      const claims = result.claims.map((claim) => {
        const verdict = describeVerdict(claim.verdict);
        const counts = evidenceCounts(claim);
        const total = claim.evidence.length || 1;
        const parts = ["supports", "partially_supports", "contradicts", "insufficient", "irrelevant"].filter((k) => counts[k]);
        return h(
          "div",
          { class: "how-claim" },
          h("p", { class: "how-claim-text", text: `“${claim.text}”` }),
          h(
            "p",
            { class: "how-claim-meta" },
            h("span", { class: `mini-chip mc-${verdict.key}`, text: verdict.title }),
            verdict.key === "nei" ? "" : `, ${Math.round(claim.score)}/100`,
            `, solidità delle prove ${LEVELS_IT[claim.confidence] || claim.confidence}`
          ),
          h(
            "div",
            { class: "stack", role: "img", "aria-label": parts.map((k) => `${counts[k]} ${EVIDENCE_IT[k]}`).join(", ") },
            parts.map((k) => h("span", { class: `seg seg-${k}`, style: { width: `${(counts[k] / total) * 100}%` } }))
          ),
          h("p", { class: "stack-values", text: `${claim.evidence.length} passaggi letti: ${parts.map((k) => `${counts[k]} ${EVIDENCE_IT[k]}`).join(", ")}` })
        );
      });

      const skipped = (result.skipped_claims || []).map((claim) =>
        h("p", { class: "sv-how", text: `Non verificata perché ${VERIFIABILITY_IT[claim.verifiability] || claim.verifiability}: “${claim.text}”` })
      );

      const how = h(
        "details",
        { class: "sv-details" },
        h("summary", { text: "Come ha valutato il modello" }),
        h("p", {
          class: "sv-how",
          text: `Ha diviso il testo in ${result.claims.length} ${result.claims.length === 1 ? "affermazione" : "affermazioni"}. Per ognuna ha cercato i passaggi più simili in ${result.documents.length === 1 ? "il paper" : `ognuno dei ${result.documents.length} paper`} e un modello linguistico li ha giudicati uno alla volta.`,
        }),
        claims,
        skipped,
        result.warnings?.length ? h("div", { class: "sv-warnings" }, h("p", { text: "Avvisi tecnici (in inglese):" }), h("ul", {}, result.warnings.map((w) => h("li", { text: w })))) : null,
        h("p", { class: "sv-note", text: `Solidità delle prove: ${LEVELS_IT[result.confidence] || result.confidence}. L'affidabilità misura quanto i paper forniti sostengono il testo: non è la probabilità che sia vero.` })
      );

      sheetBody.replaceChildren(
        h(
          "div",
          { class: `sv sv-${summary.key}` },
          isExample ? h("p", { class: "sv-example", text: "Esempio dal feed" }) : null,
          h(
            "div",
            { class: "sv-head" },
            h("div", { class: "sv-icon", icon: summary.icon, "aria-hidden": "true" }),
            h("h3", { class: "sv-title", id: "sheet-title", tabindex: "-1", text: summary.title })
          ),
          h(
            "div",
            { class: "sv-score" },
            h("div", { class: "sv-score-row" }, h("span", { text: "Affidabilità" }), h("strong", { text: summary.score === null ? "n.d." : `${summary.score}/100` })),
            h(
              "div",
              { class: "meter", role: "img", "aria-label": summary.score === null ? "Affidabilità non disponibile" : `Affidabilità ${summary.score} su 100` },
              h("div", { class: "meter-fill" })
            )
          ),
          h("p", { class: "sv-label", text: summary.sources.length > 1 ? "Fonti" : "Fonte" }),
          sources,
          how,
          closeRow()
        )
      );
      const fill = $(".meter-fill", sheetBody);
      if (summary.score !== null) requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = `${summary.score}%`)));
      $("#sheet-title").focus({ preventScroll: true });
    }

    function renderError(error, retry) {
      const messages = {
        network: "Il servizio di verifica non risponde. Controlla che il modello sia acceso e riprova.",
        timeout: "La verifica sta impiegando troppo. Riprova più tardi.",
        server: "La verifica non è andata a buon fine. Riprova.",
        invalid: "Questa richiesta non si può verificare. Controlla testo e PDF.",
        job: "La verifica non è andata a buon fine. Riprova.",
        demo: "Questa è una demo senza modello collegato: per verificare un tuo testo serve il modello di Veritas acceso. Intanto puoi aprire i post del feed.",
      };
      if (error.kind !== "demo") console.error("[Veritas] Errore di verifica:", error.kind, error.detail || error);
      const canRetry = ["network", "timeout", "server", "job"].includes(error.kind) && retry;
      sheetBody.replaceChildren(
        h("h3", { class: "sr-only", id: "sheet-title", tabindex: "-1", text: error.kind === "demo" ? "Modello non collegato" : "Verifica non riuscita" }),
        h("p", { class: error.kind === "demo" ? "sv-demo" : "sv-error", role: "alert", text: error.userMessage || messages[error.kind] || messages.server }),
        h(
          "div",
          { class: "sheet-actions" },
          canRetry ? h("button", { class: "btn", type: "button", text: "Riprova", onclick: retry }) : null,
          h("button", { class: "btn btn-ghost", type: "button", text: "Chiudi", onclick: closeSheet })
        )
      );
      $("#sheet-title").focus({ preventScroll: true });
    }

    function openPost(post) {
      const { badge } = badges.get(post.id) || {};
      if (guideStep === 1) setGuide(2);
      requestId++;
      openSheet(badge || $("#tab-feed"));
      const result = feedResults[post.id];
      if (!result) {
        sheetBody.replaceChildren(
          h("h3", { class: "sr-only", id: "sheet-title", tabindex: "-1", text: "Post non ancora verificato" }),
          h("p", { class: "sv-demo", text: "Questo post non è ancora stato verificato: va lanciato genera_feed.py con il modello." }),
          closeRow()
        );
        return $("#sheet-title").focus({ preventScroll: true });
      }
      renderResult(result, { paperTitles: paperTitlesFor(post), isExample: !badge || $("#tab-check").getAttribute("aria-selected") === "true" });
    }

    async function verifyOwn(input, trigger) {
      const id = ++requestId;
      openSheet(trigger);
      if (!isLive) return renderError(new CheckError("demo"));
      const update = renderProgress();
      try {
        const result = await verifyRemote(input, { onStep: update, isCancelled: () => id !== requestId });
        if (id !== requestId) return;
        const titles = new Map(posts.flatMap((post) => (post.papers || []).map((paper) => [paper.file, paper.title])));
        renderResult(result, { paperTitles: titles });
      } catch (error) {
        if (id !== requestId || error.kind === "cancelled") return;
        renderError(error instanceof CheckError ? error : new CheckError("server", null, error), () => verifyOwn(input, trigger));
      }
    }

    // ---------------------------------------------------------- Guida: cosa si può toccare
    // Passo 1: evidenzia il primo bollino. Passo 2: evidenzia "Verifica tu". Passo 3: fatto.
    let guideStep = 1;
    const guideItems = $$(".guide-item");
    const guideFor = (name) => guideItems.find((item) => item.dataset.guide === name);

    function setGuide(step) {
      guideStep = Math.max(guideStep, step);
      $$(".is-hinted", screen).forEach((el) => el.classList.remove("is-hinted"));
      const firstBadge = posts.length ? badges.get(posts[0].id)?.badge : null;
      if (guideStep === 1 && firstBadge) firstBadge.classList.add("is-hinted");
      if (guideStep === 2) $("#tab-check").classList.add("is-hinted");
      guideFor("post").classList.toggle("is-active", guideStep === 1);
      guideFor("post").classList.toggle("is-done", guideStep > 1);
      guideFor("own").classList.toggle("is-active", guideStep === 2);
      guideFor("own").classList.toggle("is-done", guideStep > 2);
    }

    guideFor("post").addEventListener("click", () => {
      selectTab($("#tab-feed"));
      $("#view-feed").scrollTo({ top: 0 });
      if (posts.length) openPost(posts[0]);
    });
    guideFor("own").addEventListener("click", () => {
      if (!sheet.hidden) closeSheet();
      selectTab($("#tab-check"));
      ownInput.focus({ preventScroll: true });
    });

    // Su schermi larghi le indicazioni stanno accanto al telefono, all'altezza di ciò che indicano.
    const wide = window.matchMedia("(min-width: 701px)");
    function placeGuide() {
      if (!wide.matches) {
        guideItems.forEach((item) => item.style.removeProperty("top"));
        return;
      }
      const stageBox = stage.getBoundingClientRect();
      const phoneBox = $(".phone", stage).getBoundingClientRect();
      const targets = {
        post: posts.length ? badges.get(posts[0].id)?.badge : null,
        own: $("#tab-check"),
      };
      guideItems.forEach((item) => {
        const target = targets[item.dataset.guide];
        const box = target?.getBoundingClientRect();
        if (!box || !box.height || box.bottom < phoneBox.top || box.top > phoneBox.bottom) return;
        const top = box.top + box.height / 2 - stageBox.top - item.offsetHeight / 2;
        item.style.top = `${Math.max(0, top)}px`;
        item.style.setProperty("--reach", `${Math.max(16, phoneBox.left - item.getBoundingClientRect().right)}px`);
      });
    }
    window.addEventListener("resize", placeGuide);
    wide.addEventListener("change", placeGuide);
    $("#view-feed").addEventListener("scroll", placeGuide, { passive: true });
    document.fonts?.ready.then(placeGuide);

    setGuide(1);
    loadFeed().then(() => {
      if (isLive) loadServerPapers();
    });
  }

  // ================================================================ Newsletter
  function initNewsletter() {
    const form = $("#nl-form");
    const email = $("#nl-email");
    const consent = $("#nl-consent");
    const honeypot = $("#nl-hp");
    const message = $("#nl-msg");
    const submit = $("#nl-submit");
    const say = (text, kind) => {
      message.textContent = text;
      message.className = `form-msg ${kind ? `is-${kind}` : ""}`;
    };

    email.addEventListener("input", () => email.removeAttribute("aria-invalid"));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
        email.setAttribute("aria-invalid", "true");
        email.focus();
        return say("Scrivi un indirizzo email valido, per esempio nome@esempio.it.", "error");
      }
      if (!consent.checked) {
        consent.focus();
        return say("Per iscriverti serve il consenso a ricevere gli aggiornamenti.", "error");
      }
      if (honeypot.value) return say("Quasi fatto: controlla la tua email e conferma l'iscrizione.", "ok"); // bot

      submit.disabled = true;
      submit.textContent = "Invio…";
      say("");
      const data = new FormData();
      data.append("EMAIL", value);
      data.append("OPT_IN", "1");
      data.append("email_address_check", "");
      data.append("locale", "en");
      try {
        // Brevo non espone una risposta leggibile da altri siti: la richiesta parte in modalità
        // "no-cors" e la conferma vera arriva con la mail di doppio opt-in.
        await fetch(config.newsletterAction, { method: "POST", mode: "no-cors", body: data });
        form.reset();
        say("Quasi fatto: controlla la tua email e conferma l'iscrizione.", "ok");
      } catch (error) {
        console.error("[Veritas] Iscrizione newsletter non inviata:", error);
        say(`Iscrizione non inviata. Controlla la connessione e riprova, oppure scrivici a ${config.contactEmail}.`, "error");
      } finally {
        submit.disabled = false;
        submit.textContent = "Iscriviti";
      }
    });
  }

  // ================================================================ Sostienici, contatti, privacy
  function initSupport() {
    const pageUrl = window.location.href.split(/[?#]/)[0];

    $("#copy-link").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pageUrl);
        toast("Link copiato");
      } catch (_) {
        toast(`Copia questo link: ${pageUrl}`);
      }
    });

    const share = $("#native-share");
    if (navigator.share) {
      share.hidden = false;
      share.addEventListener("click", () =>
        navigator.share({ title: "Veritas", text: "Fatti, non follower. Il social della scienza verificata.", url: pageUrl }).catch(() => {})
      );
    }

    if (config.linkedinUrl) {
      $("#support-linkedin").hidden = false;
      $("#linkedin-link").href = config.linkedinUrl;
      $("#footer-linkedin").hidden = false;
      $("#footer-linkedin").href = config.linkedinUrl;
    }

    if (config.contactEmail) {
      $$(".contact-email").forEach((link) => {
        link.href = `mailto:${config.contactEmail}`;
        link.textContent = config.contactEmail;
      });
      $$(".contact-mailto").forEach((link) => (link.href = `mailto:${config.contactEmail}?subject=${encodeURIComponent("Collaborazione con Veritas")}`));
    }

    const dialog = $("#privacy-dialog");
    $$("[data-open-privacy]").forEach((button) =>
      button.addEventListener("click", () => (dialog.showModal ? dialog.showModal() : dialog.setAttribute("open", "")))
    );
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  // ================================================================ Avvio
  initNav();
  initHero();
  initCounters();
  initPhone();
  initNewsletter();
  initSupport();
})();
