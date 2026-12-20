"use strict";
const $ = (id) => document.getElementById(id);
const editor = $("editor"),
  reader = $("reader"),
  script = $("script"),
  stage = $("stage"),
  play = $("play");
const sample =
  "Olá! Seja bem-vindo.\n\nEste é o seu teleprompter. Cole ou escreva seu roteiro no editor e ajuste a velocidade de rolagem.\n\nMantenha o olhar na linha de leitura, fale com naturalidade e siga no seu ritmo.\n\nQuando estiver pronto, pressione Iniciar.";
const key = "teleprompter-pt-v1";
// Mantém no máximo uma linha em branco entre parágrafos.
function normalizeParagraphs(text) {
  return text.replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n)+/g, "\n\n");
}

let data = { text: sample, speed: 35, size: 42, mirror: false };
try {
  const stored = JSON.parse(localStorage.getItem(key));
  if (stored && typeof stored.text === "string") {
    data = { ...data, ...stored };
  }
} catch {}
data.text = normalizeParagraphs(data.text);
data.speed = Math.min(150, Math.max(10, Number(data.speed) || 35));
data.size = Math.min(90, Math.max(20, Number(data.size) || 42));
data.mirror = !!data.mirror;
// Migra o roteiro único da versão anterior sem perder o texto ou as configurações.
data.scripts = Array.isArray(data.scripts)
  ? data.scripts
      .filter((item) => item && typeof item.text === "string")
      .map((item, index) => ({
        name: typeof item.name === "string" && item.name.trim()
          ? item.name.trim().slice(0, 100)
          : "Roteiro " + (index + 1),
        text: normalizeParagraphs(item.text),
      }))
  : [];
if (!data.scripts.length) data.scripts = [{ name: "Roteiro 1", text: data.text }];
data.activeScript = Number.isInteger(data.activeScript)
  ? Math.max(0, Math.min(data.scripts.length - 1, data.activeScript))
  : 0;
data.text = data.scripts[data.activeScript].text;
data.recordMode = data.recordMode === "video" ? "video" : "audio";
let running = false,
  raf = 0,
  last = 0,
  position = 0,
  ended = false,
  writingScroll = false;
let wakeLock = null;
function serializeData(state) {
  // O texto ativo já está em scripts; evita gravar uma cópia extra de livros longos.
  return JSON.stringify({ ...state, text: "" });
}
function save() {
  data.scripts[data.activeScript].text = data.text;
  try {
    localStorage.setItem(key, serializeData(data));
    $("saved").querySelector("span").textContent = "Salvo neste dispositivo";
  } catch {
    $("saved").querySelector("span").textContent = "Não foi possível salvar";
  }
}
function sliderFill(el) {
  el.style.setProperty(
    "--range",
    ((el.value - el.min) / (el.max - el.min)) * 100 + "%",
  );
}
function applySettings() {
  $("full-speed").value = data.speed;
  sliderFill($("full-speed"));
  $("full-size").value = data.size;
  sliderFill($("full-size"));
  document.documentElement.style.setProperty("--reader-size", data.size + "px");
  $("full-speed-value").textContent = data.speed + " px/s";
  $("full-size-value").textContent = data.size + " px";
  script.classList.toggle("mirror", data.mirror);
  $("mirror").setAttribute("aria-pressed", String(data.mirror));
}
function maxScroll() {
  return Math.max(0, reader.scrollHeight - reader.clientHeight);
}
function progress() {
  const n = maxScroll(),
    p = n
      ? Math.min(100, Math.max(0, Math.round((reader.scrollTop / n) * 100)))
      : 0;
  $("bar").style.width = p + "%";
  $("percent").textContent = p + "%";
  $("progress").setAttribute("aria-valuenow", p);
}
function layout() {
  const h = reader.clientHeight;
  if (!h) return;
  const top = Math.round(h * 0.31);
  stage.style.setProperty("--reader-height", h + "px");
  reader.style.setProperty("--top-pad", top + "px");
  reader.style.setProperty(
    "--bottom-pad",
    Math.max(0, h - top - Math.min(data.size * 1.4, script.offsetHeight)) +
      "px",
  );
  position = reader.scrollTop;
  progress();
}
function renderText() {
  script.textContent = data.text || "Seu roteiro aparecerá aqui.";
  script.style.color = data.text ? "" : "#777";
  script.classList.toggle("empty", !data.text);
  $("words").textContent =
    (data.text.trim() ? data.text.trim().split(/\s+/).length : 0) + " palavras";
  $("chars").textContent = data.text.length + " caracteres";
  play.disabled = !data.text.trim();
  layout();
  progress();
}
function status(s) {
  $("state").textContent = s;
}
function ui() {
  play.querySelector("span").textContent = running
    ? "Pausar"
    : ended
      ? "Recomeçar"
      : reader.scrollTop > 1
        ? "Continuar"
        : "Iniciar";
  play.querySelector("svg").innerHTML = running
    ? '<path d="M7 5h4v14H7zM14 5h4v14h-4z"/>'
    : '<path d="M8 5v14l11-7z"/>';
}
async function requestWake() {
  try {
    if (navigator.wakeLock && running) {
      const lock = await navigator.wakeLock.request("screen");
      if (running) wakeLock = lock;
      else lock.release();
    }
  } catch {}
}
function pause(s = "Pausado") {
  running = false;
  cancelAnimationFrame(raf);
  last = 0;
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  status(s);
  ui();
}
function frame(t) {
  if (!running) return;
  if (last) {
    position += (Math.min(100, t - last) * data.speed) / 1000;
    const max = maxScroll();
    if (position >= max) {
      reader.scrollTop = max;
      ended = true;
      progress();
      pause("Concluído");
      return;
    }
    reader.scrollTop = position;
    progress();
  }
  last = t;
  raf = requestAnimationFrame(frame);
}
function start() {
  if (!data.text.trim()) return;
  if (ended || reader.scrollTop >= maxScroll() - 1) {
    reader.scrollTop = 0;
    ended = false;
  }
  position = reader.scrollTop;
  running = true;
  last = 0;
  status("Em leitura");
  ui();
  requestWake();
  raf = requestAnimationFrame(frame);
}
function toggle() {
  if (!data.text.trim() || !reader.clientHeight) return;
  running ? pause() : start();
}
function reset() {
  ended = false;
  pause("Pronto");
  reader.scrollTop = 0;
  position = 0;
  progress();
  ui();
}
const scriptList = $("script-list"),
  newScript = $("new-script"),
  newScriptMenu = $("new-script-menu"),
  newBlankScript = $("new-blank-script"),
  importTxtButton = $("import-txt"),
  importEpubButton = $("import-epub"),
  txtFile = $("txt-file"),
  epubFile = $("epub-file"),
  renameScript = $("rename-script"),
  deleteScript = $("delete-script"),
  scriptOptions = $("script-options");
let importing = false;

function closeScriptOptions(restoreFocus = false) {
  if (!scriptOptions.open) return;
  scriptOptions.open = false;
  if (restoreFocus) scriptOptions.querySelector("summary").focus();
}
function closeNewScriptMenu(restoreFocus = false) {
  if (!newScriptMenu.open) return;
  newScriptMenu.open = false;
  if (restoreFocus) newScript.focus();
}

document.addEventListener("pointerdown", (e) => {
  if (scriptOptions.open && !scriptOptions.contains(e.target)) {
    closeScriptOptions();
  }
  if (newScriptMenu.open && !newScriptMenu.contains(e.target)) {
    closeNewScriptMenu();
  }
});
scriptOptions.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && scriptOptions.open) {
    closeScriptOptions(true);
    e.stopPropagation();
  }
});
newScriptMenu.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && newScriptMenu.open) {
    closeNewScriptMenu(true);
    e.stopPropagation();
  }
});
newScriptMenu.addEventListener("toggle", () => {
  if (newScriptMenu.open) closeScriptOptions();
});
scriptOptions.addEventListener("toggle", () => {
  if (scriptOptions.open) closeNewScriptMenu();
});

function renderScriptMenu() {
  scriptList.replaceChildren();
  data.scripts.forEach((item, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = item.name;
    scriptList.appendChild(option);
  });
  scriptList.value = String(data.activeScript);
  deleteScript.disabled = data.scripts.length === 1;
  if (stage.classList.contains("is-full")) {
    $("stage-title-label").textContent = data.scripts[data.activeScript].name;
  }
}

function openScript(index) {
  closeScriptOptions();
  closeNewScriptMenu();
  data.activeScript = index;
  data.text = data.scripts[index].text;
  editor.value = data.text;
  reset();
  renderText();
  renderScriptMenu();
  save();
}

function nextScriptName() {
  let number = data.scripts.length + 1;
  while (data.scripts.some((item) => item.name === "Roteiro " + number)) number++;
  return "Roteiro " + number;
}

scriptList.addEventListener("change", () => {
  save();
  openScript(Number(scriptList.value));
});
newBlankScript.addEventListener("click", () => {
  closeNewScriptMenu(true);
  const name = prompt("Nome do novo roteiro:", nextScriptName())?.trim();
  if (!name) return;
  save();
  data.scripts.push({ name: name.slice(0, 100), text: "" });
  openScript(data.scripts.length - 1);
  editor.focus();
});

function uniqueImportedName(value) {
  const base = (value || "Roteiro importado").trim().slice(0, 100);
  let name = base;
  let number = 2;
  while (data.scripts.some((item) => item.name === name)) {
    const suffix = " (" + number++ + ")";
    name = base.slice(0, 100 - suffix.length) + suffix;
  }
  return name;
}

function setImporting(value) {
  importing = value;
  newScriptMenu.setAttribute("aria-busy", String(value));
  newBlankScript.disabled = value;
  importTxtButton.disabled = value;
  importEpubButton.disabled = value;
  newScript.querySelector("span").textContent = value ? "Importando…" : "Novo roteiro";
  newScript.setAttribute("aria-label", value ? "Importando roteiro" : "Novo roteiro");
}

async function handleScriptImport(input, kind) {
  const file = input.files?.[0];
  input.value = "";
  if (!file || importing) return;
  if (!file.name.toLowerCase().endsWith("." + kind)) {
    alert("Selecione um arquivo ." + kind + " válido.");
    return;
  }
  closeNewScriptMenu();
  setImporting(true);
  try {
    const importer = globalThis.AVAImport;
    if (!importer) throw new Error("O arquivo importadores.js não foi carregado. Verifique a pasta do projeto.");
    const imported = await (kind === "txt" ? importer.readTxt(file) : importer.readEpub(file));
    data.scripts[data.activeScript].text = data.text;
    const item = {
      name: uniqueImportedName(imported.name),
      text: normalizeParagraphs(imported.text),
    };
    const next = {
      ...data,
      scripts: [...data.scripts, item],
      activeScript: data.scripts.length,
      text: item.text,
    };
    // Testa o espaço real disponível antes de trocar o roteiro atual.
    // Se o navegador não conseguir guardar o livro, nada é sobrescrito.
    try {
      localStorage.setItem(key, serializeData(next));
    } catch {
      throw new Error("Não há espaço suficiente para salvar esse roteiro no navegador. Importe um arquivo menor ou libere espaço removendo roteiros que não pretende manter.");
    }
    data = next;
    openScript(data.activeScript);
    editor.focus();
  } catch (error) {
    console.error("Erro ao importar roteiro:", error);
    alert(error?.message || "Não foi possível importar o arquivo.");
  } finally {
    setImporting(false);
  }
}

importTxtButton.addEventListener("click", () => {
  closeNewScriptMenu();
  if (!importing) txtFile.click();
});
importEpubButton.addEventListener("click", () => {
  closeNewScriptMenu();
  if (!importing) epubFile.click();
});
txtFile.addEventListener("change", () => handleScriptImport(txtFile, "txt"));
epubFile.addEventListener("change", () => handleScriptImport(epubFile, "epub"));
renameScript.addEventListener("click", () => {
  closeScriptOptions(true);
  const item = data.scripts[data.activeScript];
  const name = prompt("Novo nome do roteiro:", item.name)?.trim();
  if (!name) return;
  item.name = name.slice(0, 100);
  renderScriptMenu();
  save();
});
deleteScript.addEventListener("click", () => {
  if (data.scripts.length <= 1) return;
  closeScriptOptions(true);
  const item = data.scripts[data.activeScript];
  if (!confirm('Excluir o roteiro "' + item.name + '"?')) return;
  data.scripts.splice(data.activeScript, 1);
  openScript(Math.min(data.activeScript, data.scripts.length - 1));
});
editor.value = data.text;
renderScriptMenu();
applySettings();
renderText();
save();
new ResizeObserver(layout).observe(reader);
function updateScript() {
  const raw = editor.value,
    clean = normalizeParagraphs(raw);
  if (clean !== raw) {
    const start = normalizeParagraphs(
      raw.slice(0, editor.selectionStart),
    ).length;
    const end = normalizeParagraphs(raw.slice(0, editor.selectionEnd)).length;
    editor.value = clean;
    editor.setSelectionRange(
      Math.min(start, clean.length),
      Math.min(end, clean.length),
    );
  }
  data.text = clean;
  reset();
  renderText();
  save();
}
editor.addEventListener("input", (e) => {
  if (!e.isComposing) updateScript();
});
editor.addEventListener("compositionend", updateScript);
$("clear").addEventListener("click", () => {
  closeScriptOptions();
  if (editor.value && !confirm("Limpar o texto do roteiro atual?")) return;
  editor.value = "";
  data.text = "";
  reset();
  renderText();
  save();
  editor.focus();
});
play.addEventListener("click", toggle);
$("reset").addEventListener("click", reset);
$("mirror").addEventListener("click", () => {
  data.mirror = !data.mirror;
  applySettings();
  save();
});
$("full-speed").addEventListener("input", (e) => {
  data.speed = Number(e.target.value);
  applySettings();
  save();
});
$("full-size").addEventListener("input", (e) => {
  const fraction = maxScroll() ? reader.scrollTop / maxScroll() : 0;
  data.size = Number(e.target.value);
  applySettings();
  layout();
  reader.scrollTop = fraction * maxScroll();
  position = reader.scrollTop;
  ended = false;
  progress();
  save();
});
reader.addEventListener(
  "scroll",
  () => {
    progress();
    if (!running) {
      position = reader.scrollTop;
      if (reader.scrollTop < maxScroll() - 1) ended = false;
      ui();
    }
  },
  { passive: true },
);
reader.addEventListener(
  "wheel",
  () => {
    if (running) pause();
  },
  { passive: true },
);
reader.addEventListener(
  "touchstart",
  () => {
    if (running) pause();
  },
  { passive: true },
);
function syncFull() {
  const full =
    document.fullscreenElement === stage ||
    stage.classList.contains("full-fallback");
  stage.classList.toggle("is-full", full);
  $("stage-title-label").textContent = full
    ? data.scripts[data.activeScript].name
    : "Leitura";
  if (!full) $("full-settings-menu").open = false;
  $("full").setAttribute("aria-pressed", String(full));
  $("full").setAttribute(
    "aria-label",
    full ? "Sair da tela cheia" : "Tela cheia",
  );
  $("full").title = full ? "Sair da tela cheia" : "Tela cheia";
  $("full").querySelector("svg").innerHTML = full
    ? '<path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5" />'
    : '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />';
  $("full").querySelector("span").textContent = full
    ? "Sair da tela cheia"
    : "Tela cheia";
  requestAnimationFrame(layout);
}
async function toggleFull() {
  if (document.fullscreenElement === stage) {
    await document.exitFullscreen();
    return;
  }
  if (stage.classList.contains("full-fallback")) {
    stage.classList.remove("full-fallback");
    document.body.style.overflow = "";
    syncFull();
    return;
  }
  try {
    if (!stage.requestFullscreen) throw Error();
    await stage.requestFullscreen();
  } catch {
    stage.classList.add("full-fallback");
    document.body.style.overflow = "hidden";
    syncFull();
  }
}
$("full").addEventListener("click", toggleFull);
document.addEventListener("fullscreenchange", syncFull);
const fullSettingsMenu = $("full-settings-menu");
const recordResultMenu = $("record-result");
const workspace = $("workspace");
const viewEditor = $("view-editor");
const viewReader = $("view-reader");

function setMobileView(view) {
  const editing = view === "editor";
  closeScriptOptions();
  closeNewScriptMenu();
  fullSettingsMenu.open = false;
  recordResultMenu.open = false;
  if (editing && running) pause();
  workspace.setAttribute("data-view", editing ? "editor" : "reader");
  viewEditor.setAttribute("aria-pressed", String(editing));
  viewReader.setAttribute("aria-pressed", String(!editing));
  if (!editing) requestAnimationFrame(layout);
}
viewEditor.addEventListener("click", () => setMobileView("editor"));
viewReader.addEventListener("click", () => setMobileView("reader"));

document.addEventListener("pointerdown", (e) => {
  if (fullSettingsMenu.open && !fullSettingsMenu.contains(e.target)) {
    fullSettingsMenu.open = false;
  }
  if (recordResultMenu.open && !recordResultMenu.contains(e.target)) {
    recordResultMenu.open = false;
  }
});
fullSettingsMenu.addEventListener("toggle", () => {
  if (fullSettingsMenu.open) recordResultMenu.open = false;
});
recordResultMenu.addEventListener("toggle", () => {
  if (recordResultMenu.open) fullSettingsMenu.open = false;
});
fullSettingsMenu.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && fullSettingsMenu.open) {
    fullSettingsMenu.open = false;
    fullSettingsMenu.querySelector("summary").focus();
    e.stopPropagation();
  }
});
recordResultMenu.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && recordResultMenu.open) {
    recordResultMenu.open = false;
    recordResultMenu.querySelector("summary").focus();
    e.stopPropagation();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && stage.classList.contains("full-fallback")) {
    toggleFull();
    return;
  }
  if (
    e.target.matches("textarea,input,button,select,a,audio,video,summary") ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey
  )
    return;
  if (e.code === "Space") {
    e.preventDefault();
    toggle();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && running) pause();
});

// A gravação é feita no dispositivo, sem enviar áudio ou vídeo a um servidor.
(function mediaRecording() {
  const button = $("record"),
    label = $("record-label"),
    shortLabel = $("record-short-label"),
    message = $("record-status"),
    time = $("record-time"),
    result = $("record-result"),
    audio = $("audio-preview"),
    video = $("video-preview"),
    camera = $("camera-preview"),
    audioMode = $("record-mode-audio"),
    videoMode = $("record-mode-video"),
    download = $("record-download"),
    downloadLabel = $("record-download-label"),
    note = $("record-note"),
    wav = $("record-wav"),
    wavLabel = $("record-wav-label"),
    open = $("record-open"),
    compat = $("record-compat"),
    importLabel = $("record-import-label"),
    importText = $("record-import-text"),
    importInput = $("record-import"),
    share = $("record-share");
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const nativeRecorder = typeof MediaRecorder !== "undefined";
  const canMic = !!navigator.mediaDevices?.getUserMedia;
  const embedded = window.self !== window.top;
  let recorder = null,
    stream = null,
    engine = null,
    starting = false,
    startedAt = 0,
    timer = null,
    objectUrl = null,
    lastElapsed = 0,
    active = false,
    stopping = false,
    recordedFile = null,
    mode = data.recordMode === "video" && nativeRecorder ? "video" : "audio";
  const isVideo = () => mode === "video";
  const mediaName = () => isVideo() ? "vídeo" : "áudio";
  const deviceName = () => isVideo() ? "a câmera e o microfone" : "o microfone";
  function showMessage(msg) {
    message.textContent = msg;
    const routine = [
      "Microfone desligado",
      "Câmera e microfone desligados",
      "Gravando áudio…",
      "Gravando vídeo…",
      "Gravando WAV…",
      "Gravação concluída",
    ];
    message.setAttribute("data-compact-hidden", String(routine.includes(msg)));
  }
  function showTime(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    time.textContent =
      String(Math.floor(sec / 60)).padStart(2, "0") +
      ":" +
      String(sec % 60).padStart(2, "0");
  }
  function stopTimer() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }
  function releaseDevices() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    camera.pause();
    camera.srcObject = null;
    camera.hidden = true;
  }
  function closeEngine() {
    if (!engine) return;
    try {
      engine.source?.disconnect();
      engine.processor?.disconnect();
      engine.gain?.disconnect();
      if (engine.processor) engine.processor.onaudioprocess = null;
      engine.context.close().catch(() => {});
    } catch {}
    engine = null;
  }
  function syncButton() {
    const busy = starting || stopping || active;
    button.disabled =
      starting || stopping || !canMic ||
      (isVideo() ? !nativeRecorder : !nativeRecorder && !AudioCtx);
    audioMode.disabled = busy;
    videoMode.disabled = busy || !nativeRecorder;
    audioMode.setAttribute("aria-pressed", String(!isVideo()));
    videoMode.setAttribute("aria-pressed", String(isVideo()));
    wavLabel.hidden = isVideo();
    wav.disabled = busy || isVideo() || !AudioCtx || !nativeRecorder;
    importLabel.setAttribute("aria-disabled", String(busy));
    importInput.disabled = busy;
    importInput.accept = isVideo() ? "video/*" : "audio/*";
    importText.textContent = "Selecionar " + mediaName();
    compat.hidden = isVideo() && open.hidden && importLabel.hidden;
    button.setAttribute("aria-pressed", String(active));
    label.textContent = starting
      ? "Aguardando…"
      : stopping
        ? "Finalizando…"
        : active
          ? "Parar gravação"
          : "Gravar " + mediaName();
    shortLabel.textContent = starting
      ? "Aguarde"
      : stopping
        ? "Finalizando"
        : active
          ? "Parar"
          : "Gravar";
    button.setAttribute("aria-label", label.textContent);
    viewReader.setAttribute("data-recording", String(active));
    viewReader.setAttribute("aria-label", active ? "Leitura, gravação em andamento" : "Leitura");
  }
  function help() {
    const online = location.protocol === "https:";
    if (online) open.href = location.href;
    open.hidden = !online;
    importLabel.hidden = false;
    compat.hidden = false;
  }
  function extension(type, kind) {
    type = (type || "").toLowerCase();
    if (kind === "video") {
      if (type.includes("mp4")) return "mp4";
      if (type.includes("quicktime")) return "mov";
      if (type.includes("3gpp")) return "3gp";
      if (type.includes("ogg")) return "ogv";
      return "webm";
    }
    if (type.includes("mp4") || type.includes("aac")) return "m4a";
    if (type.includes("ogg")) return "ogg";
    if (type.includes("wav")) return "wav";
    if (type.includes("mpeg")) return "mp3";
    if (type.includes("3gpp")) return "3gp";
    return "webm";
  }
  function showRecording(blob, name, kind = mode) {
    const videoResult = kind === "video";
    audio.pause();
    video.pause();
    audio.removeAttribute("src");
    video.removeAttribute("src");
    audio.hidden = videoResult;
    video.hidden = !videoResult;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    const player = videoResult ? video : audio;
    player.src = objectUrl;
    player.load();
    download.href = objectUrl;
    downloadLabel.textContent = videoResult ? "Baixar vídeo" : "Baixar áudio";
    download.download =
      name ||
      "teleprompter-" + kind + "-" +
        new Date().toISOString().replace(/[:.]/g, "-") +
        "." +
        extension(blob.type, kind);
    recordedFile = new File([blob], download.download, {
      type: blob.type || "application/octet-stream",
    });
    try {
      share.hidden = !(
        navigator.share && navigator.canShare?.({ files: [recordedFile] })
      );
    } catch {
      share.hidden = true;
    }
    result.hidden = false;
    fullSettingsMenu.open = false;
    result.open = true;
    note.hidden = false;
  }
  function explainError(err) {
    if (
      err?.name === "NotAllowedError" ||
      err?.name === "PermissionDeniedError" ||
      err?.name === "SecurityError"
    ) {
      help();
      return embedded
        ? "Permissão bloqueada nesta janela. Abra o aplicativo diretamente no navegador e permita " + deviceName() + "."
        : "Permissão bloqueada. Permita " + deviceName() + " nas configurações do navegador e do dispositivo.";
    }
    if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError")
      return isVideo() ? "Câmera ou microfone não encontrado." : "Nenhum microfone encontrado.";
    if (err?.name === "NotReadableError" || err?.name === "TrackStartError")
      return "Dispositivo ocupado ou inacessível. Feche outros apps que usam " + deviceName() + " e tente novamente.";
    if (err?.name === "NotSupportedError") {
      help();
      return isVideo()
        ? "Formato de vídeo incompatível. Tente outro navegador atualizado."
        : "Formato de áudio incompatível. Marque o modo WAV e tente novamente.";
    }
    help();
    return (
      "Não foi possível gravar (" +
      (err?.name || "erro de gravação") +
      (isVideo() ? "). Verifique a câmera e tente novamente." : "). Tente o modo WAV ou abra no navegador.")
    );
  }
  function finish(blob, failed = false) {
    stopTimer();
    releaseDevices();
    closeEngine();
    recorder = null;
    active = false;
    starting = false;
    stopping = false;
    syncButton();
    showTime(lastElapsed || Math.max(0, performance.now() - startedAt));
    if (blob && blob.size > 0) {
      showRecording(blob);
      showMessage(
        failed
          ? "Gravação interrompida; " + mediaName() + " recuperado."
          : "Gravação concluída",
      );
    } else {
      if (!isVideo() && AudioCtx) wav.checked = true;
      help();
      result.hidden = !recordedFile;
      note.hidden = !recordedFile;
      showMessage(isVideo()
        ? "Nenhum vídeo recebido. Verifique a câmera e tente novamente."
        : "Nenhum áudio recebido. Tente novamente no modo WAV.");
    }
  }
  function begin() {
    audio.pause();
    video.pause();
    result.hidden = true;
    result.open = false;
    note.hidden = true;
    active = true;
    starting = false;
    startedAt = performance.now();
    lastElapsed = 0;
    showTime(0);
    timer = setInterval(() => showTime(performance.now() - startedAt), 200);
    showMessage(!isVideo() && wav.checked ? "Gravando WAV…" : "Gravando " + mediaName() + "…");
    syncButton();
  }
  function startNative() {
    // O navegador escolhe o formato primeiro. Alguns Androids anunciam codecs que não conseguem iniciar.
    let lastError;
    const types = isVideo() ? [
      "",
      "video/webm;codecs=vp8,opus",
      "video/webm",
      "video/mp4",
    ] : [
      "",
      "audio/webm",
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    for (const type of types) {
      if (
        type &&
        MediaRecorder.isTypeSupported &&
        !MediaRecorder.isTypeSupported(type)
      )
        continue;
      try {
        const candidate = type
          ? new MediaRecorder(stream, { mimeType: type })
          : new MediaRecorder(stream);
        const chunks = [];
        let failed = false;
        candidate.addEventListener("dataavailable", (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        });
        candidate.addEventListener("error", () => {
          failed = true;
          showMessage("Tentando recuperar a gravação…");
        });
        candidate.addEventListener("stop", () => {
          if (recorder !== candidate) return;
          const blob = new Blob(chunks, {
            type: chunks[0]?.type || candidate.mimeType || type || (isVideo() ? "video/webm" : "audio/webm"),
          });
          finish(blob, failed);
        });
        // Sem timeslice: o Android finaliza o arquivo inteiro ao pressionar Parar.
        candidate.start();
        recorder = candidate;
        begin();
        return;
      } catch (err) {
        lastError = err;
      }
    }
    throw (
      lastError || new DOMException("Formato indisponível", "NotSupportedError")
    );
  }
  function wavBlob(chunks, rate) {
    const count = chunks.reduce((n, chunk) => n + chunk.length, 0);
    if (!count) return null;
    const header = new ArrayBuffer(44),
      view = new DataView(header);
    function ascii(at, str) {
      for (let i = 0; i < str.length; i++)
        view.setUint8(at + i, str.charCodeAt(i));
    }
    ascii(0, "RIFF");
    view.setUint32(4, 36 + count * 2, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, count * 2, true);
    return new Blob([header, ...chunks], { type: "audio/wav" });
  }
  async function startWav() {
    if (!engine) {
      const context = new AudioCtx();
      engine = { context, chunks: [] };
      await context.resume();
    }
    const { context, chunks } = engine;
    if (context.state !== "running")
      await Promise.race([
        context.resume(),
        new Promise((_, reject) =>
          setTimeout(
            () =>
              reject(new DOMException("Áudio bloqueado", "NotAllowedError")),
            3500,
          ),
        ),
      ]);
    const source = context.createMediaStreamSource(stream),
      processor = context.createScriptProcessor(4096, 1, 1),
      gain = context.createGain();
    engine.source = source;
    engine.processor = processor;
    engine.gain = gain;
    gain.gain.value = 0;
    processor.onaudioprocess = (e) => {
      if (!active) return;
      const samples = e.inputBuffer.getChannelData(0),
        pcm = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]));
        pcm[i] = value < 0 ? value * 32768 : value * 32767;
      }
      chunks.push(pcm);
    };
    source.connect(processor);
    processor.connect(gain);
    gain.connect(context.destination);
    begin();
  }
  async function startRecording() {
    if (active || starting || stopping || !canMic || (isVideo() && !nativeRecorder)) return;
    starting = true;
    syncButton();
    showMessage("Solicitando acesso " + (isVideo() ? "à câmera e ao microfone…" : "ao microfone…"));
    try {
      // Desbloqueie o AudioContext no toque do usuário, antes do pedido de permissão.
      let resume;
      if (!isVideo() && AudioCtx && (wav.checked || !nativeRecorder)) {
        const context = new AudioCtx();
        engine = { context, chunks: [] };
        resume = context.resume().catch(() => {});
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: isVideo() ? { facingMode: "user" } : false,
      });
      stream.getTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (active && !stopping) stopRecording();
        });
      });
      if (isVideo()) {
        camera.srcObject = stream;
        camera.hidden = false;
        camera.play().catch(() => {});
      }
      if (!isVideo() && (wav.checked || !nativeRecorder)) {
        if (resume)
          await Promise.race([
            resume,
            new Promise((resolve) => setTimeout(resolve, 3000)),
          ]);
        await startWav();
      } else {
        try {
          startNative();
        } catch (error) {
          if (!isVideo() && AudioCtx) wav.checked = true;
          throw error;
        }
      }
    } catch (error) {
      releaseDevices();
      closeEngine();
      recorder = null;
      starting = false;
      active = false;
      stopping = false;
      stopTimer();
      syncButton();
      showMessage(explainError(error));
    }
  }
  function stopRecording() {
    if (!active || stopping) return;
    lastElapsed = performance.now() - startedAt;
    stopTimer();
    showTime(lastElapsed);
    stopping = true;
    syncButton();
    showMessage("Finalizando " + mediaName() + "…");
    try {
      if (engine) {
        const blob = wavBlob(engine.chunks, engine.context.sampleRate);
        finish(blob);
        return;
      }
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
        return;
      }
      finish(null, true);
    } catch (error) {
      releaseDevices();
      closeEngine();
      recorder = null;
      stopping = false;
      active = false;
      syncButton();
      result.hidden = !recordedFile;
      note.hidden = !recordedFile;
      showMessage(explainError(error));
    }
  }
  if (!nativeRecorder && AudioCtx) wav.checked = true;
  if (!canMic || (!nativeRecorder && !AudioCtx)) {
    help();
    showMessage(
      "Gravação indisponível. Use http://localhost ou um endereço HTTPS em um navegador atualizado.",
    );
  } else if (embedded) {
    help();
  }
  syncButton();
  function setMode(next) {
    if (starting || stopping || active || (next === "video" && !nativeRecorder)) return;
    mode = next;
    data.recordMode = mode;
    save();
    syncButton();
    showMessage(!canMic
      ? "Gravação indisponível. Use http://localhost ou HTTPS."
      : isVideo() ? "Câmera e microfone desligados" : "Microfone desligado");
  }
  if (canMic && (nativeRecorder || AudioCtx)) {
    showMessage(isVideo() ? "Câmera e microfone desligados" : "Microfone desligado");
  }
  audioMode.addEventListener("click", () => setMode("audio"));
  videoMode.addEventListener("click", () => setMode("video"));
  button.addEventListener("click", () => {
    if (active) stopRecording();
    else startRecording();
  });
  importInput.addEventListener("change", () => {
    const file = importInput.files?.[0];
    if (!file || active || starting || stopping) return;
    const kind = mode;
    if (file.type && !file.type.startsWith(kind + "/")) {
      showMessage("Selecione um arquivo de " + mediaName() + " válido.");
      importInput.value = "";
      return;
    }
    showRecording(file, file.name, kind);
    showMessage(kind === "video" ? "Vídeo selecionado" : "Áudio selecionado");
    showTime(0);
    importInput.value = "";
  });
  share.addEventListener("click", async () => {
    if (!recordedFile) return;
    try {
      await navigator.share({
        files: [recordedFile],
        title: "Gravação do teleprompter",
      });
    } catch (e) {
      if (e.name !== "AbortError")
        showMessage("Não foi possível compartilhar. Use o botão de download.");
    }
  });
  audio.addEventListener("error", () => {
    if (objectUrl && !audio.hidden)
      showMessage(
        "Este navegador não reproduziu o áudio. Baixe ou experimente o modo WAV.",
      );
  });
  video.addEventListener("error", () => {
    if (objectUrl && !video.hidden)
      showMessage("Este navegador não reproduziu o vídeo. Baixe o arquivo para assistir.");
  });
  window.addEventListener("pagehide", () => {
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {}
    }
    releaseDevices();
    closeEngine();
    stopTimer();
  });
})();
