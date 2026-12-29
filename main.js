import { AudioAnalyser } from "./audio/audioAnalyser.js?v=band-separation-v1";
import { AudioSelector } from "./audio/audioSelector.js?v=fast-audio-v1";
import { SettingsMenu } from "./ui/settingsMenu.js?v=city-v2";
import { visualizers } from "./visualizers/catalog.js?v=links-v1";

const $ = (id) => document.getElementById(id);
const initial = $("initialDeviceSelect");
const settings = $("settingsDeviceSelect");
const selector = new AudioSelector([initial, settings]);
let analyser = null;
const menu = new SettingsMenu((values) => analyser?.setSettings(values));
const setup = $("setupScreen");
const source = $("sourceScreen");
const mount = $("visualizerMount");
const picker = $("visualizerScreen");
const tiles = $("visualizerTiles");
const pickerStatus = $("visualizerStatus");
const back = $("pickerBack");
const copyLink = $("copyLink");
const shareLink = $("shareLink");
const appTitle = document.title;
let selected = null;
let renderer = null;
let active = null;
let selectionId = 0;

const permissionStep = $("permissionStep");
const permissionStatus = $("permissionStatus");
const retryPermissionButton = $("retryPermissionButton");
const deviceSelectionStep = $("deviceSelectionStep");

// Keep the temporary microphone stream open until SET is pressed. Besides
// preventing a second permission prompt, this helps some browsers retain
// device labels while the input picker is on screen.
let permissionStream = null;
let permissionRequestId = 0;
let permissionGranted = false;
let sourceChangeBusy = false;

const fullscreenRoot = $("visualizerRoot");
const fullscreenButton = $("fullscreenButton");
function syncFullscreenButton() {
  const active = document.fullscreenElement === fullscreenRoot;
  fullscreenButton.classList.toggle("is-fullscreen", active);
  fullscreenButton.setAttribute("aria-pressed", String(active));
  const label = active ? "Exit fullscreen" : "Enter fullscreen";
  fullscreenButton.setAttribute("aria-label", label);
  fullscreenButton.title = label;
}
if (!document.fullscreenEnabled || !fullscreenRoot.requestFullscreen) {
  fullscreenButton.disabled = true;
  fullscreenButton.title = "Fullscreen is not supported in this browser";
}
fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await fullscreenRoot.requestFullscreen();
    }
  } catch (error) {
    console.error("Could not toggle fullscreen:", error);
    fullscreenButton.title = `Fullscreen error: ${error.message}`;
  }
});
document.addEventListener("fullscreenchange", syncFullscreenButton);
syncFullscreenButton();

// Fade out the fullscreen and menu buttons after inactivity. User input,
// rather than the animation loop, resets this timer.
const CONTROLS_IDLE_MS = 3000;
const menuHotspot = $("menuHotspot");
const settingsPanel = $("settingsPanel");
let controlsHideTimer = 0;
function showControls() {
  window.clearTimeout(controlsHideTimer);
  menuHotspot.classList.remove("is-idle");
  menuHotspot.inert = false;
  controlsHideTimer = window.setTimeout(() => {
    if (settingsPanel.classList.contains("is-open")) return;
    menuHotspot.classList.add("is-idle");
    menuHotspot.inert = true;
  }, CONTROLS_IDLE_MS);
}
for (const eventName of ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"]) {
  window.addEventListener(eventName, showControls, { passive: true });
}
menuHotspot.addEventListener("focusin", showControls);
document.addEventListener("fullscreenchange", showControls);
window.addEventListener("pageshow", showControls);
showControls();

let running = false;
let lastTime = 0;
let rafId = 0;

// Share only the catalog ID, even when opened with other parameters or a fragment.
function visualizerLink(entry) {
  const url = new URL("./", location.href);
  url.searchParams.set("v", entry.id);
  return url.href;
}

// Source setup and playback share one entry. Switching in the menu replaces it.
function setRoute(entry, push = false) {
  document.title = entry ? `${entry.name} · ${appTitle}` : appTitle;
  const url = new URL(location.href);
  if (entry) url.searchParams.set("v", entry.id);
  else url.searchParams.delete("v");
  try {
    const state = { ...history.state, gallerySelection: Boolean(entry) };
    if (push) history.pushState(state, "", url);
    else history.replaceState(state, "", url);
  } catch (error) {
    console.warn("Could not update the visualizer URL:", error);
  }
}

function openRoute() {
  const id = new URLSearchParams(location.search).get("v");
  const entry = visualizers.find((item) => item.id === id);
  if (!entry) {
    setRoute(null);
    showPicker();
    return;
  }
  showSource(entry);
}

function showStep(step) {
  menu.setOpen(false);
  setup.classList.toggle("is-hidden", !step);
  setup.classList.toggle("is-gallery", step === picker);
  source.classList.toggle("is-hidden", step !== source);
  picker.classList.toggle("is-hidden", step !== picker);
  setup.scrollTop = 0;
}

function showSource(entry) {
  selected = entry;
  document.title = `${entry.name} · ${appTitle}`;
  showStep(source);
  $("sourceTitle").focus({ preventScroll: true });
  requestMicrophonePermission();
}

let copyTimer;
copyLink.addEventListener("click", async () => {
  const entry = active;
  if (!entry) return;
  const href = visualizerLink(entry);
  try {
    await navigator.clipboard.writeText(href);
    if (active !== entry) return;
    shareLink.hidden = true;
    copyLink.textContent = "LINK COPIED";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyLink.textContent = "COPY LINK"; }, 2000);
  } catch {
    if (active !== entry) return;
    shareLink.value = href;
    shareLink.hidden = false;
    shareLink.focus();
    shareLink.select();
  }
});

for (const entry of visualizers) {
  const tile = document.createElement("a");
  tile.href = visualizerLink(entry);
  tile.className = "visualizer-tile";
  const image = document.createElement("img");
  image.src = entry.thumbnail;
  image.alt = "";
  const label = document.createElement("span");
  label.textContent = entry.name;
  tile.append(image, label);
  tile.addEventListener("click", (event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (active) return chooseVisualizer(entry);
    setRoute(entry, true);
    showSource(entry);
  });
  tiles.append(tile);
}

function showPicker(message = "") {
  showStep(picker);
  pickerStatus.textContent = message;
  back.hidden = !active;
  if (active) back.querySelector("span").textContent = `Resume ${active.name}`;
  for (const [index, tile] of Array.from(tiles.children).entries()) {
    tile.setAttribute("aria-current", String(visualizers[index] === active));
  }
  if (active) tiles.querySelector('[aria-current="true"]')?.focus();
}

function resumeVisualizer() {
  showStep(null);
  $("currentVisualizer").textContent = active.name;
  clearTimeout(copyTimer);
  copyLink.textContent = "COPY LINK";
  shareLink.hidden = true;
  setRoute(active);
  lastTime = 0;
  showControls();
  $("menuButton").focus({ preventScroll: true });
}

function releaseVisualizer() {
  try {
    renderer?.dispose();
  } finally {
    renderer = null;
    active = null;
    mount.replaceChildren();
  }
}

async function chooseVisualizer(entry) {
  // A slow import must not override a later choice or a return to the previous screen.
  const id = ++selectionId;
  if (entry === active) return resumeVisualizer();
  pickerStatus.textContent = `Loading ${entry.name}…`;
  try {
    const { createVisualizer } = await entry.load();
    if (id !== selectionId) return;
    releaseVisualizer();
    renderer = createVisualizer(mount);
    active = entry;
    resumeVisualizer();
  } catch (error) {
    if (id !== selectionId) return;
    console.error("Could not start visualizer:", error);
    const message = `Could not start ${entry.name}. Check your connection and WebGL 2 support, or select another visualizer.`;
    if (active) showPicker(message);
    else returnToGallery(message);
  }
}

$("changeVisualizer").addEventListener("click", () => showPicker());
back.addEventListener("click", () => {
  ++selectionId;
  if (active) resumeVisualizer();
});

let galleryMessage = "";
function returnToGallery(message = "") {
  galleryMessage = message;
  if (history.state?.gallerySelection) {
    history.back();
  } else {
    stopSession();
    setRoute(null);
    showPicker(message);
    galleryMessage = "";
  }
}
$("sourceBack").addEventListener("click", () => returnToGallery());

function render(time) {
  if (!running) return;
  rafId = requestAnimationFrame(render);
  const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.1) : 0;
  lastTime = time;
  let analysis;
  try {
    analysis = analyser.getAnalysis();
  } catch (error) {
    console.error("Audio analysis error:", error);
    return;
  }
  try {
    menu.updateMonitoring(analysis, Boolean(analyser.ctx));
  } catch (error) {
    console.error("Input meter update error:", error);
  }
  if (!renderer || !picker.classList.contains("is-hidden")) return;
  try {
    renderer.update(analysis, dt);
  } catch (error) {
    console.error("Visualizer render error:", error);
    const name = active.name;
    running = false;
    returnToGallery(`${name} stopped. Try again or select another visualizer.`);
  }
}

function status(message) {
  $("sourceStatus").textContent = message;
  $("settingsStatus").textContent = message;
}

function sourceError(error) {
  if (["OverconstrainedError", "NotFoundError", "DevicesNotFoundError"].includes(error?.name)) {
    return "The selected microphone was not found. Check that it is connected.";
  }
  if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(error?.name)) {
    return "Microphone access was denied or blocked. Allow access in your browser's site settings, then try again.";
  }
  if (["NotReadableError", "TrackStartError"].includes(error?.name)) {
    return "The microphone could not be opened. Check whether another app is using it.";
  }
  if (error?.name === "AbortError") {
    return "The microphone could not be started. Please try again.";
  }
  return error?.message || String(error);
}

async function requestMicrophonePermission() {
  permissionGranted = false;
  permissionStep.hidden = false;
  deviceSelectionStep.hidden = true;
  $("setSourceButton").disabled = true;
  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
    permissionStatus.textContent = "Microphone access requires HTTPS or localhost and a supported browser.";
    retryPermissionButton.hidden = true;
    return;
  }

  const requestId = ++permissionRequestId;
  permissionStatus.textContent = "Please allow microphone access in your browser's permission prompt.";
  retryPermissionButton.hidden = true;

  // Some browsers require a user gesture or suppress automatic prompts.
  // Show a manual fallback if no answer arrives; it can make a new request.
  const fallbackTimer = window.setTimeout(() => {
    if (requestId === permissionRequestId && !permissionGranted) {
      retryPermissionButton.hidden = false;
      retryPermissionButton.textContent = "ALLOW MICROPHONE";
    }
  }, 5000);

  let stream;
  try {
    // Request permission BEFORE enumerateDevices(), with no deviceId filter.
    stream = await selector.open();
    if (requestId !== permissionRequestId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    permissionStream?.getTracks().forEach((track) => track.stop());
    permissionStream = stream;

    // Enumerate while a permitted audio track is actively open, so the
    // browser can reveal the available physical devices and their labels.
    permissionStatus.textContent = "Loading available audio inputs…";
    const devices = await selector.refresh();
    if (requestId !== permissionRequestId) return;
    if (!devices.length) {
      throw new Error("No audio input devices are available.");
    }

    selector.syncToStream(stream);
    permissionGranted = true;
    permissionStep.hidden = true;
    deviceSelectionStep.hidden = false;
    $("setSourceButton").disabled = false;
    status(`Press SET to start ${selected.name}.`);
  } catch (error) {
    if (requestId !== permissionRequestId) return;
    if (permissionStream) {
      permissionStream.getTracks().forEach((track) => track.stop());
      permissionStream = null;
    } else {
      stream?.getTracks().forEach((track) => track.stop());
    }
    permissionStatus.textContent = sourceError(error);
    retryPermissionButton.textContent = "TRY AGAIN";
    retryPermissionButton.hidden = false;
  } finally {
    window.clearTimeout(fallbackTimer);
  }
}

// Switch only after the chosen stream and audio graph are ready. An error
// leaves the previous source running and the settings unchanged.
async function selectStream(deviceId) {
  const session = analyser;
  sourceChangeBusy = true;
  $("setSourceButton").disabled = true;
  $("applySourceButton").disabled = true;

  let stream;
  try {
    const preview = permissionStream;
    const previewId = preview?.getAudioTracks()[0]?.getSettings?.().deviceId;
    const previewActive = preview?.getAudioTracks().some((track) => track.readyState === "live");
    const canReusePreview = previewActive && (
      !deviceId || deviceId === "default" || deviceId === previewId
    );
    stream = canReusePreview ? preview : await selector.open(deviceId);
    if (session !== analyser) {
      stream.getTracks().forEach((track) => track.stop());
      return null;
    }
    try {
      await session.useStream(stream);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      if (permissionStream === stream) permissionStream = null;
      throw error;
    }

    // Back may have been pressed while opening a device or loading the worklet.
    if (session !== analyser) {
      session.stop();
      return null;
    }
    if (permissionStream && permissionStream !== stream) {
      permissionStream.getTracks().forEach((track) => track.stop());
    }
    permissionStream = null;
    menu.resetMonitoring();

    try {
      await selector.refresh();
    } catch (error) {
      console.warn("Could not refresh audio inputs:", error);
    }
    if (session !== analyser) return null;
    const name = selector.syncToStream(stream, deviceId);
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(render);
    }
    return name;
  } finally {
    if (session === analyser) {
      sourceChangeBusy = false;
      $("setSourceButton").disabled = !permissionGranted;
      $("applySourceButton").disabled = false;
    }
  }
}

retryPermissionButton.addEventListener("click", requestMicrophonePermission);
$("setSourceButton").addEventListener("click", async () => {
  if (sourceChangeBusy || !permissionGranted || !selected || $("setSourceButton").disabled) return;
  // A direct link has no gallery entry yet. Create it during the SET gesture
  // so browsers keep it available to the Back and Forward buttons.
  if (!history.state?.gallerySelection) {
    setRoute(null);
    setRoute(selected, true);
  }
  analyser ??= new AudioAnalyser(menu.values);
  const session = analyser;
  status("Connecting to microphone…");
  try {
    const name = await selectStream(initial.value);
    if (session !== analyser) return;
    $("setSourceButton").disabled = true;
    status(`Loading ${selected.name}…`);
    await chooseVisualizer(selected);
    if (session === analyser) status(`Connected: ${name}`);
  } catch (error) {
    if (session === analyser) status(`Connection failed: ${sourceError(error)}`);
  }
});
$("applySourceButton").addEventListener("click", async () => {
  if (sourceChangeBusy || !permissionGranted || !active) return;
  const session = analyser;
  status("Switching audio input…");
  try {
    const name = await selectStream(settings.value);
    if (session === analyser) status(`Connected: ${name}`);
  } catch (error) {
    if (session !== analyser) return;
    if (analyser.stream) selector.syncToStream(analyser.stream);
    status(`Switch failed: ${sourceError(error)} (Previous input remains active.)`);
  }
});

navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  if (permissionGranted) selector.refresh().catch((error) => {
    console.warn("Could not update the input device list:", error);
  });
});

function stopSession() {
  ++permissionRequestId;
  ++selectionId;
  selected = null;
  permissionGranted = false;
  sourceChangeBusy = false;
  running = false;
  cancelAnimationFrame(rafId);
  permissionStream?.getTracks().forEach((track) => track.stop());
  permissionStream = null;
  analyser?.stop();
  analyser = null;
  releaseVisualizer();
}

window.addEventListener("popstate", () => {
  stopSession();
  openRoute();
  pickerStatus.textContent = galleryMessage;
  galleryMessage = "";
});
window.addEventListener("pagehide", stopSession);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) openRoute();
});

openRoute();
